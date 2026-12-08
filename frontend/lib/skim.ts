// Skim (https://github.com/Godbrand0/skim): moves small amounts from Mezo to Base. The user deposits MUSD into
// Skim's deposit contract on Mezo, naming a Base address, and Skim's relayer pays USDC on Base from its float a
// few seconds later, minus 2% (at least $0.05).
//
// Everything here is read from Skim's relayer at run time (contract address, limits, fees), so a change on Skim's
// side never needs a Taskify release. The relayer must list Taskify's origin in its CORS_ORIGIN.
import { formatUnits, parseAbi } from "viem";

export const SKIM_API = (process.env.NEXT_PUBLIC_SKIM_API_URL ?? "https://skim-relayer.onrender.com").replace(/\/$/, "");
/** Skim's own site, for links. Optional. */
export const SKIM_APP_URL = process.env.NEXT_PUBLIC_SKIM_APP_URL?.replace(/\/$/, "");
export const BASE_EXPLORER_URL = "https://basescan.org";

export const SKIM_DEPOSIT_ABI = parseAbi(["function deposit(address token, uint256 amount, address recipient) returns (bytes32)"]);

export interface SkimAsset {
  key: string;
  symbol: string;
  decimals: number;
  address: `0x${string}`;
  enabled: boolean;
  /** Smallest and largest deposit, in whole tokens (e.g. "0.5"). */
  min: string;
  max: string;
}
export interface SkimConfig {
  contracts: { deposit: `0x${string}`; float: `0x${string}` };
  assets: SkimAsset[];
  fee: { percent: number; floorUsdc: string };
  floatAvailableUsdc: string;
  maxPayoutUsdc?: string;
  paused: boolean;
  musdPeg?: { healthy: boolean; poolValueUsd: string } | null;
}
export interface SkimQuote {
  grossUsdc: string;
  feeUsdc: string;
  payoutUsdc: string;
  canFulfill: boolean;
  reasons: string[];
}
export type SkimStatus = "new" | "waiting" | "sending" | "paid" | "manual_review";
export interface SkimDeposit {
  status: SkimStatus;
  payoutUsdc: string | null;
  releaseTx: string | null;
  note: string | null;
}

/** Skim's relayer runs on a free host that sleeps; the first request can take up to a minute to answer. */
export async function fetchSkimConfig(signal?: AbortSignal): Promise<SkimConfig> {
  const r = await fetch(`${SKIM_API}/api/config`, { signal, cache: "no-store" });
  if (!r.ok) throw new Error(`Skim is unavailable (${r.status}).`);
  return (await r.json()) as SkimConfig;
}

export async function fetchSkimQuote(amountMusd: string, signal?: AbortSignal): Promise<{ ok: true; quote: SkimQuote } | { ok: false; error: string }> {
  try {
    const r = await fetch(`${SKIM_API}/api/quote?lane=exit&asset=musd&amount=${encodeURIComponent(amountMusd)}`, { signal, cache: "no-store" });
    const body = (await r.json()) as SkimQuote & { error?: string };
    return r.ok ? { ok: true, quote: body } : { ok: false, error: body.error ?? "Couldn't get a quote." };
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    return { ok: false, error: "Couldn't reach Skim. Try again shortly." };
  }
}

/** The deposit Skim's relayer has recorded for a Mezo transaction, or undefined until it has seen it. */
export async function fetchSkimDeposit(txHash: string): Promise<SkimDeposit | undefined> {
  const r = await fetch(`${SKIM_API}/api/deposit/${txHash}`, { cache: "no-store" });
  if (!r.ok) return undefined;
  const body = (await r.json()) as { deposits?: SkimDeposit[] };
  return body.deposits?.[0];
}

/** "1.5" style decimal string to base units, for limits that come back as text. */
export function decimalToUnits(value: string, decimals: number): bigint {
  const [w, f = ""] = value.split(".");
  return BigInt(w || "0") * BigInt(10) ** BigInt(decimals) + BigInt((f + "0".repeat(decimals)).slice(0, decimals) || "0");
}

export const fmtUsd = (v: string): string => {
  const n = Number(v);
  return Number.isFinite(n) ? n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : v;
};

export const unitsToDecimal = (v: bigint, decimals: number): string => formatUnits(v, decimals);
