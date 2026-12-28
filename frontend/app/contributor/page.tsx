"use client";

import Select from "@/components/ui/Select";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useAccount } from "wagmi";
import PageShell from "@/components/ui/PageShell";
import { DashHero, HeroBadge, Panel, TaskRow } from "@/components/ui/Dashboard";
import TaskCard from "@/components/ui/TaskCard";
import EmptyState from "@/components/ui/EmptyState";
import SocialLinksCard from "@/components/ui/SocialLinksCard";
import { IconTarget, IconSend, IconClipboard, IconUser } from "@/components/icons";
import { formatMUSD, formatEarnedBreakdown, payoutAmount, TIERS } from "@/lib/constants";
import { useCommunityWins } from "@/lib/use-community-wins";
import { useWallet, formatAddress } from "@/lib/wallet-context";
import Address from "@/components/ui/Address";
import { useAllTasks, useAppliedTaskIds, useTaskifyTx, useTasksWithCounts, useUsersBatch, useProfilesBatch, mapOnChainTask } from "@/lib/use-taskify";
import { formatContractError } from "@/lib/errors";
import { authedFetch } from "@/lib/authed-fetch";

export default function ContributorPage() {
  const { username, experienceLevel, tasksCompleted, connected, isRegistered, avatarUrl } = useWallet();
  const { address } = useAccount();
  const { send } = useTaskifyTx();
  const [showAll, setShowAll] = useState(false);
  const [tierChoice, setTierChoice] = useState(experienceLevel);
  const [updatingTier, setUpdatingTier] = useState(false);
  const [tierError, setTierError] = useState("");
  const [submittingActive, setSubmittingActive] = useState(false);
  const displayName = (connected && isRegistered && username) ? username : formatAddress(address ?? "");
  const myTier = (connected && isRegistered) ? experienceLevel : 0;

  const { data: onchainTasks } = useAllTasks();
  const { data: usersByAddress } = useUsersBatch((onchainTasks ?? []).map(t => t.creator));
  const { data: profilesByAddress } = useProfilesBatch((onchainTasks ?? []).map(t => t.creator));
  const allTasksBase = useMemo(
    () => (onchainTasks ?? []).map(t => {
      const addr = t.creator.toLowerCase();
      const onchainUsername = usersByAddress?.[addr] ?? "";
      const profile = profilesByAddress?.[addr];
      return mapOnChainTask(t, profile?.displayName || onchainUsername);
    }),
    [onchainTasks, usersByAddress, profilesByAddress]
  );
  const allTasks = useTasksWithCounts(allTasksBase);

  const openDevTasks = allTasks.filter(t => t.status === "OPEN" && t.kind === "development");
  const matchedTasks = openDevTasks.filter((t) => t.experienceMin <= myTier && t.experienceMax >= myTier);
  const outOfRangeTasks = openDevTasks.filter((t) => !(t.experienceMin <= myTier && t.experienceMax >= myTier));

  const { data: appliedIds } = useAppliedTaskIds(openDevTasks.map(t => t.id), address);
  const appliedTasks = allTasks.filter((t) => appliedIds?.includes(t.id));
  const activeTask = allTasks.find((t) => t.assignee && address && t.assignee.toLowerCase() === address.toLowerCase() && ["ASSIGNED", "IN_PROGRESS", "SUBMITTED"].includes(t.status));

  const communityWins = useCommunityWins(address);

  // amount = what this contributor was actually paid, not the whole bounty.
  const completedTasks = allTasks
    .filter(t =>
      t.status === "FUNDS_RELEASED" &&
      ((t.assignee && address && t.assignee.toLowerCase() === address.toLowerCase()) || communityWins.has(t.id))
    )
    .map(t => ({ ...t, amount: payoutAmount(t, communityWins.get(t.id)) }));

  const count = (n: number) => `${n} task${n !== 1 ? "s" : ""}`;

  async function handleUpdateTier() {
    setUpdatingTier(true);
    setTierError("");
    try {
      await send("updateExperience", [tierChoice]);
    } catch (err) {
      setTierError(formatContractError(err, "Failed to update tier. Check the 1-day cooldown."));
    } finally {
      setUpdatingTier(false);
    }
  }

  async function handleSubmitActive() {
    if (!activeTask) return;
    setSubmittingActive(true);
    try {
      await send("submitTask", [BigInt(activeTask.id)]);
      authedFetch("/api/notify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recipient: activeTask.creator, type: "work_submitted", taskId: activeTask.id }),
      }).catch(() => {});
    } catch {
      // surfaced via task detail page on next visit
    } finally {
      setSubmittingActive(false);
    }
  }

  return (
    <PageShell>
      <div className="page">
        <DashHero
          avatar={avatarUrl}
          avatarAlt={displayName}
          eyebrow="Your work"
          title={(connected && isRegistered && username) ? username : (address && <Address value={address} />)}
          badges={<><HeroBadge>Contributor</HeroBadge><HeroBadge>Tier {myTier} · {TIERS[myTier].label}</HeroBadge></>}
          actions={[{ href: "/tasks", label: "Find work" }]}
          stats={[
            { label: "Tasks completed", value: tasksCompleted },
            { label: "Total earned", value: formatEarnedBreakdown(completedTasks) },
            { label: "Matched tasks", value: matchedTasks.length },
          ]}
        />

        <div className="page-columns">
          <div className="stack">
            {activeTask && (
              <Panel title="Active task" className="panel-action">
                <TaskRow task={activeTask} sub={`${formatMUSD(activeTask.amount)} ${activeTask.token}`}
                  action={activeTask.status === "IN_PROGRESS" && (
                    <button disabled={submittingActive} onClick={handleSubmitActive} className="btn-motion" style={{ background: "var(--primary)", color: "var(--on-primary)", fontWeight: 700, fontSize: 13, padding: "8px 16px", borderRadius: 10, border: "none", cursor: submittingActive ? "not-allowed" : "pointer", opacity: submittingActive ? 0.7 : 1 }}>
                      {submittingActive ? "Confirming…" : "Submit Work"}
                    </button>
                  )} />
              </Panel>
            )}

            <section>
              <div className="panel-head">
                <div>
                  <h2 className="panel-title">Matched for you</h2>
                  <div style={{ fontSize: 13, color: "var(--text-dim)" }}>Within your {TIERS[myTier].label} experience tier</div>
                </div>
                <span style={{ fontSize: 13, color: "var(--text-dim)" }}>{count(matchedTasks.length)}</span>
              </div>
              {matchedTasks.length > 0 ? (
                <div className="stack">
                  {matchedTasks.map((task) => <TaskCard key={task.id} task={task} creatorAvatarUrl={profilesByAddress?.[task.creator.toLowerCase()]?.avatarUrl ?? undefined} />)}
                </div>
              ) : (
                <div className="panel">
                  <EmptyState size="sm" icon={IconTarget} title="No matched tasks right now" description="Check back soon, or browse all tasks" />
                </div>
              )}
              {outOfRangeTasks.length > 0 && (
                <>
                  <button onClick={() => setShowAll(!showAll)} className="chip" style={{ marginTop: 14 }}>
                    {showAll ? "Hide" : "Show"} {count(outOfRangeTasks.length)} outside your tier
                  </button>
                  {showAll && (
                    <div className="stack" style={{ marginTop: 14, opacity: 0.55 }}>
                      {outOfRangeTasks.map((task) => <TaskCard key={task.id} task={task} creatorAvatarUrl={profilesByAddress?.[task.creator.toLowerCase()]?.avatarUrl ?? undefined} />)}
                    </div>
                  )}
                </>
              )}
            </section>

            {appliedTasks.length > 0 && (
              <Panel title="Applications" aside={count(appliedTasks.length)}>
                <div className="stack" style={{ gap: 8 }}>
                  {appliedTasks.map((task) => <TaskRow key={task.id} task={task} sub={`${formatMUSD(task.amount)} ${task.token}`} />)}
                </div>
              </Panel>
            )}

            {completedTasks.length > 0 && (
              <Panel title="Completed" aside={count(completedTasks.length)}>
                <div className="stack" style={{ gap: 8 }}>
                  {completedTasks.map((task) => <TaskRow key={task.id} task={task} sub={`${formatMUSD(task.amount)} ${task.token} earned`} />)}
                </div>
              </Panel>
            )}
          </div>

          <div className="stack">
            <Panel title="Experience">
              <p style={{ fontSize: 13, color: "var(--text-dim)", margin: "0 0 12px" }}>1-day cooldown after each update.</p>
              <div style={{ marginBottom: 10 }}>
                <Select label="Experience tier" value={tierChoice} onChange={setTierChoice} options={TIERS.map((t) => ({ value: t.id, label: t.label, hint: t.years }))} />
              </div>
              <button disabled={updatingTier} onClick={handleUpdateTier} className="btn-motion" style={{ width: "100%", background: "var(--text)", border: "none", color: "var(--bg)", fontWeight: 700, fontSize: 14, padding: "11px", borderRadius: 12, cursor: updatingTier ? "not-allowed" : "pointer", opacity: updatingTier ? 0.7 : 1 }}>
                {updatingTier ? "Confirming…" : "Update Tier"}
              </button>
              {tierError && <div style={{ fontSize: 12, color: "var(--danger)", marginTop: 8 }}>{tierError}</div>}
            </Panel>

            <Panel title="Shortcuts">
              <Link href="/wallet?tab=send" className="link-row"><IconSend size={15} /> Send tokens</Link>
              <Link href="/wallet?tab=history" className="link-row"><IconClipboard size={15} /> Transfer history</Link>
              {address && <Link href={`/profile/${address}`} className="link-row"><IconUser size={15} /> View public profile</Link>}
            </Panel>

            <SocialLinksCard />
          </div>
        </div>
      </div>
    </PageShell>
  );
}
