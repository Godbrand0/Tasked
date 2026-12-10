import { rateLimit } from "@/lib/rate-limit";
import { NextRequest, NextResponse } from "next/server";
import { getPublicTasks, type PublicTask } from "@/lib/public-tasks";
import { STATUS_NAME } from "@/lib/taskify";

// Public, read-only task feed, version 1. Documented in PUBLIC_API.md.
//
//   GET /api/public/v1/tasks                          newest listed tasks first
//   GET /api/public/v1/tasks?updated_since=<unix>     every task changed after that time, oldest change first
//   GET /api/public/v1/tasks?ids=1,2,3                exactly those tasks
//
//   status=open,funds_released   only those statuses (any mode)
//   limit=<1-200>                default 50
//   cursor=<nextCursor>          next page of an updated_since query
//
// The plain listing shows listed tasks only. updated_since and ids also return
// unlisted ones (held for review or removed), text left out, so a client can
// take down anything it already posted. No auth; cached for about a minute.

const VALID_STATUSES = new Set<string>(STATUS_NAME.filter((s) => s !== "NONE"));
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;
const MAX_IDS = 100;

const CORS = { "Access-Control-Allow-Origin": "*" };

function bad(message: string) {
  return NextResponse.json({ error: message }, { status: 400, headers: CORS });
}

function nonNegativeInt(value: string): number | null {
  return /^\d{1,12}$/.test(value) ? Number(value) : null;
}

export async function GET(req: NextRequest) {
  // Responses are CDN-cached for 60s, so this mostly guards cache-busting
  // query strings. 60/min per IP leaves a 1-2 minute poller lots of headroom.
  const limited = await rateLimit(req, "public-tasks", 60, 60);
  if (limited) {
    limited.headers.set("Access-Control-Allow-Origin", "*");
    return limited;
  }
  const q = req.nextUrl.searchParams;

  // status
  let statuses: Set<string> | null = null;
  const statusParam = q.get("status");
  if (statusParam) {
    statuses = new Set(statusParam.split(",").map((s) => s.trim().toUpperCase()).filter(Boolean));
    const unknown = [...statuses].filter((s) => !VALID_STATUSES.has(s));
    if (unknown.length > 0) {
      return bad(`Unknown status "${unknown[0].toLowerCase()}". Use any of: ${[...VALID_STATUSES].join(", ").toLowerCase()}.`);
    }
  }

  // limit
  let limit = DEFAULT_LIMIT;
  const limitParam = q.get("limit");
  if (limitParam !== null) {
    const n = nonNegativeInt(limitParam);
    if (n === null || n < 1 || n > MAX_LIMIT) return bad(`limit must be a whole number from 1 to ${MAX_LIMIT}.`);
    limit = n;
  }

  // mode
  const idsParam = q.get("ids");
  const sinceParam = q.get("updated_since");
  const cursorParam = q.get("cursor");
  if (idsParam !== null && (sinceParam !== null || cursorParam !== null)) {
    return bad("Use either ids or updated_since/cursor, not both.");
  }

  let ids: number[] | null = null;
  if (idsParam !== null) {
    const parts = idsParam.split(",").map((s) => s.trim()).filter(Boolean);
    const parsed = parts.map(nonNegativeInt);
    if (parts.length === 0 || parsed.some((n) => n === null || n < 1)) return bad("ids must be a comma-separated list of task ids, e.g. ids=1,2,3.");
    ids = [...new Set(parsed as number[])];
    if (ids.length > MAX_IDS) return bad(`At most ${MAX_IDS} ids per request.`);
  }

  // A cursor is "<updatedAt>_<id>": continue after that task in (updatedAt, id) order.
  let after: { updatedAt: number; id: number } | null = null;
  if (cursorParam !== null) {
    const m = /^(\d{1,12})_(\d{1,12})$/.exec(cursorParam);
    if (!m) return bad("cursor is malformed. Pass nextCursor from the previous response unchanged.");
    after = { updatedAt: Number(m[1]), id: Number(m[2]) };
  } else if (sinceParam !== null) {
    const n = nonNegativeInt(sinceParam);
    if (n === null) return bad("updated_since must be unix seconds, e.g. updated_since=1764633600.");
    // Strictly after `n`: every task with updatedAt > n.
    after = { updatedAt: n, id: Number.MAX_SAFE_INTEGER };
  }

  let all: PublicTask[];
  try {
    all = await getPublicTasks();
  } catch (err) {
    console.error("[public/v1/tasks] failed:", err);
    return NextResponse.json({ error: "Couldn't load tasks right now. Try again shortly." }, { status: 503, headers: CORS });
  }

  const byStatus = (t: PublicTask) => !statuses || statuses.has(t.status);
  let tasks: PublicTask[];
  let nextCursor: string | null = null;

  if (ids) {
    const wanted = new Set(ids);
    tasks = all.filter((t) => wanted.has(t.id) && byStatus(t)).sort((a, b) => a.id - b.id);
  } else if (after) {
    const a = after;
    const matching = all
      .filter((t) => (t.updatedAt > a.updatedAt || (t.updatedAt === a.updatedAt && t.id > a.id)) && byStatus(t))
      .sort((x, y) => x.updatedAt - y.updatedAt || x.id - y.id);
    tasks = matching.slice(0, limit);
    if (matching.length > limit) {
      const last = tasks[tasks.length - 1];
      nextCursor = `${last.updatedAt}_${last.id}`;
    }
  } else {
    tasks = all.filter((t) => t.listed && byStatus(t)).slice(0, limit); // already newest first
  }

  return NextResponse.json(
    { version: 1, generatedAt: Math.floor(Date.now() / 1000), tasks, nextCursor },
    { headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=60", ...CORS } },
  );
}
