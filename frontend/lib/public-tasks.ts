import "server-only";
import { createHash } from "crypto";
import { createPublicClient, fallback, formatUnits, http, parseAbi } from "viem";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { MEZO_RPC_URLS } from "@/lib/rpc";
import { MEZO_ADDRESS, MUSD_ADDRESS, STATUS_NAME, TASKIFY_ABI, TASKIFY_ADDRESS } from "@/lib/taskify";
import { MUSD_DECIMALS } from "@/lib/constants";
import { plainSnippet } from "@/lib/task-preview-text";
import { NOT_VISIBLE } from "@/lib/moderation";

// Public, read-only task feed for third-party integrations (e.g. the Mezo
// Discord bot's quest board). Everything here is already public: on-chain task
// data, the task description, and display names. Every field is listed
// explicitly. Never add private profile columns (email etc.) to this feed.

export interface PublicTask {
  id: number;
  title: string | null;    // null when listed is false
  kind: "development" | "community";
  status: string;          // OPEN, ASSIGNED, IN_PROGRESS, SUBMITTED, FUNDS_RELEASED, CANCELLED, EXPIRED, GRANT_PENDING, GRANT_REJECTED
  listed: boolean;         // shown on Taskify: screened, not held for review or removed by an admin
  funded: boolean;         // the reward is locked in the contract (false only for grant tasks still in, or rejected by, the vote)
  acceptingEntries: boolean; // OPEN and before the deadline, as of the last refresh
  reward: string;          // total reward the creator locked, before Taskify's fee, e.g. "50" or "12.5"
  rewardNet: string;       // total that will be paid out, after the fee
  rewardPerWinner: string; // rewardNet split across every winner slot (community) or rewardNet (development)
  token: "MUSD" | "MEZO" | null;
  winners: number | null;  // community tasks: max number of people who get paid
  deadline: number | null; // unix seconds; null only for a grant task whose vote hasn't passed
  createdAt: number;       // unix seconds
  updatedAt: number;       // unix seconds: when any other field in this object last changed
  creator: string | null;  // display name, on-chain username, or short address; null when listed is false
  snippet: string | null;  // plain-text start of the description; null when listed is false
  url: string;
  // Filled in once status is FUNDS_RELEASED:
  paidTo: string[] | null; // display names (or short addresses) of whoever was paid
  paidEach: string | null; // amount each recipient got, after the protocol fee
  payoutTx: string | null; // explorer link to the payout transaction, when recorded
}

const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL ||
  (process.env.NODE_ENV === "production" ? "https://www.taskifybounties.com" : process.env.NEXT_PUBLIC_BASE_URL || "http://localhost:3000");
const EXPLORER_TX = "https://explorer.mezo.org/tx/";
const ZERO = "0x0000000000000000000000000000000000000000";

// Output order of Taskify.tasks(), looked up by name so a reordered ABI can't shift fields.
const FIELDS = (TASKIFY_ABI as { name?: string; outputs?: { name: string }[] }[])
  .find((f) => f.name === "tasks")?.outputs?.map((o) => o.name) ?? [];
const FEE_ABI = parseAbi([
  "function SELF_FUNDED_FEE_BPS() view returns (uint256)",
  "function GRANT_FUNDED_FEE_BPS() view returns (uint256)",
]);

// How long after creation a task waits before it is listed (see listed above).
const SETTLE_SECONDS = 120;

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

const CACHE_MS = 60_000;
let cache: { at: number; tasks: PublicTask[] } | null = null;
let inflight: Promise<PublicTask[]> | null = null;

/** All tasks, newest first. Cached in memory for a minute so polling bots don't hammer the RPC. */
export async function getPublicTasks(): Promise<PublicTask[]> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.tasks;
  if (!inflight) {
    inflight = buildPublicTasks()
      .then((tasks) => {
        cache = { at: Date.now(), tasks };
        return tasks;
      })
      .finally(() => {
        inflight = null;
      });
  }
  try {
    return await inflight;
  } catch (err) {
    // Serve the last good list rather than failing outright on an RPC blip.
    if (cache) return cache.tasks;
    throw err;
  }
}

async function buildPublicTasks(): Promise<PublicTask[]> {
  if (!TASKIFY_ADDRESS) return [];
  const address = TASKIFY_ADDRESS;
  const client = createPublicClient({
    transport: fallback(MEZO_RPC_URLS.map((url) => http(url, { batch: true }))),
  });

  const [nextTaskId, selfFeeBps, grantFeeBps] = await Promise.all([
    client.readContract({ address, abi: TASKIFY_ABI, functionName: "nextTaskId" }) as Promise<bigint>,
    client.readContract({ address, abi: FEE_ABI, functionName: "SELF_FUNDED_FEE_BPS" }),
    client.readContract({ address, abi: FEE_ABI, functionName: "GRANT_FUNDED_FEE_BPS" }),
  ]);
  const count = Number(nextTaskId) - 1;
  if (count <= 0) return [];

  const ids = Array.from({ length: count }, (_, i) => i + 1);
  const rows = (await Promise.all(
    ids.map((id) => client.readContract({ address, abi: TASKIFY_ABI, functionName: "tasks", args: [BigInt(id)] })),
  )) as readonly unknown[][];

  const allRaw = rows.map((row, i) => {
    const f = (name: string) => row[FIELDS.indexOf(name)];
    return {
      id: ids[i],
      creator: String(f("creator")).toLowerCase(),
      title: String(f("title")),
      amount: f("amount") as bigint,
      token: String(f("token")).toLowerCase(),
      status: STATUS_NAME[Number(f("status"))] ?? "NONE",
      grantFunded: Number(f("fundingType")) === 1,
      assignee: String(f("assignee")).toLowerCase(),
      deadline: Number(f("deadline")),
      createdAt: Number(f("createdAt")),
      community: Number(f("kind")) === 1,
      maxWinners: Number(f("maxWinners")),
    };
  }).filter((t) => t.creator !== ZERO);

  // Tasks held for review or removed by an admin (lib/moderation.ts) stay in
  // the feed as listed: false with their text left out, so an integration
  // that already posted one learns it should take it down. If the lookup
  // fails, fail closed rather than publish them. A missing table (migration
  // 0020 not run yet) just means nothing has been moderated.
  const raw = allRaw;
  const hiddenIds = new Set<number>();
  if (supabaseAdmin) {
    const { data: hidden, error } = await supabaseAdmin.from("task_moderation").select("task_id").in("status", NOT_VISIBLE as string[]);
    if (error && error.code !== "42P01" && error.code !== "PGRST205") throw new Error(`moderation lookup failed: ${error.message}`);
    for (const h of hidden ?? []) hiddenIds.add(Number(h.task_id));
  }
  const nowSec = Math.floor(Date.now() / 1000);

  // Off-chain extras: descriptions, payout records, display names.
  const descriptions = new Map<number, string>();
  const contentUpdatedAt = new Map<number, number>();
  const devPayoutTx = new Map<number, string>();
  const winnersByTask = new Map<number, { addresses: string[]; tx: string | null }>();
  if (supabaseAdmin) {
    const paidIds = raw.filter((t) => t.status === "FUNDS_RELEASED").map((t) => t.id);
    const [content, devSubs, winners] = await Promise.all([
      supabaseAdmin.from("task_content").select("task_id, description, updated_at"),
      paidIds.length
        ? supabaseAdmin.from("task_submissions").select("task_id, payout_tx_hash").in("task_id", paidIds)
        : Promise.resolve({ data: [] as { task_id: number; payout_tx_hash: string | null }[] }),
      paidIds.length
        ? supabaseAdmin.from("community_submissions").select("task_id, participant_address, payout_tx_hash").eq("is_winner", true).in("task_id", paidIds)
        : Promise.resolve({ data: [] as { task_id: number; participant_address: string; payout_tx_hash: string | null }[] }),
    ]);
    for (const c of content.data ?? []) {
      descriptions.set(Number(c.task_id), c.description ?? "");
      if (c.updated_at) contentUpdatedAt.set(Number(c.task_id), Math.floor(new Date(c.updated_at).getTime() / 1000));
    }
    for (const s of devSubs.data ?? []) if (s.payout_tx_hash) devPayoutTx.set(Number(s.task_id), s.payout_tx_hash);
    for (const w of winners.data ?? []) {
      const entry = winnersByTask.get(Number(w.task_id)) ?? { addresses: [], tx: null };
      entry.addresses.push(w.participant_address.toLowerCase());
      entry.tx = entry.tx ?? w.payout_tx_hash;
      winnersByTask.set(Number(w.task_id), entry);
    }
  }

  const people = new Set<string>();
  for (const t of raw) {
    people.add(t.creator);
    if (t.status === "FUNDS_RELEASED") {
      if (t.community) winnersByTask.get(t.id)?.addresses.forEach((a) => people.add(a));
      else if (t.assignee !== ZERO) people.add(t.assignee);
    }
  }
  const names = await resolveNames(client, [...people]);
  const nameOf = (a: string) => names.get(a) || short(a);

  const tasks = raw
    .map((t): Omit<PublicTask, "updatedAt"> => {
      const decimals = MUSD_DECIMALS; // MUSD and MEZO are both 18 decimals
      const net = t.amount - (t.amount * (t.grantFunded ? grantFeeBps : selfFeeBps)) / BigInt(10000);

      let paidTo: string[] | null = null;
      let paidEach: string | null = null;
      let payoutTx: string | null = null;
      if (t.status === "FUNDS_RELEASED") {
        if (t.community) {
          const w = winnersByTask.get(t.id);
          if (w && w.addresses.length > 0) {
            paidTo = w.addresses.map(nameOf);
            paidEach = formatUnits(net / BigInt(w.addresses.length), decimals);
            payoutTx = w.tx;
          }
        } else if (t.assignee !== ZERO) {
          paidTo = [nameOf(t.assignee)];
          paidEach = formatUnits(net, decimals);
          payoutTx = devPayoutTx.get(t.id) ?? null;
        }
      }

      const inVote = t.status === "GRANT_PENDING" || t.status === "GRANT_REJECTED";
      // A grant task's deadline field holds the vote's end until the vote
      // passes; the work deadline is only set then.
      const deadline = !inVote && t.deadline > 0 ? t.deadline : null;
      // New tasks are listed once they're SETTLE_SECONDS old, so the
      // description (saved just after the on-chain create) has been screened.
      const listed = !hiddenIds.has(t.id) && nowSec - t.createdAt >= SETTLE_SECONDS;
      const slots = t.community && t.maxWinners > 0 ? BigInt(t.maxWinners) : BigInt(1);

      return {
        id: t.id,
        title: listed ? t.title : null,
        kind: t.community ? "community" : "development",
        status: t.status,
        listed,
        funded: !inVote,
        acceptingEntries: t.status === "OPEN" && deadline !== null && nowSec < deadline,
        reward: formatUnits(t.amount, decimals),
        rewardNet: formatUnits(net, decimals),
        rewardPerWinner: formatUnits(net / slots, decimals),
        token: t.token === MUSD_ADDRESS.toLowerCase() ? "MUSD" : t.token === MEZO_ADDRESS?.toLowerCase() ? "MEZO" : null,
        winners: t.community ? t.maxWinners : null,
        deadline,
        createdAt: t.createdAt,
        creator: listed ? nameOf(t.creator) : null,
        snippet: listed ? plainSnippet(descriptions.get(t.id), 200) : null,
        url: `${SITE_URL}/tasks/${t.id}`,
        paidTo,
        paidEach,
        payoutTx: payoutTx && /^0x[0-9a-fA-F]{64}$/.test(payoutTx) ? `${EXPLORER_TX}${payoutTx}` : null,
      };
    })
    .sort((a, b) => b.id - a.id);

  return stampUpdatedAt(tasks, (t) => Math.max(t.createdAt, contentUpdatedAt.get(t.id) ?? 0));
}

// The contract keeps no "last changed" time, so updatedAt is when this feed
// first saw the task's current fields: each refresh hashes every task and
// stores the hash in public_task_versions (migration 0025); a different hash
// means the task changed, and updatedAt becomes now. A task seen for the first
// time is stamped now, except on the very first refresh, which starts each
// task at its creation or last description edit. Without the table, that
// fallback is all updatedAt can be.
async function stampUpdatedAt(
  tasks: Omit<PublicTask, "updatedAt">[],
  initial: (t: Omit<PublicTask, "updatedAt">) => number,
): Promise<PublicTask[]> {
  const hashOf = (t: Omit<PublicTask, "updatedAt">) => createHash("sha256").update(JSON.stringify(t)).digest("hex");
  const fallback = () => tasks.map((t) => ({ ...t, updatedAt: initial(t) }));
  if (!supabaseAdmin || tasks.length === 0) return fallback();

  const { data: stored, error } = await supabaseAdmin.from("public_task_versions").select("task_id, hash, updated_at");
  if (error) {
    if (error.code !== "42P01" && error.code !== "PGRST205") console.error("[public-tasks] versions lookup failed:", error.message);
    return fallback();
  }
  const byId = new Map((stored ?? []).map((r) => [Number(r.task_id), r as { hash: string; updated_at: string }]));

  const now = new Date();
  const changed: { task_id: number; hash: string; updated_at: string }[] = [];
  const result = tasks.map((t) => {
    const hash = hashOf(t);
    const prev = byId.get(t.id);
    if (prev && prev.hash === hash) return { ...t, updatedAt: Math.floor(new Date(prev.updated_at).getTime() / 1000) };
    // Only the very first refresh (empty table) backdates. After that a task
    // seen for the first time is stamped now, so a client polling with
    // updated_since can't miss it behind changes it has already seen.
    const at = prev || byId.size > 0 ? now : new Date(initial(t) * 1000);
    changed.push({ task_id: t.id, hash, updated_at: at.toISOString() });
    return { ...t, updatedAt: Math.floor(at.getTime() / 1000) };
  });
  if (changed.length > 0) {
    const { error: writeError } = await supabaseAdmin.from("public_task_versions").upsert(changed, { onConflict: "task_id" });
    if (writeError) console.error("[public-tasks] versions write failed:", writeError.message);
  }
  return result;
}

/** address -> display name, falling back to the on-chain username. */
async function resolveNames(client: ReturnType<typeof createPublicClient>, addresses: string[]): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  if (addresses.length === 0 || !TASKIFY_ADDRESS) return names;
  const address = TASKIFY_ADDRESS;

  const onchain = await Promise.all(
    addresses.map((a) =>
      client
        .readContract({ address, abi: TASKIFY_ABI, functionName: "users", args: [a as `0x${string}`] })
        .then((u) => String((u as readonly unknown[])[0] ?? ""))
        .catch(() => ""),
    ),
  );
  addresses.forEach((a, i) => {
    if (onchain[i]) names.set(a, onchain[i]);
  });

  if (supabaseAdmin) {
    const { data } = await supabaseAdmin.from("profiles").select("address, display_name").in("address", addresses);
    for (const p of data ?? []) if (p.display_name) names.set(p.address, p.display_name);
  }
  return names;
}
