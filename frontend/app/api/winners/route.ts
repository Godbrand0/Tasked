import { NextResponse } from "next/server";
import { decodeEventLog, parseAbiItem, toEventSelector, type Hex } from "viem";
import { MEZO_IS_TESTNET } from "@/lib/constants";
import { TASKIFY_ADDRESS } from "@/lib/taskify";

// Who won each community task and how much each winner got, from the
// contract's WinnersSelected logs. Public chain data: the task records
// themselves don't list community winners, so the freelancer ranking needs it.

const EXPLORER_API = process.env.MEZO_EXPLORER_API_URL ?? (MEZO_IS_TESTNET ? "" : "https://api.explorer.mezo.org");
const EVENT = parseAbiItem("event WinnersSelected(uint256 indexed taskId, address[] winners, uint256 perWinnerAmount)");

export async function GET() {
  if (!EXPLORER_API || !TASKIFY_ADDRESS) {
    return NextResponse.json({ error: "Explorer API isn't configured for this network." }, { status: 503 });
  }
  const url = `${EXPLORER_API}/api?module=logs&action=getLogs&address=${TASKIFY_ADDRESS}&topic0=${toEventSelector(EVENT)}&fromBlock=0&toBlock=latest`;
  try {
    const res = await fetch(url, { next: { revalidate: 60 } });
    const data = (await res.json()) as { result?: { topics: (Hex | null)[]; data: Hex }[] };
    if (!res.ok || !Array.isArray(data.result)) throw new Error("Bad explorer response");
    const payouts = data.result.map((log) => {
      const { args } = decodeEventLog({ abi: [EVENT], data: log.data, topics: log.topics.filter(Boolean) as [Hex, ...Hex[]] });
      return {
        taskId: Number(args.taskId),
        winners: args.winners.map((w) => w.toLowerCase()),
        amount: args.perWinnerAmount.toString(),
      };
    });
    return NextResponse.json({ payouts });
  } catch {
    return NextResponse.json({ error: "Couldn't read winners from the explorer." }, { status: 502 });
  }
}
