"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { formatUnits } from "viem";
import PageShell from "@/components/ui/PageShell";
import Avatar from "@/components/ui/Avatar";
import EmptyState from "@/components/ui/EmptyState";
import Address from "@/components/ui/Address";
import { formatAddress } from "@/lib/wallet-context";
import { IconTrophy, IconCheck } from "@/components/icons";
import { formatMUSD, MUSD_DECIMALS, FEE_BPS } from "@/lib/constants";
import { MUSD_ADDRESS } from "@/lib/taskify";
import { useAllTasks, useCurrentWave, useUsersBatchFull, useProfilesBatch } from "@/lib/use-taskify";

const PODIUM = [
  { height: "190px", fill: "#E0875A", delay: "0.3s", avatar: "linear-gradient(135deg, #A23E0B, #B45309)" },
  { height: "140px", fill: "#F2BC98", delay: "0.15s", avatar: "linear-gradient(135deg, #0F766E, #115E59)" },
  { height: "104px", fill: "#F6E4D8", delay: "0s", avatar: "linear-gradient(135deg, #57534E, #292524)" },
];

interface LeaderboardEntry {
  address: string;
  username: string;
  avatarUrl?: string;
  githubVerified: boolean;
  selfFundedTasksPosted: number;
}

const FUNDS_RELEASED = 5; // Taskify.Status.FundsReleased
const NOBODY = "0x0000000000000000000000000000000000000000";

export default function LeaderboardPage() {
  const [view, setView] = useState<"freelancers" | "clients">("freelancers");
  return (
    <PageShell>
      <div className="page">
        <div className="chips" role="group" aria-label="Choose a ranking" style={{ marginBottom: 22 }}>
          <button type="button" className="chip" aria-pressed={view === "freelancers"} onClick={() => setView("freelancers")}>Top freelancers</button>
          <button type="button" className="chip" aria-pressed={view === "clients"} onClick={() => setView("clients")}>Top clients</button>
        </div>
        {view === "freelancers" ? <Freelancers /> : <Clients />}
      </div>
    </PageShell>
  );
}

/** All-time: tasks finished and money earned, from completed jobs and community wins. */
function Freelancers() {
  const { data: tasks } = useAllTasks();
  const community = useQuery({
    queryKey: ["taskify", "winners"],
    queryFn: async () => {
      const res = await fetch("/api/winners");
      if (!res.ok) throw new Error("winners unavailable");
      return ((await res.json()) as { payouts: { taskId: number; winners: string[]; amount: string }[] }).payouts;
    },
  });

  const totals = useMemo(() => {
    const map: Record<string, { done: number; musd: bigint; mezo: bigint }> = {};
    const add = (who: string, amount: bigint, token: string) => {
      const row = (map[who.toLowerCase()] ??= { done: 0, musd: BigInt(0), mezo: BigInt(0) });
      row.done += 1;
      if (token.toLowerCase() === MUSD_ADDRESS.toLowerCase()) row.musd += amount;
      else row.mezo += amount;
    };
    for (const t of tasks ?? []) {
      if (t.status !== FUNDS_RELEASED || t.assignee === NOBODY) continue;
      const fee = (t.amount * BigInt(FEE_BPS[t.fundingType === 1 ? "grant" : "self"])) / BigInt(10000);
      add(t.assignee, t.amount - fee, t.token);
    }
    for (const payout of community.data ?? []) {
      const task = tasks?.find((t) => t.id === payout.taskId);
      if (!task) continue;
      for (const winner of payout.winners) add(winner, BigInt(payout.amount), task.token);
    }
    return map;
  }, [tasks, community.data]);

  const addresses = Object.keys(totals);
  const { data: users } = useUsersBatchFull(addresses);
  const { data: profiles } = useProfilesBatch(addresses);

  const people = addresses
    .map((address) => ({ address, ...totals[address] }))
    .sort((a, b) => b.done - a.done || (b.musd > a.musd ? 1 : b.musd < a.musd ? -1 : 0));
  const most = people[0]?.done ?? 1;
  const money = (p: { musd: bigint; mezo: bigint }) =>
    [p.musd > 0 || p.mezo === BigInt(0) ? `${formatMUSD(Number(formatUnits(p.musd, MUSD_DECIMALS)))} MUSD` : "", p.mezo > 0 ? `${formatMUSD(Number(formatUnits(p.mezo, MUSD_DECIMALS)))} MEZO` : ""].filter(Boolean).join(" + ");

  const entries = people.map((p) => ({
    address: p.address,
    name: profiles?.[p.address]?.displayName || users?.[p.address]?.username || "",
    avatarUrl: profiles?.[p.address]?.avatarUrl ?? undefined,
    count: `${p.done} task${p.done !== 1 ? "s" : ""} finished`,
    share: (100 * p.done) / most,
    value: money(p),
    note: "earned",
  }));

  return (
    <>
      <div className="block-primary dash-hero">
        <h1>Top freelancers</h1>
        <p style={{ fontSize: 14, color: "var(--text-dim)", margin: "8px 0 0", maxWidth: 560 }}>
          The people who have finished the most tasks and been paid for them, since Taskify started.
        </p>
      </div>
      {community.isError && (
        <p role="alert" style={{ fontSize: 13, color: "var(--danger)", textAlign: "center" }}>
          Community task wins couldn&apos;t be loaded, so this ranking is incomplete. Try again shortly.
        </p>
      )}
      <Ranking entries={entries} loading={!tasks || community.isLoading} empty="No finished tasks yet" />
      <div style={{ textAlign: "center", marginTop: 24, fontSize: 13, color: "var(--text-dim)" }}>
        <Link href="/tasks" style={{ color: "var(--primary)" }}>Find work</Link>
      </div>
    </>
  );
}

function Clients() {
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

  function waveShare(tasksPosted: number) {
    return wave.totalTasks > 0 ? (poolAmountHuman * tasksPosted) / wave.totalTasks : 0;
  }

  const entries = sorted.map((creator) => ({
    address: creator.address,
    name: creator.username,
    avatarUrl: creator.avatarUrl,
    count: `${creator.selfFundedTasksPosted} task${creator.selfFundedTasksPosted !== 1 ? "s" : ""} posted`,
    verified: creator.githubVerified,
    share: wave.totalTasks > 0 ? (100 * creator.selfFundedTasksPosted) / wave.totalTasks : 0,
    value: `${formatMUSD(waveShare(creator.selfFundedTasksPosted))} MUSD`,
    note: "estimated bonus",
  }));

  return (
    <>
        <div className="block-primary dash-hero">
          <h1>Top clients</h1>
          <p style={{ fontSize: 14, color: "var(--text-dim)", margin: "8px 0 0", maxWidth: 560 }}>
            The people who posted the most tasks this month (round {wave.waveId}), paying with their own money. They share a monthly bonus.
          </p>
          <dl className="dash-stats">
            <div><dt>Bonus pot</dt><dd>{formatMUSD(poolAmountHuman)} MUSD</dd></div>
            <div><dt>Tasks this round</dt><dd>{wave.totalTasks}</dd></div>
            <div><dt>Clients ranked</dt><dd>{sorted.length}</dd></div>
          </dl>
        </div>

        <Ranking entries={entries} loading={!onchainTasks} empty="No tasks posted this round yet" />

        <div style={{ textAlign: "center", marginTop: 24, fontSize: 13, color: "var(--text-dim)" }}>
          Rankings start again every round (about 30 days) · <Link href="/create" style={{ color: "var(--primary)" }}>Post a task</Link>
        </div>
    </>
  );
}

interface Entry {
  address: string;
  name: string;
  avatarUrl?: string;
  count: string;
  verified?: boolean;
  share: number;
  value: string;
  note: string;
}

function Ranking({ entries, loading, empty }: { entries: Entry[]; loading: boolean; empty: string }) {
  if (entries.length === 0) {
    return (
      <div className="panel">
        <EmptyState size="lg" icon={IconTrophy} title={loading ? "Loading the ranking…" : empty} />
      </div>
    );
  }
  return (
    <>
      {/* Second, first, third, as on a real podium */}
      <div className="stage">
        {[1, 0, 2].map((rank) => {
          const person = entries[rank];
          if (!person) return <div key={rank} />;
          return (
            <Link key={person.address} href={`/profile/${person.address}`}>
              <span><Avatar src={person.avatarUrl} alt={person.name || formatAddress(person.address)} size={rank === 0 ? 84 : 66} fontSize={rank === 0 ? 30 : 24} gradient={PODIUM[rank].avatar} /></span>
              <b>{person.name || <Address value={person.address} />}</b>
              <div className="block" style={{ "--h": PODIUM[rank].height, "--fill": PODIUM[rank].fill, "--d": PODIUM[rank].delay } as React.CSSProperties}>
                <i>{rank + 1}</i>
                <small>{person.count}</small>
              </div>
            </Link>
          );
        })}
      </div>

      <section className="ranking">
        <h2 className="panel-title">Full ranking</h2>
        <div className="stack" style={{ gap: 10 }}>
          {entries.map((person, i) => (
            <Link key={person.address} href={`/profile/${person.address}`} className="row" style={{ "--share": `${person.share}%` } as React.CSSProperties}>
              <span className="row-main" style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <span className="rank">{i + 1}</span>
                <Avatar src={person.avatarUrl} alt={person.name || formatAddress(person.address)} size={36} fontSize={14} gradient={PODIUM[i % 3].avatar} />
                <span style={{ minWidth: 0 }}>
                  <span className="row-title" style={{ display: "block", overflowWrap: "anywhere" }}>{person.name || formatAddress(person.address)}</span>
                  <span className="row-sub" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                    {person.count}
                    {person.verified && <> · <IconCheck size={12} /> GitHub</>}
                  </span>
                </span>
              </span>
              <span style={{ textAlign: "right" }}>
                <span style={{ display: "block", fontSize: 17, fontWeight: 700, color: "var(--text)" }}>{person.value}</span>
                <span className="row-sub">{person.note}</span>
              </span>
            </Link>
          ))}
        </div>
      </section>
    </>
  );
}
