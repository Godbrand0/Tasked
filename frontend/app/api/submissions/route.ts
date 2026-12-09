import { rateLimit } from "@/lib/rate-limit";
import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { formatUnits } from "viem";
import { getCommunityJoin, getTaskCreator, getWinnersPayout } from "@/lib/task-onchain";
import { MEZO_ADDRESS, MUSD_ADDRESS } from "@/lib/taskify";
import { formatMUSD } from "@/lib/constants";
import { notify } from "@/lib/notifications";

// Community-task join + proof-of-participation link. Mirrors
// joinCommunityTask() on-chain; see supabase/schema.sql: community_submissions.
//
// community_submissions.participant_address has a foreign key into
// users_onchain(address) — the table an indexer would populate from
// Taskify.sol's UserRegistered events. No contract is deployed yet, so
// there's nothing for an indexer to sync. ensureUserOnchainRow() writes a
// minimal placeholder row instead, purely to satisfy that FK, clearly
// marked as such. When the real indexer exists it should overwrite these
// with actual on-chain data (role, experience, verification, etc.) keyed
// on the same address, not treat them as pre-existing real accounts.
async function ensureUserOnchainRow(address: string) {
  if (!supabaseAdmin) return null;
  const now = new Date().toISOString();
  return supabaseAdmin.from("users_onchain").upsert(
    {
      address,
      username: address,
      role: "contributor",
      registered_at: now,
      last_experience_update: now,
      last_synced_block: 0,
    },
    { onConflict: "address", ignoreDuplicates: true }
  );
}

export async function GET(req: NextRequest) {
  const limited = await rateLimit(req, "submissions-get", 120, 60);
  if (limited) return limited;
  if (!supabaseAdmin) {
    return NextResponse.json({ error: "Supabase not configured" }, { status: 503 });
  }

  const taskId = req.nextUrl.searchParams.get("taskId");
  const address = req.nextUrl.searchParams.get("address");
  if (!taskId && !address) {
    return NextResponse.json({ error: "taskId or address query param is required" }, { status: 400 });
  }

  // task.assignee is never set for community tasks (winners are paid
  // directly, not assigned) — so a person's won community tasks can only
  // be found here, keyed by participant address, not by walking on-chain
  // task data. Used by the profile/contributor pages to fill in completed
  // community tasks that on-chain assignee-based filtering would miss.
  let query = supabaseAdmin
    .from("community_submissions")
    .select("task_id, participant_address, proof_url, joined_at, is_winner, payout_tx_hash")
    .order("joined_at", { ascending: true });
  query = taskId ? query.eq("task_id", taskId) : query.eq("participant_address", address!.toLowerCase()).eq("is_winner", true);

  const { data, error } = await query;

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  // For a person's wins, also return how many winners each task had:
  // selectWinners() splits the bounty evenly, so a winner's payout is the
  // net bounty divided by this count, not the whole bounty.
  if (!taskId && data && data.length > 0) {
    const { data: allWinners } = await supabaseAdmin
      .from("community_submissions")
      .select("task_id")
      .in("task_id", [...new Set(data.map(s => s.task_id))])
      .eq("is_winner", true);
    const counts = new Map<number, number>();
    for (const w of allWinners ?? []) counts.set(w.task_id, (counts.get(w.task_id) ?? 0) + 1);
    return NextResponse.json({ submissions: data.map(s => ({ ...s, winner_count: counts.get(s.task_id) ?? 1 })) });
  }
  return NextResponse.json({ submissions: data });
}

// Records a community-task join. The join itself happens on-chain
// (joinCommunityTask), so this copies it from the contract instead of
// trusting the request: the participant, proof link and join time all come
// from Taskify.sol. Only the wallet can join on-chain, so no login check is
// needed, and anyone may trigger the copy (useful to backfill a join whose
// save failed). Idempotent: an existing row is returned as-is.
export async function POST(req: NextRequest) {
  const limited = await rateLimit(req, "submissions-post", 30, 60);
  if (limited) return limited;
  if (!supabaseAdmin) {
    return NextResponse.json({ error: "Supabase not configured" }, { status: 503 });
  }

  const body = await req.json().catch(() => null);
  const taskId = body?.taskId;
  const address = typeof body?.address === "string" ? body.address.toLowerCase() : null;
  const taskTitle = typeof body?.taskTitle === "string" ? body.taskTitle : undefined;

  if (!taskId || !address) {
    return NextResponse.json({ error: "taskId and address are required" }, { status: 400 });
  }

  const join = await getCommunityJoin(taskId, address);
  if (!join) {
    return NextResponse.json({ error: "We couldn't find your join on-chain yet. Refresh in a moment." }, { status: 409 });
  }
  const proofUrl = join.proofUrl.slice(0, 500);

  const select = "task_id, participant_address, proof_url, joined_at, is_winner";
  const { data: existing } = await supabaseAdmin
    .from("community_submissions")
    .select(select)
    .eq("task_id", taskId)
    .eq("participant_address", address)
    .maybeSingle();
  if (existing) return NextResponse.json({ submission: existing });

  const { error: userError } = await ensureUserOnchainRow(address) ?? {};
  if (userError) {
    return NextResponse.json({ error: userError.message }, { status: 500 });
  }

  const { data, error } = await supabaseAdmin
    .from("community_submissions")
    .upsert(
      { task_id: taskId, participant_address: address, proof_url: proofUrl, joined_at: new Date(join.joinedAt * 1000).toISOString() },
      { onConflict: "task_id,participant_address", ignoreDuplicates: true },
    )
    .select(select)
    .maybeSingle();
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  if (!data) {
    // Lost a race with a parallel save of the same join; return that row.
    const { data: row } = await supabaseAdmin.from("community_submissions").select(select).eq("task_id", taskId).eq("participant_address", address).maybeSingle();
    return NextResponse.json({ submission: row });
  }

  const creatorAddress = await getTaskCreator(taskId);
  if (creatorAddress && creatorAddress !== address) {
    await notify(creatorAddress, "community_task_joined", taskId, { taskTitle, actorAddress: address });
  }

  return NextResponse.json({ submission: data }, { status: 201 });
}

// Records a community task's winners in the database from the on-chain
// selectWinners() payout, then notifies each winner. Needs no login: the
// winners are read from the chain (the tx receipt when `txHash` is given,
// otherwise a historical search), so a caller can't mark anyone a winner who
// wasn't actually paid. Safe to call repeatedly: only rows that aren't
// already winners are updated, and only those get a notification, so the task
// page can call this to repair a payout whose save failed after the tx went
// through.
export async function PATCH(req: NextRequest) {
  const limited = await rateLimit(req, "submissions-patch", 20, 60);
  if (limited) return limited;
  if (!supabaseAdmin) {
    return NextResponse.json({ error: "Supabase not configured" }, { status: 503 });
  }

  const body = await req.json().catch(() => null);
  const taskId = Number(body?.taskId);
  const txHash = typeof body?.txHash === "string" ? body.txHash : null;
  if (!Number.isInteger(taskId) || taskId < 1) {
    return NextResponse.json({ error: "taskId is required" }, { status: 400 });
  }

  const select = "task_id, participant_address, proof_url, joined_at, is_winner, payout_tx_hash";

  // Already recorded: nothing to look up on-chain.
  const { data: recorded } = await supabaseAdmin
    .from("community_submissions").select(select).eq("task_id", taskId).eq("is_winner", true);
  if (recorded && recorded.length > 0 && !txHash) {
    return NextResponse.json({ submissions: recorded });
  }

  const payout = await getWinnersPayout(taskId, txHash);
  if (!payout) {
    return NextResponse.json({ error: "Couldn't find this task's payout on-chain yet. Try again in a moment." }, { status: 409 });
  }

  // Flip only rows that aren't winners yet; the returned rows are the ones this
  // call changed, which is what makes the notifications below send once.
  const { data: flipped, error } = await supabaseAdmin
    .from("community_submissions")
    .update({ is_winner: true, payout_tx_hash: payout.txHash })
    .eq("task_id", taskId)
    .eq("is_winner", false)
    .in("participant_address", payout.winners)
    .select(select);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  // A winner who joined on-chain but whose join never reached the database.
  const { data: existingRows } = await supabaseAdmin
    .from("community_submissions").select("participant_address").eq("task_id", taskId).in("participant_address", payout.winners);
  const known = new Set((existingRows ?? []).map(r => r.participant_address));
  const inserted: string[] = [];
  for (const winner of payout.winners.filter(w => !known.has(w))) {
    const join = await getCommunityJoin(taskId, winner);
    if (!join) continue;
    await ensureUserOnchainRow(winner);
    const { data: row } = await supabaseAdmin.from("community_submissions").upsert(
      { task_id: taskId, participant_address: winner, proof_url: join.proofUrl.slice(0, 500), joined_at: new Date(join.joinedAt * 1000).toISOString(), is_winner: true, payout_tx_hash: payout.txHash },
      { onConflict: "task_id,participant_address", ignoreDuplicates: true },
    ).select("participant_address").maybeSingle();
    if (row) inserted.push(winner);
  }

  const symbol = payout.token === MUSD_ADDRESS.toLowerCase() ? "MUSD" : payout.token === MEZO_ADDRESS?.toLowerCase() ? "MEZO" : "";
  const amount = `${formatMUSD(Number(formatUnits(payout.perWinnerAmount, 18)))} ${symbol}`.trim();
  const creator = await getTaskCreator(taskId);
  const newlyPaid = [...(flipped ?? []).map(r => r.participant_address as string), ...inserted];
  await Promise.all(newlyPaid.map(winner =>
    notify(winner, "funds_released", taskId, { taskTitle: payout.title, amount, actorAddress: creator ?? undefined }),
  ));

  const { data: winners } = await supabaseAdmin
    .from("community_submissions").select(select).eq("task_id", taskId).eq("is_winner", true);
  return NextResponse.json({ submissions: winners ?? [] });
}
