"use client";

import { useMemo } from "react";
import Link from "next/link";
import { formatUnits } from "viem";
import PageShell from "@/components/ui/PageShell";
import Avatar from "@/components/ui/Avatar";
import EmptyState from "@/components/ui/EmptyState";
import Address from "@/components/ui/Address";
import { formatAddress } from "@/lib/wallet-context";
import { IconTrophy, IconMedal, IconCheck } from "@/components/icons";
import { formatMUSD, MUSD_DECIMALS } from "@/lib/constants";
import { MUSD_ADDRESS } from "@/lib/taskify";
import { useAllTasks, useCurrentWave, useUsersBatchFull, useProfilesBatch } from "@/lib/use-taskify";

const MEDAL_COLORS = ["#FFD700", "#C0C0C0", "#CD7F32"];

interface LeaderboardEntry {
  address: string;
  username: string;
  avatarUrl?: string;
  githubVerified: boolean;
  selfFundedTasksPosted: number;
}

export default function LeaderboardPage() {
  const { data: onchainTasks } = useAllTasks();
  const { wave } = useCurrentWave();
  const poolAmountHuman = Number(formatUnits(wave.poolAmount, MUSD_DECIMALS));

  // Mirrors _escrowSelfFunded's counting rule exactly: only self-funded
  // tasks paid in MUSD, created since this wave started, count toward the
  // creator leaderboard / wave reward.
  const counts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const t of onchainTasks ?? []) {
      if (t.fundingType !== 0) continue; // Self only
      if (t.token.toLowerCase() !== MUSD_ADDRESS.toLowerCase()) continue;
      if (t.createdAt < wave.startTime) continue;
      const key = t.creator.toLowerCase();
      map[key] = (map[key] ?? 0) + 1;
    }
    return map;
  }, [onchainTasks, wave.startTime]);

  const creatorAddresses = Object.keys(counts);
  const { data: usersByAddress } = useUsersBatchFull(creatorAddresses);
  const { data: profilesByAddress } = useProfilesBatch(creatorAddresses);

  const sorted: LeaderboardEntry[] = useMemo(() => {
    return creatorAddresses
      .map((address) => {
        const profile = profilesByAddress?.[address];
        return {
          address,
          username: profile?.displayName || usersByAddress?.[address]?.username || "",
          avatarUrl: profile?.avatarUrl ?? undefined,
          // On-chain flag is only set at registration (no longer collected there);
          // GitHub is normally linked off-chain from Settings afterward.
          githubVerified: (usersByAddress?.[address]?.githubVerified ?? false) || Boolean(profile?.githubHandle),
          selfFundedTasksPosted: counts[address],
        };
      })
      .sort((a, b) => b.selfFundedTasksPosted - a.selfFundedTasksPosted);
  }, [creatorAddresses, usersByAddress, profilesByAddress, counts]);

  const top3 = sorted.slice(0, 3);
  const rest = sorted.slice(3);

  function waveShare(tasksPosted: number) {
    return wave.totalTasks > 0 ? (poolAmountHuman * tasksPosted) / wave.totalTasks : 0;
  }

  return (
    <PageShell>
      <div className="page">
        <div className="block-primary dash-hero">
          <h1>Top owners</h1>
          <p style={{ fontSize: 14, color: "var(--text-dim)", margin: "8px 0 0", maxWidth: 560 }}>
            Ranked by self-funded tasks posted this wave (Wave #{wave.waveId}). Grant-funded tasks don&apos;t count; only posters who commit their own MUSD earn wave rewards.
          </p>
          <dl className="dash-stats">
            <div><dt>Wave pool</dt><dd>{formatMUSD(poolAmountHuman)} MUSD</dd></div>
            <div><dt>Tasks this wave</dt><dd>{wave.totalTasks}</dd></div>
            <div><dt>Ranked owners</dt><dd>{sorted.length}</dd></div>
          </dl>
        </div>

        {sorted.length === 0 ? (
          <div className="panel">
            <EmptyState size="lg" icon={IconTrophy} title="No self-funded tasks posted this wave yet" />
          </div>
        ) : (
          <div className="split">
            {/* Top 3 podium */}
            <div className="podium" style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 12, marginBottom: 16, alignItems: "end" }}>
              {[top3[1], top3[0], top3[2]].map((creator, visualIdx) => {
                if (!creator) return <div key={visualIdx} />;
                const rank = sorted.indexOf(creator);
                const heights = [260, 320, 230];
                return (
                  <Link key={creator.address} href={`/profile/${creator.address}`} style={{ textDecoration: "none" }}>
                    <div className="card-hover podium-card" data-rank={rank} style={{ minHeight: heights[visualIdx], border: "1px solid transparent" }}>
                      <IconMedal size={28} color={MEDAL_COLORS[rank]} />
                      <Avatar src={creator.avatarUrl} alt={creator.username || formatAddress(creator.address)} size={44} fontSize={16} gradient="linear-gradient(135deg, var(--primary), var(--secondary))" />
                      <div style={{ fontSize: 14, fontWeight: 700, color: "var(--text)" }}>{creator.username || <Address value={creator.address} />}</div>
                      <div style={{ fontSize: 28, fontWeight: 700, color: "var(--text)", lineHeight: 1.1 }}>{creator.selfFundedTasksPosted}</div>
                      <div style={{ fontSize: 12, color: "var(--text-dim)" }}>self-funded tasks</div>
                    </div>
                  </Link>
                );
              })}
            </div>

            {/* Full list */}
            <section className="panel">
              <h2 className="panel-title">Full ranking</h2>
              <div className="stack" style={{ gap: 8 }}>
                {sorted.map((creator, i) => (
                  <div key={creator.address} className="row">
                    <Link href={`/profile/${creator.address}`} className="row-main" style={{ display: "flex", alignItems: "center", gap: 12 }}>
                      <span className="rank">{i + 1}</span>
                      <Avatar src={creator.avatarUrl} alt={creator.username || formatAddress(creator.address)} size={36} fontSize={14} gradient={`linear-gradient(135deg, hsl(${(i * 60) % 360}, 70%, 50%), hsl(${(i * 60 + 120) % 360}, 70%, 50%))`} />
                      <span style={{ minWidth: 0 }}>
                        <span className="row-title" style={{ display: "block", overflowWrap: "anywhere" }}>{creator.username || <Address value={creator.address} />}</span>
                        <span className="row-sub" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                          {creator.selfFundedTasksPosted} task{creator.selfFundedTasksPosted !== 1 ? "s" : ""} posted
                          {creator.githubVerified && <> · <IconCheck size={12} /> GitHub</>}
                        </span>
                      </span>
                    </Link>
                    <div style={{ textAlign: "right" }}>
                      <div style={{ fontSize: 17, fontWeight: 700, color: "var(--text)" }}>{formatMUSD(waveShare(creator.selfFundedTasksPosted))} MUSD</div>
                      <div className="row-sub">est. wave share</div>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}

        <div style={{ textAlign: "center", marginTop: 24, fontSize: 13, color: "var(--text-dim)" }}>
          Rankings reset every wave epoch (~30 days) · <Link href="/create" style={{ color: "var(--primary)" }}>Post a task</Link>
        </div>
      </div>
    </PageShell>
  );
}
