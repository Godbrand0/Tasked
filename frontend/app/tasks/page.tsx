"use client";

import Select from "@/components/ui/Select";
import { useMemo, useState } from "react";
import Link from "next/link";
import TaskCard from "@/components/ui/TaskCard";
import PageShell, { Container } from "@/components/ui/PageShell";
import { SkeletonCard } from "@/components/ui/Skeleton";
import EmptyState from "@/components/ui/EmptyState";
import Button from "@/components/ui/Button";
import { IconSearch } from "@/components/icons";
import { TIERS } from "@/lib/constants";
import { useWallet } from "@/lib/wallet-context";
import { useAllTasks, useUsersBatch, useProfilesBatch, useTasksWithCounts, mapOnChainTask } from "@/lib/use-taskify";
import { useHiddenTaskIds, visibleTasks } from "@/lib/use-moderation";

const STATUS_FILTERS = ["All", "Open", "In Progress", "Submitted", "Completed"];
const STATUS_MAP: Record<string, string[]> = {
  "All":         [],
  "Open":        ["OPEN", "GRANT_PENDING"],
  "In Progress": ["ASSIGNED", "IN_PROGRESS"],
  "Submitted":   ["SUBMITTED"],
  "Completed":   ["FUNDS_RELEASED"],
};
// Visitors come here to find work they can pick up, so start on Open tasks.
const DEFAULT_STATUS_FILTER = "Open";

export default function TasksPage() {
  const { connected, isRegistered, address: viewerAddress } = useWallet();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState(DEFAULT_STATUS_FILTER);
  const [tierFilter, setTierFilter] = useState<number | null>(null);
  const [fundingFilter, setFundingFilter] = useState<"all" | "self" | "grant">("all");
  const [kindFilter, setKindFilter] = useState<"all" | "development" | "community">("all");
  const [sort, setSort] = useState<"new" | "soon" | "reward">("new");

  const { data: allOnchainTasks, isLoading: tasksLoading } = useAllTasks();
  // Tasks held for review or removed by an admin stay off the board.
  const hiddenTaskIds = useHiddenTaskIds();
  const onchainTasks = useMemo(
    () => visibleTasks(allOnchainTasks ?? [], hiddenTaskIds, viewerAddress),
    [allOnchainTasks, hiddenTaskIds, viewerAddress]
  );
  const { data: usersByAddress } = useUsersBatch((onchainTasks ?? []).map(t => t.creator));
  // Off-chain overrides (custom display name, uploaded/Google avatar) —
  // useUsersBatch only ever returns the permanent on-chain username.
  const { data: profilesByAddress } = useProfilesBatch((onchainTasks ?? []).map(t => t.creator));
  const baseTasks = useMemo(
    () => (onchainTasks ?? []).map(t => {
      const addr = t.creator.toLowerCase();
      const onchainUsername = usersByAddress?.[addr] ?? "";
      const profile = profilesByAddress?.[addr];
      return mapOnChainTask(t, profile?.displayName || onchainUsername);
    }),
    [onchainTasks, usersByAddress, profilesByAddress]
  );

  const tasks = useTasksWithCounts(baseTasks);

  const filtered = tasks.filter(t => {
    if (search && !t.title.toLowerCase().includes(search.toLowerCase()) && !t.tags?.some(tag => tag.toLowerCase().includes(search.toLowerCase()))) return false;
    if (statusFilter !== "All" && !STATUS_MAP[statusFilter].includes(t.status)) return false;
    if (kindFilter !== "all" && t.kind !== kindFilter) return false;
    if (tierFilter !== null && t.kind === "development" && (t.experienceMin > tierFilter || t.experienceMax < tierFilter)) return false;
    if (fundingFilter !== "all" && t.fundingType !== fundingFilter) return false;
    return true;
  }).sort((a, b) =>
    sort === "reward" ? Number(b.amount) - Number(a.amount)
    : sort === "soon" ? a.deadline - b.deadline
    : b.createdAt - a.createdAt
  );

  const activeFilterCount = [statusFilter !== DEFAULT_STATUS_FILTER, kindFilter !== "all", tierFilter !== null, fundingFilter !== "all"].filter(Boolean).length;
  // Role is only an identity label: any registered wallet can post, apply
  // and join. The only per-task exclusion is your own task.
  const canParticipate = connected && isRegistered;
  const openCount = tasks.filter(t => t.status === "OPEN").length;

  return (
    <PageShell>
      <main className="board">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: 16 }}>
          <div>
            <h1>Find work</h1>
            <p style={{ fontSize: 15, color: "var(--text-dim)", margin: "8px 0 0" }}>
              {tasksLoading ? "Loading bounties…" : `${openCount} open ${openCount === 1 ? "bounty" : "bounties"}`}
            </p>
          </div>
          {canParticipate && <Button href="/create">Post a task</Button>}
        </div>

        <input className="board-search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search bounties or tags" aria-label="Search bounties or tags" />

        <div className="board-controls">
          <div>
            {([["all", "All"], ["development", "Development"], ["community", "Community"]] as const).map(([value, label]) => (
              <button key={value} type="button" className="chip" aria-pressed={kindFilter === value} onClick={() => setKindFilter(value)}>{label}</button>
            ))}
          </div>
          <div>
            <Select variant="pill" label="Status" value={statusFilter} onChange={setStatusFilter} options={STATUS_FILTERS.map(v => ({ value: v, label: v === "All" ? "Any status" : v }))} />
            <Select variant="pill" label="Experience level" value={tierFilter === null ? "all" : String(tierFilter)} onChange={v => setTierFilter(v === "all" ? null : Number(v))} options={[{ value: "all", label: "Any level" }, ...TIERS.map(tier => ({ value: String(tier.id), label: tier.label }))]} />
            <Select variant="pill" label="Funding" value={fundingFilter} onChange={v => setFundingFilter(v as typeof fundingFilter)} options={[{ value: "all", label: "Any funding" }, { value: "self", label: "Self-funded" }, { value: "grant", label: "Grant-funded" }]} />
            <Select variant="pill" label="Sort by" value={sort} onChange={v => setSort(v as typeof sort)} options={[{ value: "new", label: "Newest" }, { value: "soon", label: "Ending soon" }, { value: "reward", label: "Biggest reward" }]} />
          </div>
        </div>

        <div className="board-list">
          {tasksLoading ? (
            Array.from({ length: 4 }).map((_, i) => <SkeletonCard key={i} />)
          ) : filtered.length === 0 ? (
            statusFilter === DEFAULT_STATUS_FILTER && !search && activeFilterCount === 0 ? (
              <EmptyState
                size="lg"
                icon={IconSearch}
                title="No open tasks right now"
                description="New tasks show up here as soon as they're posted."
                action={<Button variant="outline" onClick={() => setStatusFilter("All")}>Browse all tasks</Button>}
              />
            ) : (
              <EmptyState size="lg" icon={IconSearch} title="No tasks match your filters" description="Try adjusting your search or filters" />
            )
          ) : (
            filtered.map(task => {
              const showAction = task.status === "OPEN" && canParticipate && task.creator.toLowerCase() !== viewerAddress?.toLowerCase();
              return (
                <div key={task.id} style={{ position: "relative" }}>
                  <TaskCard task={task} creatorAvatarUrl={profilesByAddress?.[task.creator.toLowerCase()]?.avatarUrl ?? undefined} reserveActionSpace={showAction} />
                  {/* Apply (development) or join (community), for anyone but the task's own creator */}
                  {showAction && (
                    <Link href={`/tasks/${task.id}`} className="btn-motion"
                      style={{ position: "absolute", bottom: 20, right: 24, background: "var(--primary)", color: "var(--on-primary)", fontSize: 13, fontWeight: 700, padding: "8px 18px", borderRadius: "var(--radius-sm)", textDecoration: "none" }}>
                      {task.kind === "community" ? "Join →" : "Apply →"}
                    </Link>
                  )}
                </div>
              );
            })
          )}
        </div>
      </main>
    </PageShell>
  );
}
