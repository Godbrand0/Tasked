"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useAccount } from "wagmi";
import { formatUnits } from "viem";
import PageShell from "@/components/ui/PageShell";
import { DashHero, HeroBadge, Panel, TaskRow } from "@/components/ui/Dashboard";
import TaskCard from "@/components/ui/TaskCard";
import EmptyState from "@/components/ui/EmptyState";
import SocialLinksCard from "@/components/ui/SocialLinksCard";
import { formatMUSD, formatEarnedBreakdown, MUSD_DECIMALS } from "@/lib/constants";
import { useWallet, formatAddress } from "@/lib/wallet-context";
import Address from "@/components/ui/Address";
import { IconClipboard, IconUser, IconSend } from "@/components/icons";
import {
  useAllTasks,
  useCurrentWave,
  useTaskifyTx,
  useTasksWithCounts,
  useUsersBatch,
  useWaveClaimed,
  useWaveCreatorTasks,
  mapOnChainTask,
} from "@/lib/use-taskify";
import { formatContractError } from "@/lib/errors";
import { authedFetch } from "@/lib/authed-fetch";

export default function CreatorPage() {
  const { username, githubVerified, avatarUrl } = useWallet();
  const { address } = useAccount();
  const { send } = useTaskifyTx();
  const displayAddress = address ?? "";
  const displayUsername = username || formatAddress(displayAddress);

  const { data: onchainTasks } = useAllTasks();
  const { data: usersByAddress } = useUsersBatch((onchainTasks ?? []).map(t => t.creator));
  const allTasksBase = useMemo(
    () => (onchainTasks ?? []).map(t => mapOnChainTask(t, usersByAddress?.[t.creator.toLowerCase()] ?? "")),
    [onchainTasks, usersByAddress]
  );
  const allTasks = useTasksWithCounts(allTasksBase);

  const myTasks = allTasks.filter((t) => address && t.creator.toLowerCase() === address.toLowerCase());
  const openTasks = myTasks.filter((t) => t.status === "OPEN");
  const activeTasks = myTasks.filter((t) => ["ASSIGNED", "IN_PROGRESS", "SUBMITTED"].includes(t.status));
  const completedTasks = myTasks.filter((t) => t.status === "FUNDS_RELEASED");
  // Grant applications sit at GRANT_PENDING until a patron vote resolves
  // them — no funds are locked yet (applyForGrant doesn't escrow up front),
  // so they're tracked separately from the escrowed-tasks buckets above.
  const grantPendingTasks = myTasks.filter((t) => t.status === "GRANT_PENDING");
  // Catch-all for terminal statuses that never made it into a dedicated
  // section — without this a cancelled/expired/rejected task disappears
  // from the dashboard entirely, same class of gap as GRANT_PENDING above.
  const closedTasks = myTasks.filter((t) => ["CANCELLED", "EXPIRED", "GRANT_REJECTED"].includes(t.status));
  // Kept as a per-task list rather than a single summed number — MUSD and
  // MEZO amounts can't be added together, so the display groups by token
  // instead (see formatEarnedBreakdown's contributor-side rationale).
  const escrowedTasks = myTasks.filter((t) => ["OPEN", "ASSIGNED", "IN_PROGRESS", "SUBMITTED"].includes(t.status));

  const { wave } = useCurrentWave();
  const { count: myWaveTasks } = useWaveCreatorTasks(wave.waveId, address);
  const previousWaveId = wave.waveId > 1 ? wave.waveId - 1 : undefined;
  const { count: myPrevWaveTasks } = useWaveCreatorTasks(previousWaveId, address);
  const { claimed: prevWaveClaimed, refetch: refetchClaimed } = useWaveClaimed(previousWaveId, address);
  const [claiming, setClaiming] = useState(false);
  const [claimError, setClaimError] = useState("");
  const [approvingTaskId, setApprovingTaskId] = useState<number | null>(null);

  const poolAmountHuman = Number(formatUnits(wave.poolAmount, MUSD_DECIMALS));
  const waveShare = wave.totalTasks > 0 ? Math.round((myWaveTasks / wave.totalTasks) * poolAmountHuman) : 0;
  const canClaim = previousWaveId !== undefined && myPrevWaveTasks > 0 && !prevWaveClaimed;

  const count = (n: number) => `${n} task${n !== 1 ? "s" : ""}`;

  async function handleClaimWave() {
    if (previousWaveId === undefined) return;
    setClaiming(true);
    setClaimError("");
    try {
      await send("claimWaveReward", [BigInt(previousWaveId)]);
      await refetchClaimed();
    } catch (err) {
      setClaimError(formatContractError(err, "Claim failed"));
    } finally {
      setClaiming(false);
    }
  }

  async function handleApproveRelease(taskId: number, assignee: string | undefined, taskTitle: string, amount: number, token: string) {
    setApprovingTaskId(taskId);
    try {
      await send("approveAndRelease", [BigInt(taskId)]);
      if (assignee) {
        authedFetch("/api/notify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ recipient: assignee, type: "funds_released", taskId, taskTitle, amount: `${amount} ${token}` }),
        }).catch(() => {});
      }
    } catch {
      // errors surfaced on the task detail page
    } finally {
      setApprovingTaskId(null);
    }
  }

  return (
    <PageShell>
      <div className="page">
        <DashHero
          avatar={avatarUrl}
          avatarAlt={displayUsername}
          eyebrow="Your posted tasks"
          title={username || (displayAddress && <Address value={displayAddress} />)}
          badges={<><HeroBadge>Owner</HeroBadge>{githubVerified && <HeroBadge>GitHub Verified</HeroBadge>}</>}
          actions={[{ href: "/create", label: "Post a task" }, { href: "/create?type=grant", label: "Apply for a grant" }]}
          stats={[
            { label: "Tasks posted", value: myTasks.length },
            { label: "Active", value: activeTasks.length },
            { label: "Completed", value: completedTasks.length },
            { label: "Total escrowed", value: formatEarnedBreakdown(escrowedTasks) },
          ]}
        />

        <div className="page-columns">
          <div className="stack">
            {activeTasks.length > 0 && (
              <Panel title="Needs attention" aside={count(activeTasks.length)}>
                <div className="stack" style={{ gap: 8 }}>
                  {activeTasks.map((task) => (
                    <TaskRow key={task.id} task={task} sub={`${formatMUSD(task.amount)} ${task.token} · Task #${task.id}`}
                      action={task.status === "SUBMITTED" && (
                        <button
                          disabled={approvingTaskId === task.id}
                          onClick={() => handleApproveRelease(task.id, task.assignee, task.title, task.amount, task.token)}
                          className="btn-motion"
                          style={{ background: "var(--success)", border: "none", color: "#FFFFFF", fontWeight: 700, fontSize: 13, padding: "8px 16px", borderRadius: 10, cursor: approvingTaskId === task.id ? "not-allowed" : "pointer", opacity: approvingTaskId === task.id ? 0.7 : 1 }}>
                          {approvingTaskId === task.id ? "Confirming…" : "Approve & Release"}
                        </button>
                      )} />
                  ))}
                </div>
              </Panel>
            )}

            {grantPendingTasks.length > 0 && (
              <Panel title="Grant applications" aside={count(grantPendingTasks.length)}>
                <div className="stack" style={{ gap: 8 }}>
                  {grantPendingTasks.map((task) => (
                    <TaskRow key={task.id} task={task} sub={`${formatMUSD(task.amount)} MUSD requested · Task #${task.id} · awaiting patron vote`} />
                  ))}
                </div>
              </Panel>
            )}

            {openTasks.length > 0 && (
              <section>
                <div className="panel-head">
                  <h2 className="panel-title">Open tasks</h2>
                  <span style={{ fontSize: 13, color: "var(--text-dim)" }}>{count(openTasks.length)}</span>
                </div>
                <div className="stack">
                  {openTasks.map((task) => <TaskCard key={task.id} task={task} creatorAvatarUrl={avatarUrl} />)}
                </div>
              </section>
            )}

            {completedTasks.length > 0 && (
              <Panel title="Completed" aside={count(completedTasks.length)}>
                <div className="stack" style={{ gap: 8 }}>
                  {completedTasks.map((task) => <TaskRow key={task.id} task={task} sub={`${formatMUSD(task.amount)} ${task.token} paid`} />)}
                </div>
              </Panel>
            )}

            {closedTasks.length > 0 && (
              <Panel title="Closed" aside={count(closedTasks.length)}>
                <div className="stack" style={{ gap: 8 }}>
                  {closedTasks.map((task) => <TaskRow key={task.id} task={task} sub={`${formatMUSD(task.amount)} ${task.token} · Task #${task.id}`} />)}
                </div>
              </Panel>
            )}

            {myTasks.length === 0 && (
              <Panel>
                <EmptyState
                  size="lg"
                  icon={IconClipboard}
                  title="No tasks posted yet"
                  action={<Link href="/create" style={{ color: "var(--primary)", fontSize: 14, textDecoration: "none" }}>Post your first task →</Link>}
                />
              </Panel>
            )}
          </div>

          <div className="stack">
            <Panel title={`Wave #${wave.waveId} reward`} className="panel-action">
              <div style={{ fontSize: 32, fontWeight: 700, letterSpacing: "-0.02em", color: "var(--text)" }}>{formatMUSD(waveShare)} MUSD</div>
              <div style={{ fontSize: 13, color: "var(--text-dim)", marginBottom: 16 }}>Estimated share from {formatMUSD(poolAmountHuman)} MUSD pool</div>
              <div className="stack" style={{ gap: 8, marginBottom: 16 }}>
                <div className="kv"><span>Your tasks this wave</span><span>{myWaveTasks}</span></div>
                <div className="kv"><span>Total tasks in wave</span><span>{wave.totalTasks}</span></div>
              </div>
              <button disabled={!canClaim || claiming} onClick={handleClaimWave} className="btn-motion" style={{ width: "100%", background: canClaim ? "var(--primary)" : "var(--bg)", border: "none", color: canClaim ? "var(--on-primary)" : "var(--text-dim)", fontWeight: 700, fontSize: 14, padding: "12px", borderRadius: 12, cursor: (canClaim && !claiming) ? "pointer" : "not-allowed" }}>
                {claiming ? "Confirming…" : prevWaveClaimed ? "Already Claimed" : canClaim ? "Claim Previous Wave Reward" : "No Reward to Claim Yet"}
              </button>
              {claimError && <div style={{ fontSize: 12, color: "var(--danger)", textAlign: "center", marginTop: 8 }}>{claimError}</div>}
              <div style={{ fontSize: 12, color: "var(--text-dim)", textAlign: "center", marginTop: 10 }}>Wave advances (~30 days) once anyone calls advanceWave; permissionless</div>
              <Link href="/wave" style={{ display: "block", textAlign: "center", color: "var(--text)", fontSize: 13, fontWeight: 600, marginTop: 10 }}>View full wave history</Link>
            </Panel>

            <Panel title="Shortcuts">
              <Link href="/wallet?tab=send" className="link-row"><IconSend size={15} /> Send tokens</Link>
              <Link href="/wallet?tab=history" className="link-row"><IconClipboard size={15} /> Transfer history</Link>
              <Link href={`/profile/${displayAddress}`} className="link-row"><IconUser size={15} /> View public profile</Link>
            </Panel>

            <SocialLinksCard />
          </div>
        </div>
      </div>
    </PageShell>
  );
}
