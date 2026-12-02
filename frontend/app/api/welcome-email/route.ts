import { NextRequest, NextResponse } from "next/server";
import { createPublicClient, fallback, getAddress, http, isAddress } from "viem";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { requireCaller } from "@/lib/verify-caller";
import { sendEmail } from "@/lib/email";
import { MEZO_RPC_URLS } from "@/lib/rpc";
import { TASKIFY_ABI, TASKIFY_ADDRESS, roleToString } from "@/lib/taskify";
import { welcomeEmail } from "@/lib/welcome-email";

// Sends the one-time welcome email after /register's on-chain registerUser
// confirms. Called by the signed-in owner of the wallet; everything else is
// checked here rather than trusted:
//   - the wallet must be registered on-chain (so it really finished signing up)
//   - the recipient is the profile's verified sign-up email (google_email, which
//     /api/profile only stores from a Google/Privy-verified link proof)
//   - profiles.welcome_email_sent_at (migration 0026) is claimed atomically, so
//     retries and double clicks send it once.

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

export async function POST(req: NextRequest) {
  if (!supabaseAdmin || !TASKIFY_ADDRESS) return NextResponse.json({ sent: false, reason: "unavailable" });

  const body = await req.json().catch(() => null);
  const raw = typeof body?.address === "string" ? body.address : "";
  if (!isAddress(raw)) return NextResponse.json({ error: "A valid address is required" }, { status: 400 });
  const address = getAddress(raw).toLowerCase();

  const denied = await requireCaller(req, address);
  if (denied) return denied;

  // On-chain registration is the proof they finished. Read with a couple of
  // retries: the request arrives right after the transaction confirms, and a
  // fallback RPC node can be a block behind.
  const client = createPublicClient({ transport: fallback(MEZO_RPC_URLS.map((url) => http(url))) });
  let username = "";
  let role: ReturnType<typeof roleToString> = "none";
  for (let attempt = 0; attempt < 3 && role === "none"; attempt++) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, 1500));
    try {
      const row = (await client.readContract({ address: TASKIFY_ADDRESS, abi: TASKIFY_ABI, functionName: "users", args: [address as `0x${string}`] })) as readonly unknown[];
      username = String(row[0] ?? "");
      role = roleToString(Number(row[1] ?? 0));
    } catch {
      // try again
    }
  }
  if (role === "none") return NextResponse.json({ sent: false, reason: "not_registered" }, { status: 409 });

  // The profile is saved just before this call; give it a moment if it's not there yet.
  let profile: { google_email: string | null; google_name: string | null; display_name: string | null; welcome_email_sent_at: string | null } | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, 1500));
    const { data, error } = await supabaseAdmin
      .from("profiles")
      .select("google_email, google_name, display_name, welcome_email_sent_at")
      .eq("address", address)
      .maybeSingle();
    if (error) {
      console.error("[welcome-email] profile lookup failed:", error.message);
      return NextResponse.json({ sent: false, reason: "unavailable" });
    }
    profile = data;
    if (profile?.google_email) break;
  }
  if (!profile?.google_email) return NextResponse.json({ sent: false, reason: "no_email" });
  if (profile.welcome_email_sent_at) return NextResponse.json({ sent: false, reason: "already_sent" });

  // Claim it. Only the request that flips null -> now gets a row back.
  const { data: claimed, error: claimError } = await supabaseAdmin
    .from("profiles")
    .update({ welcome_email_sent_at: new Date().toISOString() })
    .eq("address", address)
    .is("welcome_email_sent_at", null)
    .select("address");
  if (claimError) {
    console.error("[welcome-email] claim failed:", claimError.message);
    return NextResponse.json({ sent: false, reason: "unavailable" });
  }
  if (!claimed || claimed.length === 0) return NextResponse.json({ sent: false, reason: "already_sent" });

  const name = profile.display_name || profile.google_name || username || short(address);
  const { subject, html } = welcomeEmail({ name, role, address });
  // sendEmail is best-effort and never throws (failures are logged there), and
  // without SMTP settings it does nothing, so this marks the welcome as done either way.
  await sendEmail(profile.google_email, subject, html);
  return NextResponse.json({ sent: true });
}
