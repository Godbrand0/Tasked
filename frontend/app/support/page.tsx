"use client";

import { useState } from "react";
import Link from "next/link";
import { useAccount } from "wagmi";
import { formatUnits } from "viem";
import PageShell from "@/components/ui/PageShell";
import { Notice } from "@/components/ui/Dashboard";
import { PatronTierBadge } from "@/components/ui/Badge";
import { formatMUSD, PATRON_TIERS, MUSD_DECIMALS } from "@/lib/constants";
import { useWallet } from "@/lib/wallet-context";
import Address from "@/components/ui/Address";
import { MUSD_ADDRESS, TASKIFY_ADDRESS } from "@/lib/taskify";
import { useApproveIfNeeded, usePatron, useTaskifyTx, useTaskifyUser, toRawMUSD } from "@/lib/use-taskify";
import { formatContractError } from "@/lib/errors";
import { IconLandmark } from "@/components/icons";

export default function SupportPage() {
  const { connected, isRegistered, username } = useWallet();
  const { address } = useAccount();
  const { send } = useTaskifyTx();
  const { ensureApproval } = useApproveIfNeeded();

  const { patron, refetch: refetchPatron } = usePatron(address);
  const { user } = useTaskifyUser(address);

  const [depositAmt, setDepositAmt] = useState("");
  const [depositing, setDepositing] = useState(false);
  const [actionError, setActionError] = useState("");

  const currentTier = PATRON_TIERS.find(t => t.id === patron.tier) ?? PATRON_TIERS[0];
  const nextTierIdx = PATRON_TIERS.findIndex(t => t.id === currentTier.id) - 1;
  const nextTier = nextTierIdx >= 0 ? PATRON_TIERS[nextTierIdx] : undefined;

  const numDeposit = parseFloat(depositAmt) || 0;
  const totalDepositedHuman = Number(formatUnits(patron.totalDeposited, MUSD_DECIMALS));

  async function handleDeposit() {
    if (numDeposit < 1 || !address || !MUSD_ADDRESS || !TASKIFY_ADDRESS) return;
    setDepositing(true);
    setActionError("");
    try {
      const raw = toRawMUSD(numDeposit);
      await ensureApproval(MUSD_ADDRESS, address, TASKIFY_ADDRESS, raw);
      await send("depositToPool", [raw]);
      setDepositAmt("");
      await refetchPatron();
    } catch (err) {
      setActionError(formatContractError(err, "Deposit failed"));
    } finally {
      setDepositing(false);
    }
  }

  // Gate: must be a registered wallet — any role can support the pool.
  if (!connected || !isRegistered) {
    return (
      <PageShell>
        <Notice icon={<IconLandmark size={44} />} title="Support the grant pool">
          <p className="page-lead">Sign up to deposit MUSD into the grant pool. Any registered wallet (Owner or Contributor) can support.</p>
          <Link href="/register" className="solid btn-motion">Register</Link>
        </Notice>
      </PageShell>
    );
  }

  return (
    <PageShell>
      <div className="page">
        <div className="block-primary dash-hero">
          <h1>Support the grant pool</h1>
          <div style={{ fontSize: 13, color: "var(--text-dim)", marginTop: 4 }}>{user.username || username || (address && <Address value={address} />)}</div>
          <dl className="dash-stats">
            <div><dt>Total deposited</dt><dd>{formatMUSD(totalDepositedHuman)} MUSD</dd></div>
            <div><dt>Patron tier</dt><dd>{currentTier.id !== 99 ? currentTier.label : "None yet"}</dd></div>
          </dl>
          <p style={{ fontSize: 13, color: "var(--text-dim)", margin: "14px 0 0" }}>
            Supporting the pool doesn&apos;t grant voting rights on its own; see{" "}
            <Link href="/vote" style={{ color: "var(--text)" }}>Vote</Link> for how grant voting works.
          </p>
        </div>

        {actionError && (
          <div role="alert" style={{ fontSize: 13, color: "var(--danger)", background: "color-mix(in srgb, var(--danger) 9%, transparent)", borderRadius: 14, padding: "12px 16px", marginBottom: 16 }}>
            {actionError}
          </div>
        )}

        <div className="split">
          <section className="panel panel-action">
            <h2 className="panel-title">Make a deposit</h2>
            <p style={{ fontSize: 14, color: "var(--text-muted)", lineHeight: 1.6, margin: "0 0 14px" }}>
              Deposits are <strong style={{ color: "var(--text)" }}>permanent</strong>; this is ecosystem patronage, not a loan. Minimum 50 MUSD. Any registered wallet can support, regardless of role.
            </p>
            <input type="number" aria-label="Amount in MUSD" value={depositAmt} onChange={e => setDepositAmt(e.target.value)} placeholder="Amount in MUSD" min="50"
              className="control" style={{ marginBottom: 10 }} />
            <button disabled={numDeposit < 50 || depositing} onClick={handleDeposit} className="solid btn-motion">
              {depositing ? "Depositing…" : "Deposit to Pool"}
            </button>
          </section>

          <section className="panel">
            <h2 className="panel-title">Patron tiers</h2>
            <div className="stack" style={{ gap: 8 }}>
              {PATRON_TIERS.filter(t => t.id !== 99).map(t => {
                const active = t.id === currentTier.id;
                const reached = totalDepositedHuman >= t.min;
                return (
                  <div key={t.id} className="row" style={active ? { background: t.bg } : undefined}>
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <div style={{ width: 10, height: 10, borderRadius: "50%", background: reached ? t.color : "var(--border-strong)" }} />
                      <span style={{ fontSize: 15, fontWeight: active ? 700 : 500, color: "var(--text)" }}>{t.label}</span>
                      {active && <PatronTierBadge tier={t.id} />}
                    </div>
                    <span style={{ fontSize: 13, color: "var(--text-dim)" }}>{t.min.toLocaleString()} MUSD</span>
                  </div>
                );
              })}
            </div>
            {nextTier && (
              <div style={{ fontSize: 13, color: "var(--text-dim)", marginTop: 14 }}>
                {formatMUSD(nextTier.min - totalDepositedHuman)} MUSD more to reach <strong style={{ color: nextTier.color }}>{nextTier.label}</strong>
              </div>
            )}
          </section>
        </div>
      </div>
    </PageShell>
  );
}
