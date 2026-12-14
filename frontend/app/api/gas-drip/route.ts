import { clientIp, rateLimit } from "@/lib/rate-limit";
import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { createPublicClient, createWalletClient, defineChain, getAddress, http, isAddress } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { verifyGasGrant } from "@/lib/gas-grant";
import { sendWithRetry } from "@/lib/send-with-retry";
import { classifyGasDripError } from "@/lib/gas-drip-reason";
import { TASKIFY_ABI, TASKIFY_ADDRESS } from "@/lib/taskify";

// One-time gas sponsorship for first-time contributors. Mezo's gas token is
// BTC, so a brand-new wallet can't call registerUser until it holds some —
// a wall for someone whose whole reason for being here is to *earn* MUSD.
// /register calls this silently on the way to registration when the wallet
// has no BTC; the user never sees a "gas" step.
//
// Farm resistance is by economics, not by cryptography: one drip per Google
// `sub` (proven by a short-lived token from the OAuth callback), and the
// drip is sized to a few cents — less than a throwaway Google account costs,
// so farming is net-negative. A daily cap bounds the worst case regardless.
//
// Dormant unless fully configured. See GAS_DRIP.md for the design, the
// eligibility rules, calibration, and the kill switch.

// Server-side RPC. A dedicated, API-keyed endpoint via GAS_DRIP_RPC_URL is the
// reliable option — the keyless public one sheds load, and from a serverless
// host it fails more often than from a laptop. Falls back to the app's RPC.
const RPC_URL = process.env.GAS_DRIP_RPC_URL || process.env.NEXT_PUBLIC_MEZO_RPC_URL || "https://mezo.drpc.org";
const CHAIN_ID = Number(process.env.NEXT_PUBLIC_MEZO_CHAIN_ID ?? 31612);
const PRIVATE_KEY = process.env.GAS_DRIP_PRIVATE_KEY as `0x${string}` | undefined;
const IP_SALT = process.env.GAS_DRIP_SECRET || "";

function bigintEnv(name: string): bigint | null {
  const v = process.env[name];
  if (!v) return null;
  try { return BigInt(v); } catch { return null; }
}
const AMOUNT_WEI = bigintEnv("GAS_DRIP_AMOUNT_WEI");
const MIN_SIGNER_BALANCE_WEI = bigintEnv("GAS_DRIP_MIN_SIGNER_BALANCE_WEI") ?? BigInt(0);
const ALREADY_DRIPPED = "This Google account or email already got its free starter top-up on another account. Sign in with that wallet instead, or add a little BTC to this one yourself.";
const DAILY_CAP = Number(process.env.GAS_DRIP_DAILY_CAP ?? "0");
// Max email-verified drips per network (hashed IP) per 24h. 0 turns the limit off.
const EMAIL_DRIPS_PER_IP_DAILY = Number(process.env.GAS_DRIP_EMAIL_PER_IP_DAILY ?? "3");

const mezoChain = defineChain({
  id: CHAIN_ID,
  name: "Mezo",
  nativeCurrency: { name: "Bitcoin", symbol: "BTC", decimals: 18 },
  rpcUrls: { default: { http: [RPC_URL] } },
});

export async function POST(req: NextRequest) {
  const limited = await rateLimit(req, "gas-drip", 10, 3600);
  if (limited) return limited;
  // Feature is entirely off unless every piece is configured.
  if (
    !supabaseAdmin ||
    !PRIVATE_KEY ||
    !AMOUNT_WEI || AMOUNT_WEI <= BigInt(0) ||
    DAILY_CAP <= 0 ||
    !TASKIFY_ADDRESS
  ) {
    return NextResponse.json({ error: "Gas sponsorship isn't available right now." }, { status: 503 });
  }
  const sb = supabaseAdmin;
  const amountWei = AMOUNT_WEI;
  const taskifyAddress = TASKIFY_ADDRESS;
  const privateKey = PRIVATE_KEY;

  const body = await req.json().catch(() => null);
  const rawAddress = typeof body?.address === "string" ? body.address : "";
  const gasGrant = typeof body?.gasGrant === "string" ? body.gasGrant : null;

  if (!isAddress(rawAddress) || !gasGrant) {
    return NextResponse.json({ error: "address and gasGrant are required" }, { status: 400 });
  }
  const address = getAddress(rawAddress);
  const addressLc = address.toLowerCase();

  // 1. Google identity — the dedupe key is the stable `sub`, not the email.
  //    No wallet-control signature: it never protected against farming (a
  //    farmer owns all their fake wallets), only against the non-threat of
  //    funding a stranger's fresh address. Dropping it keeps the flow silent.
  const sub = verifyGasGrant(gasGrant, addressLc);
  if (!sub) {
    return NextResponse.json({ error: "Your sign-in check expired. Refresh the page and press Register again." }, { status: 401 });
  }

  // 2. Friendly pre-check for the dedupe (the unique constraints below are the real guard)
  const { data: seen } = await sb
    .from("gas_drips")
    .select("id")
    .or(`google_sub.eq."${sub}",address.eq.${addressLc}`)
    .limit(1);
  if (seen && seen.length > 0) {
    return NextResponse.json({ error: ALREADY_DRIPPED }, { status: 409 });
  }

  // 3. Global daily cap (kill switch: set GAS_DRIP_DAILY_CAP=0)
  const since = new Date(Date.now() - 24 * 3600_000).toISOString();
  const { count: recent } = await sb
    .from("gas_drips")
    .select("id", { count: "exact", head: true })
    .gte("created_at", since);
  if ((recent ?? 0) >= DAILY_CAP) {
    return NextResponse.json({ error: "Daily gas-sponsorship limit reached — try again tomorrow, or fund your wallet manually." }, { status: 429 });
  }

  const publicClient = createPublicClient({ chain: mezoChain, transport: http(RPC_URL) });

  // 4. Wallet must have no BTC for fees and not be registered on Taskify yet.
  //    It used to also have to be brand-new (no history, no MEZO), but that
  //    stranded real people whose wallet had been used before and was now
  //    empty; the per-identity and per-address dedupe still allow one drip each.
  let balance: bigint;
  let role: number;
  try {
    const [bal, userRow] = await Promise.all([
      publicClient.getBalance({ address }),
      publicClient.readContract({
        address: taskifyAddress,
        abi: TASKIFY_ABI,
        functionName: "users",
        args: [address],
      }) as Promise<readonly unknown[]>,
    ]);
    balance = bal;
    role = Number((userRow as readonly unknown[])[1] ?? 0);
  } catch (err) {
    console.error("[gas-drip] chain read failed:", err);
    return NextResponse.json({ error: "Couldn't reach Mezo just now — try again shortly." }, { status: 502 });
  }
  if (balance > BigInt(0)) {
    return NextResponse.json({ error: "This wallet already has BTC for network fees." }, { status: 409 });
  }
  if (role !== 0) {
    return NextResponse.json({ error: "This wallet is already registered on Taskify." }, { status: 409 });
  }

  // 4b. Email-verified grants are cheaper to farm than Google ones, so they
  //     also get a per-network limit (needs GAS_DRIP_SECRET for the IP hash).
  const ipHash = IP_SALT
    ? crypto.createHmac("sha256", IP_SALT).update(clientIp(req)).digest("hex")
    : null;
  if (sub.startsWith("email:") && ipHash && EMAIL_DRIPS_PER_IP_DAILY > 0) {
    const { count: fromIp } = await sb
      .from("gas_drips")
      .select("id", { count: "exact", head: true })
      .eq("ip_hash", ipHash)
      .like("google_sub", "email:%")
      .gte("created_at", since);
    if ((fromIp ?? 0) >= EMAIL_DRIPS_PER_IP_DAILY) {
      return NextResponse.json({ error: "Too many free top-ups from this network today. Try again tomorrow, or add a little BTC to your wallet yourself." }, { status: 429 });
    }
  }

  // 5. Reserve the slot BEFORE sending — the unique constraints reject a
  //    concurrent second request here, so no double-send.
  const { error: reserveErr } = await sb
    .from("gas_drips")
    .insert({ google_sub: sub, address: addressLc, amount: amountWei.toString(), ip_hash: ipHash });
  if (reserveErr) {
    if (reserveErr.code === "23505") {
      return NextResponse.json({ error: ALREADY_DRIPPED }, { status: 409 });
    }
    console.error("[gas-drip] reserve insert failed:", reserveErr);
    return NextResponse.json({ error: "Something went wrong — try again shortly." }, { status: 500 });
  }

  const releaseReservation = async () => {
    await sb
      .from("gas_drips")
      .delete()
      .eq("google_sub", sub)
      .is("tx_hash", null);
  };

  // 5b. The cap checks above count, then insert, so simultaneous requests
  //     could each see room and all go through. Re-count now that this
  //     request's row is in: if the cap (or the per-network email limit) is
  //     exceeded, give the slot back. Under a race this can refuse a request
  //     that would have fit, but it can never send more than the cap.
  const { count: afterInsert } = await sb
    .from("gas_drips")
    .select("id", { count: "exact", head: true })
    .gte("created_at", since);
  if ((afterInsert ?? 0) > DAILY_CAP) {
    await releaseReservation();
    return NextResponse.json({ error: "Daily gas-sponsorship limit reached — try again tomorrow, or fund your wallet manually." }, { status: 429 });
  }
  if (sub.startsWith("email:") && ipHash && EMAIL_DRIPS_PER_IP_DAILY > 0) {
    const { count: fromIpAfter } = await sb
      .from("gas_drips")
      .select("id", { count: "exact", head: true })
      .eq("ip_hash", ipHash)
      .like("google_sub", "email:%")
      .gte("created_at", since);
    if ((fromIpAfter ?? 0) > EMAIL_DRIPS_PER_IP_DAILY) {
      await releaseReservation();
      return NextResponse.json({ error: "Too many free top-ups from this network today. Try again tomorrow, or add a little BTC to your wallet yourself." }, { status: 429 });
    }
  }

  // 6. Sponsor wallet must have enough left (fail closed). privateKeyToAccount
  //    throws synchronously on a malformed key (wrong length, missing 0x, a
  //    stray space/newline from pasting into Vercel) — catch it here too, not
  //    just the balance read, or a bad key crashes the route *after* the
  //    reservation above and leaves it stuck forever.
  let account: ReturnType<typeof privateKeyToAccount>;
  let signerBalance: bigint;
  try {
    account = privateKeyToAccount(privateKey);
    signerBalance = await publicClient.getBalance({ address: account.address });
  } catch (err) {
    console.error("[gas-drip] sponsor account/balance read failed:", err);
    await releaseReservation();
    return NextResponse.json({ error: "Gas sponsorship is temporarily unavailable." }, { status: 503 });
  }
  if (signerBalance < amountWei + MIN_SIGNER_BALANCE_WEI) {
    console.error("[gas-drip] sponsor wallet float low:", signerBalance.toString());
    await releaseReservation();
    return NextResponse.json({ error: "Gas sponsorship is temporarily unavailable — please fund your wallet manually." }, { status: 503 });
  }

  // 7. Send — retried, because one flaky RPC call anywhere inside a send fails
  //    the whole thing. Retries stop as soon as the wallet shows as funded, so a
  //    lost response can never pay twice.
  const walletClient = createWalletClient({ account, chain: mezoChain, transport: http(RPC_URL) });
  const outcome = await sendWithRetry({
    send: () => walletClient.sendTransaction({ to: address, value: amountWei }),
    hasLanded: async () => (await publicClient.getBalance({ address })) > BigInt(0),
    onError: (err, attempt) =>
      console.error(`[gas-drip] send attempt ${attempt} failed:`, {
        ...classifyGasDripError(err), // reason + root-cause detail, not just viem's generic outer message
        rpc: new URL(RPC_URL).host,
      }),
  });

  if (outcome.kind === "failed") {
    await releaseReservation();
    // A category + scrubbed message (no URLs/keys) so a failure can be diagnosed
    // from the browser; the full error is in the server log above.
    const { reason, detail } = classifyGasDripError(outcome.errors[outcome.errors.length - 1]);
    return NextResponse.json({ error: "The gas top-up transaction failed — try again shortly.", reason, detail }, { status: 502 });
  }
  if (outcome.kind === "landed-unknown-hash") {
    // An earlier attempt went through but we never saw its hash. The wallet is
    // funded, so keep the reservation (this is the user's one drip) and succeed.
    console.error("[gas-drip] funded by an earlier attempt whose hash was lost:", { sub, addressLc });
    return NextResponse.json({ txHash: null });
  }
  const txHash = outcome.hash;

  // Record the hash BEFORE waiting for the receipt, so a slow or failing receipt
  // lookup can't leave a sent drip looking unsent.
  // 8. Finalise the reservation with the real hash
  const { error: finalErr } = await sb
    .from("gas_drips")
    .update({ tx_hash: txHash })
    .eq("google_sub", sub);
  if (finalErr) {
    // The BTC already went out — log loudly, don't fail the user.
    console.error("[gas-drip] failed to finalise record after send:", finalErr, { sub, addressLc, txHash });
  }

  // Best effort: the client polls the balance itself, so an unconfirmed receipt
  // is not a failure — the BTC is on its way and the reservation must stay.
  try {
    await publicClient.waitForTransactionReceipt({ hash: txHash, timeout: 30_000, checkReplacement: false });
  } catch (err) {
    console.error("[gas-drip] sent but couldn't confirm the receipt in time:", { txHash, message: (err as Error)?.message?.slice(0, 200) });
  }

  return NextResponse.json({ txHash });
}
