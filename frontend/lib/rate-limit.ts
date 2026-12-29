import "server-only";
import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-admin";

// Per-IP fixed-window rate limiting backed by Postgres (supabase migration
// 0028, rate_limit_hit). Serverless instances don't share memory, so an
// in-process counter wouldn't hold. IPs are HMAC'd before they're stored.
//
// Fails open: if Supabase isn't configured or the migration hasn't been
// applied yet, requests go through (and the error is logged), so turning this
// on can never take the app down.

const KEY: Buffer | null = process.env.RATE_LIMIT_SECRET
  ? Buffer.from(process.env.RATE_LIMIT_SECRET)
  : process.env.PRIVY_APP_SECRET
    ? crypto.createHmac("sha256", process.env.PRIVY_APP_SECRET).update("taskify-rate-limit").digest()
    : null;

export function clientIp(req: NextRequest): string {
  // On Vercel, x-real-ip / the first x-forwarded-for entry is set by the edge
  // from the TCP connection, not taken from the client.
  return req.headers.get("x-real-ip") ?? (req.headers.get("x-forwarded-for") ?? "").split(",")[0]?.trim() ?? "";
}

let warned = false;

/**
 * Counts this request against `name` for the caller's IP. Returns a 429
 * response once more than `max` requests arrive within `windowSeconds`,
 * otherwise null.
 *
 *   const limited = await rateLimit(req, "submissions-patch", 20, 60);
 *   if (limited) return limited;
 */
export async function rateLimit(req: NextRequest, name: string, max: number, windowSeconds: number): Promise<NextResponse | null> {
  if (!supabaseAdmin || !KEY) return null;
  const ipHash = crypto.createHmac("sha256", KEY).update(clientIp(req)).digest("hex").slice(0, 32);
  const { data, error } = await supabaseAdmin.rpc("rate_limit_hit", {
    p_key: `${name}:${ipHash}`,
    p_window_seconds: windowSeconds,
    p_max: max,
  });
  if (error) {
    if (!warned) {
      warned = true;
      console.error("[rate-limit] check failed, allowing request (is migration 0028 applied?):", error.message);
    }
    return null;
  }
  if (data === false) {
    return NextResponse.json(
      { error: "Too many requests. Please wait a minute and try again." },
      { status: 429, headers: { "Retry-After": String(windowSeconds) } },
    );
  }
  return null;
}
