import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { sendVerificationEmail } from "@/lib/verify-email-send";
import { callerOwns, requireCaller } from "@/lib/verify-caller";
import { PROVIDER_FIELDS, verifyLinkProof } from "@/lib/link-proof";

// Off-chain profile extension (bio, linked-account handles, notification
// prefs) — see supabase/schema.sql: profiles. Registration itself
// (username, role, experience tier, verification flags) is on-chain via
// Taskify.sol's registerUser/setXVerified; this table only ever holds the
// content the contract deliberately doesn't store.

const ALLOWED_FIELDS = ["display_name", "bio", "github_handle", "github_display_name", "github_avatar_url", "x_handle", "x_display_name", "x_avatar_url", "google_email", "google_name", "google_avatar_url", "custom_avatar_url", "email", "notification_prefs"] as const;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Only the owner may read these. Everything else on a profile is public.
const PRIVATE_FIELDS = ["email", "email_verified", "email_verification_sent_at", "google_email", "google_email_normalized", "notification_prefs"] as const;

export async function GET(req: NextRequest) {
  if (!supabaseAdmin) {
    return NextResponse.json({ error: "Supabase not configured" }, { status: 503 });
  }

  const address = req.nextUrl.searchParams.get("address")?.toLowerCase();
  if (!address) {
    return NextResponse.json({ error: "address query param is required" }, { status: 400 });
  }

  const { data, error } = await supabaseAdmin.from("profiles").select("*").eq("address", address).maybeSingle();
  if (data && !(await callerOwns(req, address))) {
    for (const field of PRIVATE_FIELDS) delete (data as Record<string, unknown>)[field];
  }
  if (error) {
    // profiles_google_email_normalized_key: that Google account is already
    // linked to a different wallet (see migrations/0018).
    if (error.code === "23505" && error.message.includes("google_email_normalized")) {
      return NextResponse.json({ error: "That Google account is already linked to another wallet." }, { status: 409 });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ profile: data });
}

export async function POST(req: NextRequest) {
  if (!supabaseAdmin) {
    return NextResponse.json({ error: "Supabase not configured" }, { status: 503 });
  }

  const body = await req.json().catch(() => null);
  const address = typeof body?.address === "string" ? body.address.toLowerCase() : null;
  if (!address) {
    return NextResponse.json({ error: "address is required" }, { status: 400 });
  }
  const denied = await requireCaller(req, address);
  if (denied) return denied;

  const update: Record<string, unknown> = { address, updated_at: new Date().toISOString() };
  for (const field of ALLOWED_FIELDS) {
    if (field in (body ?? {})) update[field] = body[field];
  }

  // Linked-account fields (GitHub, X, Google) can be cleared freely, but only
  // set from a signed proof minted by our own OAuth callback / Privy check.
  // Values in the request body are ignored. See lib/link-proof.ts.
  const LINKED = new Set(Object.values(PROVIDER_FIELDS).flat());
  for (const field of LINKED) {
    if (field in update && update[field] !== null) delete update[field];
  }
  const proofs = body && "link_proof" in body ? [body.link_proof] : [];
  for (const token of proofs) {
    const proof = verifyLinkProof(token, address);
    if (!proof) {
      return NextResponse.json({ error: "That account link has expired. Please connect it again." }, { status: 400 });
    }
    Object.assign(update, proof.fields);
  }

  if (typeof update.bio === "string" && update.bio.length > 500) {
    return NextResponse.json({ error: "Bio is too long (max 500 chars)" }, { status: 400 });
  }
  if (typeof update.display_name === "string" && update.display_name.length > 32) {
    return NextResponse.json({ error: "Display name is too long (max 32 chars)" }, { status: 400 });
  }
  if (update.display_name === "") update.display_name = null;
  if (typeof update.custom_avatar_url === "string" && update.custom_avatar_url.length > 2_000_000) {
    return NextResponse.json({ error: "Image is too large (max ~1.5MB)" }, { status: 400 });
  }
  if (typeof update.email === "string" && update.email && !EMAIL_RE.test(update.email)) {
    return NextResponse.json({ error: "Invalid email address" }, { status: 400 });
  }
  if (update.email === "") update.email = null;
  if (typeof update.email === "string") update.email = update.email.trim().toLowerCase();

  // A changed email is unverified until its owner clicks the emailed link. The
  // flag is server-controlled: email_verified is not in ALLOWED_FIELDS, so a
  // client can never set it. An unchanged email keeps its verified status.
  let emailChanged = false;
  if ("email" in update) {
    const { data: existing } = await supabaseAdmin.from("profiles").select("email").eq("address", address).maybeSingle();
    const previous = (existing?.email ?? null) as string | null;
    emailChanged = (update.email ?? null) !== previous;
    if (emailChanged) update.email_verified = false;
  }
  // The Google/email identity in a link proof was verified by Google or
  // Privy, so the same address as the notification email (what /register
  // saves) needs no confirmation link. Non-proof google_email values were
  // dropped above, so a google_email here came from a proof.
  const provenEmail = typeof update.google_email === "string" ? update.google_email.trim().toLowerCase() : null;
  if (emailChanged && provenEmail && update.email === provenEmail) {
    update.email_verified = true;
    emailChanged = false;
  }

  const { data, error } = await supabaseAdmin
    .from("profiles")
    .upsert(update, { onConflict: "address" })
    .select("*")
    .single();

  if (error) {
    // profiles_google_email_normalized_key: that Google account is already
    // linked to a different wallet (see migrations/0018).
    if (error.code === "23505" && error.message.includes("google_email_normalized")) {
      return NextResponse.json({ error: "That Google account is already linked to another wallet." }, { status: 409 });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  // Best-effort: saving the profile must not fail because a confirmation email couldn't go out.
  let verification: "sent" | "cooldown" | "unavailable" | null = null;
  if (emailChanged && typeof update.email === "string") {
    verification = await sendVerificationEmail(address, update.email).catch(() => "unavailable" as const);
  }
  return NextResponse.json({ profile: data, verification });
}
