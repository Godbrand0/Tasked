"use client";

import { useEffect, useState } from "react";

/**
 * Community tasks `address` won, as task id → number of winners on that task.
 * task.assignee is never set for community tasks (winners are paid directly
 * by selectWinners(), not assigned), so wins have to come from
 * community_submissions rather than on-chain task data. The winner count is
 * what payoutAmount() needs to work out the winner's share of the bounty.
 */
export function useCommunityWins(address: string | undefined): Map<number, number> {
  const [wins, setWins] = useState<Map<number, number>>(new Map());
  useEffect(() => {
    if (!address) return;
    let cancelled = false;
    fetch(`/api/submissions?address=${address}`)
      .then(res => res.json())
      .then((data: { submissions?: { task_id: number; winner_count?: number }[] }) => {
        if (!cancelled) setWins(new Map((data.submissions ?? []).map(s => [s.task_id, s.winner_count ?? 1])));
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [address]);
  return wins;
}
