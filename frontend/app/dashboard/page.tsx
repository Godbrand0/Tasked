"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useAccount } from "wagmi";
import { formatUnits } from "viem";
import PageShell from "@/components/ui/PageShell";
import TaskCard from "@/components/ui/TaskCard";
import { DashHero, HeroBadge, Panel, TaskRow } from "@/components/ui/Dashboard";
import LoadingState from "@/components/ui/LoadingState";
import { SkeletonCard, SkeletonRow } from "@/components/ui/Skeleton";
import EmptyState from "@/components/ui/EmptyState";
import Button from "@/components/ui/Button";
import SocialLinksCard from "@/components/ui/SocialLinksCard";
import { IconClipboard, IconSearch, IconTrophy, IconLandmark, IconBallot, IconUser, IconTarget } from "@/components/icons";
import { formatMUSD, formatEarnedBreakdown, payoutAmount, TIERS, MUSD_DECIMALS, ROLE_LABELS } from "@/lib/constants";
import { useCommunityWins } from "@/lib/use-community-wins";
import { useWallet, formatAddress } from "@/lib/wallet-context";
import { formatTokenAmount } from "@/lib/send-tokens";
import Address from "@/components/ui/Address";
import { useHiddenTaskIds, visibleTasks } from "@/lib/use-moderation";
import { useAllTasks, useCurrentWave, useUsersBatch, useProfilesBatch, useTasksWithCounts, mapOnChainTask } from "@/lib/use-taskify";

export default function DashboardPage() {
  const { address } = useAccount();
  const { username, role, experienceLevel, tasksCompleted, githubVerified, avatarUrl, musdRawBalance, mezoRawBalance } = useWallet();
  const displayUsername = username || formatAddress(address ?? "");

  const { data: onchainTasks, isLoading: tasksLoading } = useAllTasks();
  const { data: usersByAddress } = useUsersBatch((onchainTasks ?? []).map(t => t.creator));
  const allTasks = useMemo(
    () => (onchainTasks ?? []).map(t => mapOnChainTask(t, usersByAddress?.[t.creator.toLowerCase()] ?? "")),
    [onchainTasks, usersByAddress]
  );

  // Role is only an identity label — it picks which view is shown first, not
  // what you can do. Everything is derived from what the wallet actually did.
  const me = address?.toLowerCase();
  // Earnings: tasks this wallet was paid for (assigned dev tasks + won
  // community tasks), each counted at what it actually paid out.
  const communityWins = useCommunityWins(address);
  const postedTasks = allTasks.filter((t) => me && t.creator.toLowerCase() === me);
  const workingTasks = allTasks.filter((t) => me && (t.assignee?.toLowerCase() === me || communityWins.has(t.id)));
  const isActive = (status: string) => ["OPEN", "ASSIGNED", "IN_PROGRESS", "SUBMITTED", "GRANT_PENDING"].includes(status);
  const activePosted = postedTasks.filter((t) => isActive(t.status));
  const completedTasks = allTasks
    .filter((t) => t.status === "FUNDS_RELEASED" && me &&
      (t.assignee?.toLowerCase() === me || communityWins.has(t.id)))
    .map((t) => ({ ...t, amount: payoutAmount(t, communityWins.get(t.id)) }));
  // Kept as a per-task list rather than a summed number — MUSD and MEZO
  // amounts can't be added together, so the stat groups by token instead.
  const escrowedTasks = postedTasks.filter((t) => !["FUNDS_RELEASED", "CANCELLED", "EXPIRED"].includes(t.status));

  // Open bounties this wallet could take: not its own, and for development
  // tasks within its experience tier. Held or removed tasks stay hidden.
  const hidden = useHiddenTaskIds();
  const openForMe = useTasksWithCounts(
    visibleTasks(onchainTasks ?? [], hidden, address)
      .map((t) => mapOnChainTask(t, usersByAddress?.[t.creator.toLowerCase()] ?? ""))
      .filter((t) => t.status === "OPEN" && t.creator.toLowerCase() !== me && t.deadline * 1000 > Date.now() &&
        (t.kind === "community" || (t.experienceMin <= experienceLevel && t.experienceMax >= experienceLevel)))
      .sort((a, b) => b.id - a.id)
      .slice(0, 4)
  );
  const { data: profiles } = useProfilesBatch(openForMe.map((t) => t.creator));

  const [tabOverride, setTabOverride] = useState<"posted" | "working" | null>(null);
  const tab = tabOverride ?? (role === "contributor" ? "working" : "posted");
  const myTasks = tab === "posted" ? postedTasks : workingTasks;

  const { wave, isLoading: waveLoading } = useCurrentWave();
  const poolAmountHuman = Number(formatUnits(wave.poolAmount, MUSD_DECIMALS));

  const tier = TIERS[experienceLevel] ?? TIERS[0];
  const displayRole = role ?? "creator";
  const stats: Record<"posted" | "working", { label: string; value: string }[]> = {
    posted: [
      { label: "Tasks Posted", value: String(postedTasks.length) },
      { label: "Active posts", value: String(activePosted.length) },
      { label: "Set aside",      value: formatEarnedBreakdown(escrowedTasks) },
    ],
    working: [
      { label: "Tasks Done",   value: String(tasksCompleted) },
      { label: "Total Earned", value: formatEarnedBreakdown(completedTasks) },
    ],
  };
  const statOrder: ("posted" | "working")[] = tab === "posted" ? ["posted", "working"] : ["working", "posted"];

  return (
    <PageShell>
      <div className="page">
        <DashHero
          avatar={avatarUrl}
          avatarAlt={displayUsername}
          eyebrow="Welcome back"
          title={username || (address && <Address value={address} />)}
          badges={<><HeroBadge>{ROLE_LABELS[displayRole]}</HeroBadge>{githubVerified && <HeroBadge>GitHub Verified</HeroBadge>}<HeroBadge>{tier.label}</HeroBadge></>}
          actions={[{ href: "/tasks", label: "Find work" }, { href: "/create", label: "Post a task" }]}
          stats={tasksLoading ? [] : statOrder.flatMap((group) => stats[group])}
        />

        <div className="page-columns">
          <div className="stack" style={{ gap: 24 }}>
            <section>
              <div className="panel-head">
                <h2 className="panel-title">Open tasks for you</h2>
                <Link href="/tasks" style={{ fontSize: 13, fontWeight: 600, color: "var(--primary)" }}>See all</Link>
              </div>
              {tasksLoading ? (
                <div className="stack">{Array.from({ length: 2 }).map((_, i) => <SkeletonCard key={i} />)}</div>
              ) : openForMe.length === 0 ? (
                <div className="panel">
                  <EmptyState size="sm" icon={IconSearch} title="Nothing open for your level right now" description="New tasks show up here as they are posted" />
                </div>
              ) : (
                <div className="stack">
                  {openForMe.map((task) => <TaskCard key={task.id} task={task} creatorAvatarUrl={profiles?.[task.creator.toLowerCase()]?.avatarUrl ?? undefined} />)}
                </div>
              )}
            </section>

            <Panel title="Your tasks" aside={<Link href={tab === "posted" ? "/creator" : "/contributor"} style={{ fontWeight: 600, color: "var(--primary)" }}>View all</Link>}>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 14 }}>
                {(["posted", "working"] as const).map((t) => (
                  <button key={t} type="button" aria-pressed={tab === t} onClick={() => setTabOverride(t)} className="chip">
                    {t === "posted" ? `Posted (${postedTasks.length})` : `Working on (${workingTasks.length})`}
                  </button>
                ))}
              </div>
              {tasksLoading ? (
                <div>{Array.from({ length: 3 }).map((_, i) => <SkeletonRow key={i} variant="list" />)}</div>
              ) : myTasks.length === 0 ? (
                <EmptyState
                  size="sm"
                  icon={IconClipboard}
                  title="No tasks yet"
                  description={tab === "posted" ? "Post your first task to get started" : "Browse open tasks to get started"}
                  action={
                    <Button href={tab === "posted" ? "/create" : "/tasks"} variant="subtle" size="sm">
                      {tab === "posted" ? "Post a Task" : "Browse Tasks"}
                    </Button>
                  }
                />
              ) : (
                <div className="stack" style={{ gap: 8 }}>
                  {myTasks.slice(0, 5).map((task) => <TaskRow key={task.id} task={task} sub={`${formatMUSD(task.amount)} ${task.token}`} />)}
                </div>
              )}
            </Panel>
          </div>

          <div className="stack">
            <Panel title="Wallet">
              <div className="stack" style={{ gap: 8, marginBottom: 16 }}>
                <div className="kv"><span>MUSD</span><span>{formatTokenAmount(musdRawBalance)}</span></div>
                <div className="kv"><span>MEZO</span><span>{formatTokenAmount(mezoRawBalance)}</span></div>
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <Button href="/wallet?tab=send" size="sm" style={{ flex: 1 }}>Send</Button>
                <Button href="/wallet?tab=history" variant="outline" size="sm" style={{ flex: 1 }}>History</Button>
              </div>
            </Panel>

            <Panel title={waveLoading ? "Monthly bonus" : `Bonus round ${wave.waveId}`} className="panel-action">
              {waveLoading ? (
                <LoadingState size="sm" label="Loading bonus info…" />
              ) : (
                <>
                  <div className="stack" style={{ gap: 8, marginBottom: 16 }}>
                    <div className="kv"><span>Pool</span><span>{formatMUSD(poolAmountHuman)} MUSD</span></div>
                    <div className="kv"><span>Tasks this round</span><span>{wave.totalTasks}</span></div>
                  </div>
                  <Button href="/creator" size="sm" style={{ width: "100%", marginBottom: 10 }}>Claim Reward</Button>
                  <Link href="/wave" style={{ display: "block", textAlign: "center", color: "var(--text)", fontSize: 13, fontWeight: 600 }}>View past rounds</Link>
                </>
              )}
            </Panel>

            <Panel title="More">
              <Link href={`/profile/${address ?? ""}`} className="link-row"><IconUser size={15} /> Public profile</Link>
              <Link href="/leaderboard" className="link-row"><IconTrophy size={15} /> Leaderboard</Link>
              <Link href="/support" className="link-row"><IconLandmark size={15} /> Support the community fund</Link>
              <Link href="/vote" className="link-row"><IconBallot size={15} /> Vote on funding</Link>
              <Link href="/settings" className="link-row"><IconTarget size={15} /> Settings</Link>
            </Panel>

            <SocialLinksCard />
          </div>
        </div>
      </div>
    </PageShell>
  );
}
