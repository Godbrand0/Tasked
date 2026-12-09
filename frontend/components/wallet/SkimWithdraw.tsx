"use client";

// "To Base" on the wallet page: cash MUSD out to USDC on Base through Skim.
//
// The user approves MUSD and deposits it into Skim's deposit contract on Mezo (two transactions, paid from the BTC
// gas Taskify drips to new wallets), naming a Base address. Skim's relayer then pays USDC on Base, usually within
// a minute. Limits, fees and the contract address all come from Skim's relayer (lib/skim.ts).
import { useEffect, useMemo, useRef, useState } from "react";
import { usePublicClient } from "wagmi";
import { isAddress, getAddress, zeroAddress } from "viem";
import Button from "@/components/ui/Button";
import { IconAlertTriangle, IconCheck, IconSpinner } from "@/components/icons";
import { MEZO_EXPLORER_URL } from "@/lib/constants";
import { useWallet } from "@/lib/wallet-context";
import { useTaskifyTx } from "@/lib/use-taskify";
import { ERC20_ABI, MUSD_ADDRESS } from "@/lib/taskify";
import { formatContractError } from "@/lib/errors";
import { chunkAddress, formatTokenAmount, parseTokenAmount, toInputAmount } from "@/lib/send-tokens";
import {
  BASE_EXPLORER_URL, SKIM_APP_URL, SKIM_DEPOSIT_ABI, decimalToUnits, fetchSkimConfig, fetchSkimDeposit, fetchSkimQuote, fmtUsd,
  type SkimConfig, type SkimDeposit, type SkimQuote,
} from "@/lib/skim";

const card: React.CSSProperties = { background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 14, padding: 24 };
const label: React.CSSProperties = { fontSize: 12, fontWeight: 600, color: "var(--text-dim)", marginBottom: 6, display: "block" };
const input: React.CSSProperties = {
  width: "100%", boxSizing: "border-box", background: "var(--surface-2)", border: "1px solid var(--border)", borderRadius: 10,
  padding: "12px 14px", fontSize: 16, color: "var(--text)", outline: "none", fontFamily: "var(--font-geist-mono)",
};
const primaryBtn = (disabled: boolean): React.CSSProperties => ({
  background: "var(--primary)", color: "var(--on-primary)", border: "none", fontWeight: 700, fontSize: 15, padding: 14, borderRadius: 10,
  cursor: disabled ? "not-allowed" : "pointer", display: "flex", justifyContent: "center", alignItems: "center", gap: 8, opacity: disabled ? 0.6 : 1, width: "100%",
});

type Step = "form" | "review" | "approving" | "depositing" | "tracking";
const POLL_MS = 5000;
const TRACK_FOR_MS = 15 * 60_000;

export default function SkimWithdraw({ address }: { address: string }) {
  const { musdRawBalance, nativeBalance, refetchTokenBalances } = useWallet();
  const publicClient = usePublicClient();
  const { send } = useTaskifyTx();

  // ── Skim's live config ──
  const [cfg, setCfg] = useState<SkimConfig>();
  const [cfgError, setCfgError] = useState("");
  const [waking, setWaking] = useState(false);
  useEffect(() => {
    const ctl = new AbortController();
    const deadline = Date.now() + 100_000; // the relayer's free host can take about a minute to wake
    (async () => {
      for (;;) {
        try {
          setCfg(await fetchSkimConfig(ctl.signal));
          setWaking(false);
          return;
        } catch (e) {
          if (ctl.signal.aborted) return;
          if (Date.now() > deadline) return setCfgError(e instanceof Error ? e.message : "Couldn't reach Skim.");
          setWaking(true);
          await new Promise((r) => setTimeout(r, 4000));
        }
      }
    })();
    return () => ctl.abort();
  }, []);

  const musd = cfg?.assets.find((a) => a.key === "musd");
  const unavailable = useMemo(() => {
    if (!cfg) return "";
    if (!musd || musd.address.toLowerCase() !== MUSD_ADDRESS?.toLowerCase()) return "Withdrawals to Base work with MUSD on Mezo mainnet only.";
    if (!musd.enabled) return "Skim isn't accepting MUSD right now. Try again later.";
    if (cfg.paused) return "Skim's payouts are paused right now. Try again later.";
    if (cfg.musdPeg && !cfg.musdPeg.healthy) return "MUSD is trading below its peg right now, so Skim has paused MUSD withdrawals.";
    return "";
  }, [cfg, musd]);
  const min = musd ? decimalToUnits(musd.min, 18) : BigInt(0);
  // Skim caps each payout separately (maxPayoutUsdc) and that cap can be lower than the asset's deposit max, so
  // the real limit is whichever is smaller. MUSD is ~$1, so the USDC cap reads directly as MUSD.
  const maxStr = musd
    ? cfg?.maxPayoutUsdc && Number(cfg.maxPayoutUsdc) < Number(musd.max) ? String(Number(cfg.maxPayoutUsdc)) : musd.max
    : "0";
  const max = decimalToUnits(maxStr, 18);

  // ── form ──
  const [amount, setAmount] = useState("");
  const [to, setTo] = useState("");
  const [touched, setTouched] = useState({ to: false, amount: false });
  const [step, setStep] = useState<Step>("form");
  const [error, setError] = useState("");

  const parsed = parseTokenAmount(amount, musdRawBalance);
  const amountError = !parsed.ok ? parsed.error
    : parsed.value < min ? `The smallest withdrawal is ${musd?.min} MUSD.`
    : parsed.value > max ? `The largest withdrawal right now is ${maxStr} MUSD.`
    : "";
  const recipient = useMemo(() => {
    const raw = to.trim();
    if (!raw) return { ok: false as const, error: "Enter the Base address that receives the USDC." };
    if (!isAddress(raw)) return { ok: false as const, error: "That isn't a valid address (check for typos or a bad checksum)." };
    const a = getAddress(raw);
    if (a === zeroAddress) return { ok: false as const, error: "That's the zero address — funds sent there are lost forever." };
    if (cfg && (a.toLowerCase() === cfg.contracts.deposit.toLowerCase() || a.toLowerCase() === cfg.contracts.float.toLowerCase()))
      return { ok: false as const, error: "That's a Skim contract, not a wallet. Use your own Base address." };
    return { ok: true as const, address: a };
  }, [to, cfg]);
  const ownAddress = recipient.ok && recipient.address.toLowerCase() === address.toLowerCase();

  // ── live quote (debounced) ──
  const [quote, setQuote] = useState<SkimQuote>();
  const [quoteError, setQuoteError] = useState("");
  const [quoting, setQuoting] = useState(false);
  useEffect(() => {
    setQuote(undefined);
    setQuoteError("");
    if (!cfg || unavailable || !parsed.ok || amountError) return;
    const ctl = new AbortController();
    setQuoting(true);
    const t = setTimeout(async () => {
      try {
        const r = await fetchSkimQuote(amount.trim(), ctl.signal);
        if (r.ok) setQuote(r.quote);
        else setQuoteError(r.error);
      } catch {
        /* aborted */
      } finally {
        if (!ctl.signal.aborted) setQuoting(false);
      }
    }, 400);
    return () => { ctl.abort(); clearTimeout(t); setQuoting(false); };
  }, [amount, cfg, unavailable, amountError]);

  const canReview = !!cfg && !unavailable && parsed.ok && !amountError && recipient.ok && !!quote?.canFulfill;

  async function review() {
    setTouched({ to: true, amount: true });
    setError("");
    if (!canReview) return;
    if (nativeBalance === BigInt(0)) {
      setError("You need a little BTC in this wallet to pay the network fee. It's a fraction of a cent per transfer.");
      return;
    }
    setStep("review");
  }

  // ── send: approve (if needed), then deposit ──
  const [depositTx, setDepositTx] = useState("");
  const [unconfirmed, setUnconfirmed] = useState("");
  async function confirm() {
    if (!cfg || !musd || !parsed.ok || !recipient.ok || !publicClient) return;
    setError("");
    const value = parsed.value;
    try {
      const allowance = (await publicClient.readContract({
        address: musd.address, abi: ERC20_ABI, functionName: "allowance", args: [address as `0x${string}`, cfg.contracts.deposit],
      })) as bigint;
      if (allowance < value) {
        setStep("approving");
        // the exact amount, never unlimited
        const r = await send("approve", [cfg.contracts.deposit, value], { address: musd.address, abi: ERC20_ABI });
        if (r.status !== "success") throw new Error("The approval was reverted on-chain. Nothing was sent.");
      }
      setStep("depositing");
      const receipt = await send("deposit", [musd.address, value, recipient.address], { address: cfg.contracts.deposit, abi: SKIM_DEPOSIT_ABI });
      if (receipt.status !== "success") throw new Error("The deposit was reverted on-chain. Nothing was sent.");
      setDepositTx(receipt.transactionHash);
      setStep("tracking");
      void refetchTokenBalances();
    } catch (err) {
      if (err instanceof Error && err.message.startsWith("Sent, but")) {
        // Broadcast but not confirmed in time: never offer a second click that could send it twice.
        setUnconfirmed(err.message);
        setStep("tracking");
        void refetchTokenBalances();
        return;
      }
      setError(formatContractError(err, "Withdrawal failed. Nothing was sent."));
      setStep("review");
    }
  }

  // ── track the payout on Base ──
  const [deposit, setDeposit] = useState<SkimDeposit>();
  const [trackTimedOut, setTrackTimedOut] = useState(false);
  const started = useRef(0);
  useEffect(() => {
    if (step !== "tracking" || !depositTx) return;
    started.current = Date.now();
    let stop = false;
    const tick = async () => {
      if (stop) return;
      try {
        const d = await fetchSkimDeposit(depositTx);
        if (d) setDeposit(d);
        if (d && (d.status === "paid" || d.status === "manual_review")) return;
      } catch {
        /* keep polling */
      }
      if (Date.now() - started.current > TRACK_FOR_MS) return setTrackTimedOut(true);
      setTimeout(tick, POLL_MS);
    };
    void tick();
    return () => { stop = true; };
  }, [step, depositTx]);

  function reset() {
    setAmount(""); setTo(""); setTouched({ to: false, amount: false }); setError(""); setDepositTx(""); setUnconfirmed("");
    setDeposit(undefined); setTrackTimedOut(false); setStep("form");
  }

  // ── views ──
  if (!cfg) {
    return (
      <div style={card}>
        {cfgError ? <ErrorBox>{cfgError} Withdrawals to Base are unavailable right now.</ErrorBox> : (
          <div style={{ display: "flex", gap: 10, alignItems: "center", color: "var(--text-dim)", fontSize: 14 }}>
            <IconSpinner size={16} /> {waking ? "Waking up Skim. This can take up to a minute…" : "Loading…"}
          </div>
        )}
      </div>
    );
  }

  if (step === "tracking") {
    const paid = deposit?.status === "paid";
    const held = deposit?.status === "manual_review";
    return (
      <div style={{ ...card, textAlign: "center" }}>
        <div style={{ color: paid ? "var(--success)" : held ? "var(--gold)" : "var(--text-dim)", marginBottom: 10, display: "flex", justifyContent: "center" }}>
          {paid ? <IconCheck size={32} /> : held ? <IconAlertTriangle size={28} /> : <IconSpinner size={28} />}
        </div>
        <h2 style={{ fontSize: 18, fontWeight: 800, color: "var(--text)", margin: "0 0 6px" }}>
          {paid ? "USDC sent on Base" : held ? "Held for review" : unconfirmed ? "Submitted, confirmation delayed" : "On its way to Base"}
        </h2>
        <p style={{ fontSize: 14, color: "var(--text-muted)", margin: "0 auto 16px", lineHeight: 1.6, maxWidth: 460 }}>
          {paid ? `${deposit?.payoutUsdc ? fmtUsd(deposit.payoutUsdc) : ""} USDC has been paid to your Base address.`
            : held ? "Skim received your MUSD but couldn't pay it automatically. It will be paid or refunded by hand. Keep the Mezo transaction link below."
            : unconfirmed ? unconfirmed
            : trackTimedOut ? "This is taking longer than usual. Your MUSD is safe with Skim, and the payout will arrive once Skim's daily limit or liquidity allows. Check back later."
            : statusLine(deposit)}
        </p>
        {deposit?.note && !paid && <p style={{ fontSize: 12, color: "var(--text-dim)", margin: "0 0 16px" }}>{deposit.note}</p>}
        <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
          {depositTx && <ExtLink href={`${MEZO_EXPLORER_URL}/tx/${depositTx}`}>Mezo transaction ↗</ExtLink>}
          {paid && deposit?.releaseTx && <ExtLink href={`${BASE_EXPLORER_URL}/tx/${deposit.releaseTx}`}>Base payout ↗</ExtLink>}
          {(paid || held || trackTimedOut || unconfirmed) && <Button variant="primary" size="sm" onClick={reset}>Done</Button>}
        </div>
      </div>
    );
  }

  if (step !== "form") {
    const busy = step === "approving" || step === "depositing";
    return (
      <div style={card}>
        <h2 style={{ fontSize: 16, fontWeight: 800, color: "var(--text)", margin: "0 0 16px" }}>Review withdrawal</h2>
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <Row k="You send (Mezo)" v={`${parsed.ok ? formatTokenAmount(parsed.value, 18) : amount} MUSD`} />
          <Row k="Skim fee" v={quote ? `$${fmtUsd(quote.feeUsdc)}` : "—"} />
          <Row k="You receive (Base)" v={quote ? `≈ ${fmtUsd(quote.payoutUsdc)} USDC` : "—"} strong />
          <div>
            <span style={label}>To this Base address (check every character)</span>
            <div style={{ fontFamily: "var(--font-geist-mono)", fontSize: 15, color: "var(--text)", display: "flex", flexWrap: "wrap", gap: "2px 8px", lineHeight: 1.6 }}>
              {recipient.ok && chunkAddress(recipient.address).map((c, i) => <span key={i}>{c}</span>)}
            </div>
          </div>
          <p style={{ fontSize: 12, color: "var(--text-dim)", margin: 0, lineHeight: 1.6 }}>
            Two confirmations in your wallet: approve MUSD, then send it to Skim. USDC usually arrives on Base within a minute.
            The final amount is set when Skim prices your deposit. Transfers are final.
          </p>
          {error && <ErrorBox>{error}</ErrorBox>}
          <div style={{ display: "flex", gap: 10 }}>
            <button disabled={busy} onClick={() => { setError(""); setStep("form"); }} className="btn-motion"
              style={{ flex: 1, background: "transparent", border: "1px solid var(--border-strong)", color: "var(--text-muted)", fontWeight: 700, fontSize: 14, padding: 12, borderRadius: 10, cursor: busy ? "not-allowed" : "pointer" }}>
              Edit
            </button>
            <button disabled={busy} onClick={confirm} className="btn-motion" style={{ ...primaryBtn(busy), flex: 2, fontSize: 14, padding: 12 }}>
              {step === "approving" ? <><IconSpinner size={16} /> Approving MUSD (1 of 2)…</>
                : step === "depositing" ? <><IconSpinner size={16} /> Sending to Skim (2 of 2)…</>
                : "Confirm & withdraw"}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={card}>
      <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
        <p style={{ fontSize: 13, color: "var(--text-muted)", margin: 0, lineHeight: 1.6 }}>
          Cash out MUSD as USDC on Base, from {musd?.min ?? "0.5"} MUSD up. Powered by{" "}
          {SKIM_APP_URL ? <a href={SKIM_APP_URL} target="_blank" rel="noreferrer" style={{ color: "var(--primary)" }}>Skim</a> : "Skim"}
          {" "}· fee {cfg.fee.percent}% (at least ${fmtUsd(cfg.fee.floorUsdc)}).
        </p>
        {unavailable ? <ErrorBox>{unavailable}</ErrorBox> : (
          <>
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
                <label htmlFor="skim-amount" style={label}>Amount (MUSD)</label>
                <button type="button" onClick={() => {
                  const cap = musdRawBalance < max ? musdRawBalance : max;
                  setAmount(toInputAmount(cap)); setTouched((s) => ({ ...s, amount: true }));
                }} style={{ background: "none", border: "none", color: "var(--primary)", fontSize: 12, fontWeight: 700, cursor: "pointer", padding: 0, marginBottom: 6 }}>
                  Max · {formatTokenAmount(musdRawBalance < max ? musdRawBalance : max)} MUSD
                </button>
              </div>
              <input id="skim-amount" value={amount} onChange={(e) => setAmount(e.target.value)} onBlur={() => setTouched((s) => ({ ...s, amount: true }))}
                placeholder={`${musd?.min} – ${maxStr}`} inputMode="decimal" autoComplete="off" style={input} />
              {touched.amount && amountError && <FieldError>{amountError}</FieldError>}
            </div>

            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
                <label htmlFor="skim-to" style={label}>Base address that receives the USDC</label>
                {!ownAddress && (
                  <button type="button" onClick={() => { setTo(address); setTouched((s) => ({ ...s, to: true })); }}
                    style={{ background: "none", border: "none", color: "var(--primary)", fontSize: 12, fontWeight: 700, cursor: "pointer", padding: 0, marginBottom: 6 }}>
                    Use my address
                  </button>
                )}
              </div>
              <input id="skim-to" value={to} onChange={(e) => setTo(e.target.value)} onBlur={() => setTouched((s) => ({ ...s, to: true }))}
                placeholder="0x…" autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} style={input} />
              {touched.to && !recipient.ok && <FieldError>{recipient.error}</FieldError>}
              <p style={{ fontSize: 12, color: "var(--text-dim)", margin: "6px 0 0", lineHeight: 1.5 }}>
                {ownAddress
                  ? "This is your Taskify wallet's address on Base. To cash out to a bank, paste your exchange's (for example Coinbase's) USDC deposit address on Base instead."
                  : "Paste a USDC address on Base network, such as your Coinbase deposit address. Check it supports Base."}
              </p>
            </div>

            {parsed.ok && !amountError && (
              <div style={{ background: "var(--surface-2)", border: "1px solid var(--border)", borderRadius: 10, padding: "12px 14px", fontSize: 14 }}>
                {quoting && !quote ? <span style={{ color: "var(--text-dim)", display: "flex", gap: 8, alignItems: "center" }}><IconSpinner size={14} /> Getting a quote…</span>
                  : quoteError ? <span style={{ color: "var(--danger)" }}>{quoteError}</span>
                  : quote ? (
                    <>
                      <Row k="Skim fee" v={`$${fmtUsd(quote.feeUsdc)}`} />
                      <div style={{ height: 8 }} />
                      <Row k="You receive on Base" v={`≈ ${fmtUsd(quote.payoutUsdc)} USDC`} strong />
                      {!quote.canFulfill && <div style={{ marginTop: 10 }}><ErrorBox>{quote.reasons.join(" ")}</ErrorBox></div>}
                    </>
                  ) : null}
              </div>
            )}

            {error && <ErrorBox>{error}</ErrorBox>}
            <button disabled={!canReview} onClick={review} className="btn-motion" style={primaryBtn(!canReview)}>Review withdrawal</button>
          </>
        )}
      </div>
    </div>
  );
}

function statusLine(d: SkimDeposit | undefined): string {
  if (!d) return "Your MUSD is with Skim. Waiting for Mezo to confirm it (about 30 seconds)…";
  if (d.status === "sending") return "Confirmed. Skim is sending your USDC on Base now…";
  return "Confirmed on Mezo. Skim is preparing your USDC payout on Base…";
}

function Row({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 12, fontSize: strong ? 16 : 14 }}>
      <span style={{ color: "var(--text-dim)" }}>{k}</span>
      <span className="figure" style={{ color: "var(--text)", fontWeight: strong ? 800 : 600, textAlign: "right" }}>{v}</span>
    </div>
  );
}
function ExtLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="btn-motion"
      style={{ fontSize: 13, fontWeight: 700, color: "var(--primary)", textDecoration: "none", border: "1px solid var(--border-strong)", borderRadius: 8, padding: "9px 16px" }}>
      {children}
    </a>
  );
}
function FieldError({ children }: { children: React.ReactNode }) {
  return <div role="alert" style={{ fontSize: 12, color: "var(--danger)", marginTop: 6 }}>{children}</div>;
}
function ErrorBox({ children }: { children: React.ReactNode }) {
  return (
    <div role="alert" style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 13, color: "var(--danger)", background: "color-mix(in srgb, var(--danger) 9%, transparent)", border: "1px solid color-mix(in srgb, var(--danger) 19%, transparent)", borderRadius: 10, padding: "10px 14px" }}>
      <span style={{ flexShrink: 0, marginTop: 1 }}><IconAlertTriangle size={14} /></span><span>{children}</span>
    </div>
  );
}
