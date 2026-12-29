import { rateLimit } from "@/lib/rate-limit";
import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-admin";

// Batched display_name + avatar lookup for list pages (Browse Tasks,
// Leaderboard) that show many other users' identities at once — avoids one
// /api/profile request per row. Single-address lookups still use
// /api/profile directly.

export async function GET(req: NextRequest) {
  const limited = await rateLimit(req, "profile-batch", 120, 60);
  if (limited) return limited;
  if (!supabaseAdmin) {
    return NextResponse.json({ error: "Supabase not configured" }, { status: 503 });
  }

  const addressesParam = req.nextUrl.searchParams.get("addresses");
  if (!addressesParam) {
    return NextResponse.json({ error: "addresses query param is required (comma-separated)" }, { status: 400 });
  }
  const addresses = Array.from(new Set(addressesParam.split(",").map(a => a.trim().toLowerCase()).filter(Boolean)));
  if (addresses.length === 0) {
    return NextResponse.json({ profiles: {} });
  }
  if (addresses.length > 200) {
    return NextResponse.json({ error: "At most 200 addresses per request" }, { status: 400 });
  }

  const { data, error } = await supabaseAdmin
    .from("profiles")
    .select("address, display_name, custom_avatar_url, google_avatar_url, github_avatar_url, x_avatar_url, github_handle, x_handle, google_email")
    .in("address", addresses);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const profiles: Record<string, { displayName: string | null; avatarUrl: string | null; githubHandle: string | null; xHandle: string | null; identityVerified: boolean }> = {};
  for (const row of data) {
    profiles[row.address] = {
      displayName: row.display_name || null,
      avatarUrl: row.custom_avatar_url || row.google_avatar_url || row.github_avatar_url || row.x_avatar_url || null,
      // GitHub/X can be linked entirely off-chain post-registration — list
      // pages that show a "verified" indicator have to check this too, not
      // just the on-chain flag.
      githubHandle: row.github_handle || null,
      xHandle: row.x_handle || null,
      // True when the wallet registered through Taskify with a Google- or
      // Privy-verified email. Wallets that called the contract directly have
      // none. Only the yes/no leaves the server, never the email.
      identityVerified: Boolean(row.google_email),
    };
  }
  return NextResponse.json({ profiles });
}
