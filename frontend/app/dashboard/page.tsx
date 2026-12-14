"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useAccount } from "wagmi";
import { formatUnits } from "viem";
import { Badge, TierBadge, StatusBadge } from "@/components/ui/Badge";
import PageShell, { Container } from "@/components/ui/PageShell";
import LoadingState from "@/components/ui/LoadingState";
import { SkeletonRow } from "@/components/ui/Skeleton";
import EmptyState from "@/components/ui/EmptyState";
import Button from "@/components/ui/Button";
import SocialLinksCard from "@/components/ui/SocialLinksCard";
import { IconClipboard, IconSearch, IconTrophy, IconLandmark, IconBallot } from "@/components/icons";
import { formatMUSD, formatEarnedBreakdown, payoutAmount, TIERS, MUSD_DECIMALS, ROLE_LABELS } from "@/lib/constants";
import { useCommunityWins } from "@/lib/use-community-wins";
import { useWallet, formatAddress } from "@/lib/wallet-context";
import { formatTokenAmount } from "@/lib/send-tokens";
import Address from "@/components/ui/Address";
import { useAllTasks, useCurrentWave, useUsersBatch, mapOnChainTask } from "@/lib/use-taskify";

export default function DashboardPage() {
  const { address } = useAccount();
  const { username, role, experienceLevel, tasksCompleted, githubVerified, musdRawBalance, mezoRawBalance } = useWallet();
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

  const [tabOverride, setTabOverride] = useState<"posted" | "working" | null>(null);
  const tab = tabOverride ?? (role === "contributor" ? "working" : "posted");
  const myTasks = tab === "posted" ? postedTasks : workingTasks;

  const { wave, isLoading: waveLoading } = useCurrentWave();
  const poolAmountHuman = Number(formatUnits(wave.poolAmount, MUSD_DECIMALS));

  const tier = TIERS[experienceLevel] ?? TIERS[0];
  const displayRole = role ?? "creator";
  const stats: Record<"posted" | "working", { label: string; value: string; color: string; figure: boolean }[]> = {
    posted: [
      { label: "Tasks Posted", value: String(postedTasks.length),         color: "var(--primary)", figure: true },
      { label: "Active",       value: String(activePosted.length),        color: "var(--blue)",    figure: true },
      { label: "Rewards held",     value: formatEarnedBreakdown(escrowedTasks), color: "var(--success)", figure: true },
    ],
    working: [
      { label: "Tasks Done",   value: String(tasksCompleted),             color: "var(--success)", figure: true },
      { label: "Total Earned", value: formatEarnedBreakdown(completedTasks), color: "var(--primary)", figure: true },
      { label: "Experience",   value: tier.label,                         color: tier.color,       figure: false },
    ],
  };
  const statOrder: ("posted" | "working")[] = tab === "posted" ? ["posted", "working"] : ["working", "posted"];

  return (
    <PageShell>
      <Container maxWidth={1100} style={{ padding: "40px 24px" }}>
        {/* Welcome banner */}
        <div style={{ background: "linear-gradient(135deg, var(--surface) 0%, var(--bg-alt) 100%)", border: "1px solid color-mix(in srgb, var(--primary) 13%, transparent)", borderRadius: 20, padding: "32px 36px", marginBottom: 40, position: "relative", overflow: "hidden" }}>
          <div style={{ position: "absolute", top: -60, right: -60, width: 240, height: 240, background: "radial-gradient(ellipse, color-mix(in srgb, var(--primary) 8%, transparent) 0%, transparent 70%)", pointerEvents: "none" }} />
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 16 }}>
            <div>
              <div style={{ fontSize: 13, color: "var(--text-dim)", marginBottom: 6 }}>Welcome back</div>
              <h1 style={{ fontSize: 28, fontWeight: 800, color: "var(--text)", margin: "0 0 10px", letterSpacing: "-0.02em" }}>{username || (address && <Address value={address} />)}</h1>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                <Badge color={displayRole === "creator" ? "orange" : "purple"}>
                  {ROLE_LABELS[displayRole]}
                </Badge>
                {githubVerified && <Badge color="green">GitHub Verified</Badge>}
                <TierBadge tier={experienceLevel} />
              </div>
            </div>
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
              <Link href="/create" className="btn-motion" style={{ background: "color-mix(in srgb, var(--primary) 9%, transparent)", border: "1px solid color-mix(in srgb, var(--primary) 19%, transparent)", color: "var(--primary)", fontWeight: 700, fontSize: 14, padding: "12px 20px", borderRadius: 10, textDecoration: "none" }}>Post a Task</Link>
              <Link href="/tasks" className="btn-motion" style={{ background: "color-mix(in srgb, var(--secondary) 9%, transparent)", border: "1px solid color-mix(in srgb, var(--secondary) 19%, transparent)", color: "var(--secondary-light)", fontWeight: 700, fontSize: 14, padding: "12px 20px", borderRadius: 10, textDecoration: "none" }}>Find Work</Link>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[1fr_320px]" style={{ gap: 32, alignItems: "start" }}>
          <div>
            {/* Overview stats */}
            {tasksLoading ? (
              <div className="grid grid-cols-1 sm:grid-cols-3" style={{ gap: 14, marginBottom: 36 }}>
                {Array.from({ length: 3 }).map((_, i) => <SkeletonRow key={i} />)}
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 18, marginBottom: 36 }}>
                {statOrder.map((group) => (
                  <div key={group}>
                    <div style={{ fontSize: 11, fontWeight: 700, color: "var(--text-dim)", letterSpacing: "0.06em", textTransform: "uppercase", marginBottom: 8 }}>
                      {group === "posted" ? "As a poster" : "As a contributor"}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3" style={{ gap: 14 }}>
                      {stats[group].map(({ label, value, color, figure }) => (
                        <div key={label} style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, padding: "18px 20px" }}>
                          <div className={figure ? "figure" : undefined} style={{ fontSize: 20, fontWeight: 800, color, marginBottom: 4 }}>{value}</div>
                          <div style={{ fontSize: 12, color: "var(--text-dim)" }}>{label}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Recent activity */}
            <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 14, padding: 24, marginBottom: 24 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
                <div style={{ display: "flex", gap: 6 }}>
                  {(["posted", "working"] as const).map((t) => (
                    <button key={t} onClick={() => setTabOverride(t)} className="btn-motion"
                      style={{ background: tab === t ? "color-mix(in srgb, var(--primary) 9%, transparent)" : "transparent", border: `1px solid ${tab === t ? "color-mix(in srgb, var(--primary) 19%, transparent)" : "var(--border)"}`, color: tab === t ? "var(--primary)" : "var(--text-muted)", fontSize: 13, fontWeight: 600, padding: "6px 12px", borderRadius: 8, cursor: "pointer" }}>
                      {t === "posted" ? `Posted (${postedTasks.length})` : `Working on (${workingTasks.length})`}
                    </button>
                  ))}
                </div>
                <Link href={tab === "posted" ? "/creator" : "/contributor"} className="btn-motion" style={{ fontSize: 13, color: "var(--primary)", textDecoration: "none" }}>View all →</Link>
              </div>
              {tasksLoading ? (
                <div>
                  {Array.from({ length: 3 }).map((_, i) => <SkeletonRow key={i} variant="list" />)}
                </div>
              ) : myTasks.slice(0, 5).length === 0 ? (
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
                <div style={{ display: "flex", flexDirection: "column", gap: 1 }}>
                  {myTasks.slice(0, 5).map((task) => (
                    <Link key={task.id} href={`/tasks/${task.id}`} className="task-row" style={{ textDecoration: "none" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "13px 0", borderBottom: "1px solid var(--border)" }}>
                        <div>
                          <div className="task-title" style={{ fontSize: 14, fontWeight: 600, color: "var(--text)", marginBottom: 2, transition: "color var(--duration-fast) ease" }}>{task.title}</div>
                          <div style={{ fontSize: 12, color: "var(--text-dim)" }}>{formatMUSD(task.amount)} {task.token}</div>
                        </div>
                        <StatusBadge status={task.status} />
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </div>

            {/* Explore */}
            <div className="grid grid-cols-1 sm:grid-cols-2" style={{ gap: 14 }}>
              <Link href="/tasks" className="card-hover" style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, padding: "20px", textDecoration: "none", display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ color: "var(--primary)" }}><IconSearch size={22} /></div>
                <div style={{ fontSize: 14, fontWeight: 700, color: "var(--text)" }}>Browse Tasks</div>
                <div style={{ fontSize: 12, color: "var(--text-dim)" }}>Find experience-matched bounties</div>
              </Link>
              <Link href="/leaderboard" className="card-hover" style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, padding: "20px", textDecoration: "none", display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ color: "var(--gold)" }}><IconTrophy size={22} /></div>
                <div style={{ fontSize: 14, fontWeight: 700, color: "var(--text)" }}>Leaderboard</div>
                <div style={{ fontSize: 12, color: "var(--text-dim)" }}>Top contributors by MUSD earned</div>
              </Link>
              <Link href="/support" className="card-hover" style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, padding: "20px", textDecoration: "none", display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ color: "var(--success)" }}><IconLandmark size={22} /></div>
                <div style={{ fontSize: 14, fontWeight: 700, color: "var(--text)" }}>Support the Pool</div>
                <div style={{ fontSize: 12, color: "var(--text-dim)" }}>Deposit MUSD into the grant pool</div>
              </Link>
              <Link href="/vote" className="card-hover" style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, padding: "20px", textDecoration: "none", display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ color: "var(--secondary-light)" }}><IconBallot size={22} /></div>
                <div style={{ fontSize: 14, fontWeight: 700, color: "var(--text)" }}>Vote on Grants</div>
                <div style={{ fontSize: 12, color: "var(--text-dim)" }}>Weigh in on grant applications</div>
              </Link>
            </div>
          </div>

          {/* Sidebar */}
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            {/* Wallet: balances + shortcuts to /wallet */}
            <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 14, padding: 24 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: "var(--text-dim)", letterSpacing: "0.06em", textTransform: "uppercase", marginBottom: 14 }}>Wallet</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 16 }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, gap: 12 }}>
                  <span style={{ color: "var(--text-dim)" }}>MUSD</span>
                  <span className="figure" style={{ color: "var(--success)", fontWeight: 600, overflowWrap: "anywhere", textAlign: "right" }}>{formatTokenAmount(musdRawBalance)}</span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, gap: 12 }}>
                  <span style={{ color: "var(--text-dim)" }}>MEZO</span>
                  <span className="figure" style={{ color: "var(--primary)", fontWeight: 600, overflowWrap: "anywhere", textAlign: "right" }}>{formatTokenAmount(mezoRawBalance)}</span>
                </div>
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <Button href="/wallet?tab=send" variant="subtle" size="sm" style={{ flex: 1 }}>Send</Button>
                <Button href="/wallet?tab=history" variant="outline" size="sm" style={{ flex: 1 }}>History</Button>
              </div>
            </div>

            {/* Profile card */}
            <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 14, padding: 24 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 20 }}>
                <div style={{ width: 44, height: 44, borderRadius: "50%", background: "linear-gradient(135deg, var(--primary), var(--secondary))", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18, fontWeight: 800, color: "white" }}>
                  {displayUsername.charAt(0).toUpperCase()}
                </div>
                <div>
                  <div style={{ fontSize: 15, fontWeight: 700, color: "var(--text)" }}>{username || (address && <Address value={address} />)}</div>
                  <div style={{ fontSize: 11, color: "var(--text-dim)", fontFamily: "var(--font-geist-mono)" }}>{address && <Address value={address}>{address.slice(0, 10)}…</Address>}</div>
                </div>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <Link href={`/profile/${address ?? ""}`} className="btn-motion" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 13, color: "var(--text-muted)", textDecoration: "none", padding: "8px 0", borderBottom: "1px solid var(--border)" }}>
                  <span>Public Profile</span><span style={{ color: "var(--primary)" }}>→</span>
                </Link>
                <Link href="/settings" className="btn-motion" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 13, color: "var(--text-muted)", textDecoration: "none", padding: "8px 0" }}>
                  <span>Settings</span><span style={{ color: "var(--text-muted)" }}>→</span>
                </Link>
              </div>
            </div>

            {/* Wave info */}
            <div style={{ background: "var(--surface)", border: "1px solid color-mix(in srgb, var(--primary) 13%, transparent)", borderRadius: 14, padding: 24 }}>
              {waveLoading ? (
                <LoadingState size="sm" label="Loading wave info…" />
              ) : (
                <>
                  <div style={{ fontSize: 12, fontWeight: 700, color: "var(--primary)", letterSpacing: "0.06em", textTransform: "uppercase", marginBottom: 14 }}>Wave #{wave.waveId}</div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 16 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}>
                      <span style={{ color: "var(--text-dim)" }}>Pool</span>
                      <span className="figure" style={{ color: "var(--primary)", fontWeight: 600 }}>{formatMUSD(poolAmountHuman)} MUSD</span>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}>
                      <span style={{ color: "var(--text-dim)" }}>Tasks this wave</span>
                      <span className="figure" style={{ color: "var(--text)", fontWeight: 600 }}>{wave.totalTasks}</span>
                    </div>
                  </div>
                  <Button href="/creator" variant="subtle" size="sm" style={{ width: "100%", marginBottom: 8 }}>
                    Claim Reward
                  </Button>
                  <Link href="/wave" className="btn-motion" style={{ display: "block", textAlign: "center", color: "var(--text-dim)", fontSize: 12, fontWeight: 600, textDecoration: "none" }}>
                    View wave history →
                  </Link>
                </>
              )}
            </div>

            <SocialLinksCard />
          </div>
        </div>
      </Container>
    </PageShell>
  );
}
