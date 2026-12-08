import "server-only";
import { createPublicClient, fallback, http, parseAbiItem, parseEventLogs } from "viem";
import { MEZO_RPC_URLS } from "@/lib/rpc";
import { TASKIFY_ABI, TASKIFY_ADDRESS } from "@/lib/taskify";

// Reads a task's creator straight from Taskify.sol, so creator-only API routes
// never have to trust a creator address sent by the client.

// Output order of Taskify.tasks(), looked up by name so a reordered ABI can't shift fields.
const FIELDS = (TASKIFY_ABI as { name?: string; outputs?: { name: string }[] }[])
  .find((f) => f.name === "tasks")?.outputs?.map((o) => o.name) ?? [];
const ZERO = "0x0000000000000000000000000000000000000000";

/**
 * Lowercased on-chain creator of `taskId`, or null if the task doesn't exist or the read failed.
 * Retries briefly: callers often ask right after the create tx confirms, and a
 * fallback RPC node can be a block or two behind.
 */
export async function getTaskCreator(taskId: unknown): Promise<string | null> {
  return (await getTaskInfo(taskId))?.creator ?? null;
}

/** On-chain creator (lowercased) and title of `taskId`, with the same retries as getTaskCreator. */
export async function getTaskInfo(taskId: unknown): Promise<{ creator: string; title: string } | null> {
  const id = Number(taskId);
  if (!Number.isInteger(id) || id < 1) return null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const info = await readTask(id);
    if (info) return info;
    if (attempt < 2) await new Promise((r) => setTimeout(r, 1500));
  }
  return null;
}

async function readTask(id: number): Promise<{ creator: string; title: string } | null> {
  if (!TASKIFY_ADDRESS) return null;
  const client = createPublicClient({ transport: fallback(MEZO_RPC_URLS.map((url) => http(url))) });
  try {
    const row = (await client.readContract({
      address: TASKIFY_ADDRESS,
      abi: TASKIFY_ABI,
      functionName: "tasks",
      args: [BigInt(id)],
    })) as readonly unknown[];
    const creator = String(row[FIELDS.indexOf("creator")] ?? "").toLowerCase();
    if (!creator || creator === ZERO) return null;
    return { creator, title: String(row[FIELDS.indexOf("title")] ?? "") };
  } catch {
    return null;
  }
}

/** True if `address` applied to or joined `taskId` on-chain (both set taskApplicantAppliedAt). */
export async function hasTakenPart(taskId: unknown, address: string): Promise<boolean> {
  const id = Number(taskId);
  if (!Number.isInteger(id) || id < 1 || !TASKIFY_ADDRESS || !/^0x[0-9a-fA-F]{40}$/.test(address)) return false;
  const client = createPublicClient({ transport: fallback(MEZO_RPC_URLS.map((url) => http(url))) });
  try {
    const appliedAt = (await client.readContract({
      address: TASKIFY_ADDRESS,
      abi: TASKIFY_ABI,
      functionName: "taskApplicantAppliedAt",
      args: [BigInt(id), address as `0x${string}`],
    })) as bigint;
    return appliedAt > BigInt(0);
  } catch {
    return false;
  }
}

/**
 * A community-task join as recorded by Taskify.sol: when `participant` joined
 * `taskId` and the proof link they submitted. Null if they haven't joined (or
 * the read failed). Only the wallet itself can call joinCommunityTask, so a
 * non-null result proves the join without any login check.
 */
export async function getCommunityJoin(
  taskId: unknown,
  participant: string,
): Promise<{ joinedAt: number; proofUrl: string } | null> {
  const id = Number(taskId);
  if (!Number.isInteger(id) || id < 1 || !TASKIFY_ADDRESS || !/^0x[0-9a-fA-F]{40}$/.test(participant)) return null;
  const client = createPublicClient({ transport: fallback(MEZO_RPC_URLS.map((url) => http(url))) });
  // Retry briefly: the client calls this right after its join tx confirms,
  // and a fallback RPC node can be a block or two behind.
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const [joinedAt, proofUrl] = await Promise.all([
        client.readContract({ address: TASKIFY_ADDRESS, abi: TASKIFY_ABI, functionName: "taskApplicantAppliedAt", args: [BigInt(id), participant as `0x${string}`] }) as Promise<bigint>,
        client.readContract({ address: TASKIFY_ADDRESS, abi: TASKIFY_ABI, functionName: "taskSubmissions", args: [BigInt(id), participant as `0x${string}`] }) as Promise<string>,
      ]);
      if (joinedAt > BigInt(0)) return { joinedAt: Number(joinedAt), proofUrl };
    } catch {
      // fall through to retry
    }
    if (attempt < 2) await new Promise((r) => setTimeout(r, 1500));
  }
  return null;
}

const STATUS_FUNDS_RELEASED = 5; // Taskify.Status.FundsReleased
const WINNERS_SELECTED = parseAbiItem(
  "event WinnersSelected(uint256 indexed taskId, address[] winners, uint256 perWinnerAmount)",
);

export interface WinnersPayout {
  txHash: `0x${string}`;
  winners: string[]; // lowercased
  perWinnerAmount: bigint;
  token: string; // lowercased token address
  title: string;
}

/**
 * The selectWinners() payout for community task `taskId`, read from the chain
 * so the result can be trusted without any login: only the task's creator can
 * call selectWinners, and it can only happen once per task.
 *
 * With `txHash`, the event is read from that transaction's receipt. Without
 * one (the browser closed or the save failed after paying), the block where
 * the task's status flipped to FundsReleased is found by binary search over
 * historical state (~25 reads), since public Mezo RPCs cap getLogs at 10k
 * blocks and a full-history scan would take hundreds of requests.
 */
export async function getWinnersPayout(taskId: unknown, txHash?: string | null): Promise<WinnersPayout | null> {
  const id = Number(taskId);
  if (!Number.isInteger(id) || id < 1 || !TASKIFY_ADDRESS) return null;
  const client = createPublicClient({ transport: fallback(MEZO_RPC_URLS.map((url) => http(url))) });

  const readStatus = async (blockNumber?: bigint) => {
    const row = (await client.readContract({
      address: TASKIFY_ADDRESS!,
      abi: TASKIFY_ABI,
      functionName: "tasks",
      args: [BigInt(id)],
      blockNumber,
    })) as readonly unknown[];
    return row;
  };

  try {
    const row = await readStatus();
    if (Number(row[FIELDS.indexOf("status")]) !== STATUS_FUNDS_RELEASED) return null;
    const token = String(row[FIELDS.indexOf("token")] ?? "").toLowerCase();
    const title = String(row[FIELDS.indexOf("title")] ?? "");

    let logs;
    if (txHash && /^0x[0-9a-fA-F]{64}$/.test(txHash)) {
      const receipt = await client.getTransactionReceipt({ hash: txHash as `0x${string}` });
      logs = parseEventLogs({ abi: [WINNERS_SELECTED], logs: receipt.logs }).filter(
        (l) => l.address.toLowerCase() === TASKIFY_ADDRESS!.toLowerCase(),
      );
    } else {
      // Status is FundsReleased now; find the first block where it was.
      // Reads before the contract existed throw, which counts as "not yet".
      let lo = BigInt(0);
      let hi = await client.getBlockNumber();
      while (hi - lo > BigInt(1)) {
        const mid = (lo + hi) / BigInt(2);
        let released = false;
        try {
          released = Number((await readStatus(mid))[FIELDS.indexOf("status")]) === STATUS_FUNDS_RELEASED;
        } catch {
          released = false;
        }
        if (released) hi = mid;
        else lo = mid;
      }
      logs = await client.getLogs({ address: TASKIFY_ADDRESS, event: WINNERS_SELECTED, fromBlock: hi, toBlock: hi });
    }

    const event = logs.find((l) => l.args.taskId === BigInt(id));
    if (!event || !event.args.winners || event.args.perWinnerAmount === undefined) return null;
    return {
      txHash: event.transactionHash,
      winners: event.args.winners.map((w) => w.toLowerCase()),
      perWinnerAmount: event.args.perWinnerAmount,
      token,
      title,
    };
  } catch {
    return null;
  }
}
