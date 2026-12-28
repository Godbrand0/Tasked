"use client";

import { use, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import PageShell from "@/components/ui/PageShell";
import { DashHero, HeroBadge, Notice, Panel, TaskRow } from "@/components/ui/Dashboard";
import Avatar from "@/components/ui/Avatar";
import LoadingState from "@/components/ui/LoadingState";
import SocialLinksCard from "@/components/ui/SocialLinksCard";
import Address from "@/components/ui/Address";
import { formatAddress } from "@/lib/wallet-context";
import { IconUser } from "@/components/icons";
import { formatMUSD, formatEarnedBreakdown, earnedByToken, payoutAmount, TIERS, ROLE_LABELS } from "@/lib/constants";
import { useCommunityWins } from "@/lib/use-community-wins";
import { useAllTasks, useTaskifyUser, mapOnChainTask } from "@/lib/use-taskify";
import { useCreatorStanding } from "@/lib/use-moderation";

export default function ProfilePage({ params }: { params: Promise<{ address: string }> }) {
  const { address } = use(params);
  const { user, isLoading: userLoading } = useTaskifyUser(address);
  const { data: onchainTasks } = useAllTasks();
  const standing = useCreatorStanding(address);
  const [avatarUrl, setAvatarUrl] = useState("");
  const [githubHandleOffchain, setGithubHandleOffchain] = useState("");

  useEffect(() => {
    fetch(`/api/profile?address=${address}`)
      .then((res) => res.json())
      .then((data: { profile?: { github_handle?: string; github_avatar_url?: string; x_avatar_url?: string; google_avatar_url?: string; custom_avatar_url?: string } }) => {
        setAvatarUrl(data.profile?.custom_avatar_url || data.profile?.google_avatar_url || data.profile?.github_avatar_url || data.profile?.x_avatar_url || "");
        setGithubHandleOffchain(data.profile?.github_handle ?? "");
      })
      .catch(() => {});
  }, [address]);

  const communityWins = useCommunityWins(address);

  const myTasks = useMemo(
    () => (onchainTasks ?? [])
      .filter(t => t.assignee?.toLowerCase() === address.toLowerCase() || communityWins.has(t.id))
      .map(t => mapOnChainTask(t, user.username)),
    [onchainTasks, address, user.username, communityWins]
  );
  // amount = what this person was actually paid, not the whole bounty.
  const completedTasks = myTasks
    .filter((t) => t.status === "FUNDS_RELEASED")
    .map((t) => ({ ...t, amount: payoutAmount(t, communityWins.get(t.id)) }));
  const appliedTasks = myTasks.filter((t) => t.status !== "FUNDS_RELEASED");

  const tier = TIERS[user.experienceLevel] ?? TIERS[0];
  const displayName = user.username || formatAddress(address);
  // GitHub can be linked entirely off-chain post-registration (see
  // lib/wallet-context.tsx) — "verified" here has to check both sources.
  const githubVerified = user.githubVerified || Boolean(githubHandleOffchain);

  if (userLoading) {
    return (
      <PageShell>
        <div className="page" style={{ maxWidth: 600 }}>
          <LoadingState size="lg" label="Loading profile…" />
        </div>
      </PageShell>
    );
  }

  if (!user.role) {
    return (
      <PageShell>
        <Notice icon={<IconUser size={44} />} title="Not registered">
          <p className="page-lead" style={{ overflowWrap: "anywhere" }}>{address}</p>
          <Link href="/leaderboard" className="solid btn-motion">Back to leaderboard</Link>
        </Notice>
      </PageShell>
    );
  }

  return (
    <PageShell>
      <div className="page">
        <DashHero
          avatar={avatarUrl}
          avatarAlt={displayName}
          eyebrow={<span style={{ fontFamily: "var(--font-geist-mono)", overflowWrap: "anywhere" }}><Address value={address}>{address}</Address></span>}
          title={user.username || <Address value={address} />}
          badges={<>
            <HeroBadge>{user.role === 1 ? ROLE_LABELS.creator : ROLE_LABELS.contributor}</HeroBadge>
            {githubVerified && <HeroBadge>✓ GitHub Verified</HeroBadge>}
            <HeroBadge>Tier {tier.id} · {tier.label}</HeroBadge>
            {standing && (
              <span title={standing === "blocked" ? "Taskify has blocked this creator from posting tasks" : "Taskify has received reports that this creator didn't pay as promised"}
                style={{ padding: "3px 12px", borderRadius: 99, background: "#FFFFFF", color: "#B8253E", fontSize: 12, fontWeight: 700 }}>
                {standing === "blocked" ? "Blocked creator" : "Reported for non-payment"}
              </span>
            )}
          </>}
          actions={[]}
          stats={[
            { label: "Tasks completed", value: user.tasksCompleted },
            { label: "Total earned", value: formatEarnedBreakdown(completedTasks) },
          ]}
        />

        <div className="page-columns">
          <div className="stack">
            <Panel title="Completed bounties" aside={user.tasksCompleted}>
              {completedTasks.length === 0 ? (
                <div style={{ textAlign: "center", padding: "28px 0", color: "var(--text-dim)", fontSize: 14 }}>Completed tasks will appear here</div>
              ) : (
                <div className="stack" style={{ gap: 8 }}>
                  {completedTasks.map((task) => <TaskRow key={task.id} task={task} sub={`${formatMUSD(task.amount)} ${task.token}`} />)}
                </div>
              )}
            </Panel>

            {appliedTasks.length > 0 && (
              <Panel title="Active tasks" aside={appliedTasks.length}>
                <div className="stack" style={{ gap: 8 }}>
                  {appliedTasks.map((task) => <TaskRow key={task.id} task={task} sub={`Task #${task.id}`} />)}
                </div>
              </Panel>
            )}
          </div>

          <div className="stack">
            <Panel title="Public profile">
              <div className="stack" style={{ gap: 10 }}>
                <div className="kv"><span>Experience tier</span><span>{tier.label}</span></div>
                <div className="kv"><span>Years of experience</span><span>{tier.years}</span></div>
                <div className="kv"><span>GitHub</span><span>{githubVerified ? `@${githubHandleOffchain || displayName}` : "Not verified"}</span></div>
                <div className="kv"><span>Registered</span><span>{user.registeredAt > 0 ? new Date(user.registeredAt * 1000).toLocaleDateString() : "N/A"}</span></div>
              </div>
            </Panel>

            <Panel title="Earnings breakdown">
              <div className="stack" style={{ gap: 10 }}>
                <div className="kv"><span>Total earned</span><span>{formatEarnedBreakdown(completedTasks)}</span></div>
                <div className="kv"><span>Tasks completed</span><span>{user.tasksCompleted}</span></div>
                {Object.entries(earnedByToken(completedTasks)).map(([token, amt]) => (
                  <div key={token} className="kv">
                    <span>Avg per task ({token})</span>
                    <span>{formatMUSD(amt / completedTasks.filter(t => t.token === token).length)} {token}</span>
                  </div>
                ))}
              </div>
            </Panel>

            <SocialLinksCard />

            <Link href="/leaderboard" className="chip" style={{ textAlign: "center", textDecoration: "none" }}>View full leaderboard</Link>
          </div>
        </div>
      </div>
    </PageShell>
  );
}
