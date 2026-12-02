import "server-only";
import { createPublicClient, fallback, http } from "viem";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { sendEmail } from "@/lib/email";
import { MEZO_RPC_URLS } from "@/lib/rpc";
import { TASKIFY_ABI, TASKIFY_ADDRESS, roleToString } from "@/lib/taskify";
import { welcomeEmail } from "@/lib/welcome-email";

// Sends the one-time welcome email for `address`. Shared by /api/welcome-email
// (right after registration) and the admin sign-up repair
// (/api/admin/signups). Callers check who's asking; this checks everything else:
//   - the wallet must be registered on-chain (so it really finished signing up)
//   - the recipient is the profile's verified sign-up email (google_email, which
//     is only ever stored from a Google/Privy-verified source)
//   - profiles.welcome_email_sent_at (migration 0026) is claimed atomically, so
//     retries and double clicks send it once.

export type WelcomeResult = "sent" | "not_registered" | "no_email" | "already_sent" | "unavailable";

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function sendWelcomeEmail(address: string): Promise<WelcomeResult> {
  if (!supabaseAdmin || !TASKIFY_ADDRESS) return "unavailable";
  const addr = address.toLowerCase();

  // Retries: the call usually arrives right after the registration confirms,
  // and a fallback RPC node can be a block behind.
  const client = createPublicClient({ transport: fallback(MEZO_RPC_URLS.map((url) => http(url))) });
  let username = "";
  let role: ReturnType<typeof roleToString> = "none";
  for (let attempt = 0; attempt < 3 && role === "none"; attempt++) {
    if (attempt > 0) await pause(1500);
    try {
      const row = (await client.readContract({ address: TASKIFY_ADDRESS, abi: TASKIFY_ABI, functionName: "users", args: [addr as `0x${string}`] })) as readonly unknown[];
      username = String(row[0] ?? "");
      role = roleToString(Number(row[1] ?? 0));
    } catch {
      // try again
    }
  }
  if (role === "none") return "not_registered";

  // The profile is saved just before the call from /register; give it a moment.
  let profile: { google_email: string | null; google_name: string | null; display_name: string | null; welcome_email_sent_at: string | null } | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) await pause(1500);
    const { data, error } = await supabaseAdmin
      .from("profiles")
      .select("google_email, google_name, display_name, welcome_email_sent_at")
      .eq("address", addr)
      .maybeSingle();
    if (error) {
      console.error("[welcome-email] profile lookup failed:", error.message);
      return "unavailable";
    }
    profile = data;
    if (profile?.google_email) break;
  }
  if (!profile?.google_email) return "no_email";
  if (profile.welcome_email_sent_at) return "already_sent";

  // Claim it. Only the request that flips null -> now gets a row back.
  const { data: claimed, error: claimError } = await supabaseAdmin
    .from("profiles")
    .update({ welcome_email_sent_at: new Date().toISOString() })
    .eq("address", addr)
    .is("welcome_email_sent_at", null)
    .select("address");
  if (claimError) {
    console.error("[welcome-email] claim failed:", claimError.message);
    return "unavailable";
  }
  if (!claimed || claimed.length === 0) return "already_sent";

  const name = profile.display_name || profile.google_name || username || short(addr);
  const { subject, html } = welcomeEmail({ name, role, address: addr });
  // sendEmail is best-effort and never throws (failures are logged there), and
  // without SMTP settings it does nothing, so the welcome counts as done either way.
  await sendEmail(profile.google_email, subject, html);
  return "sent";
}
