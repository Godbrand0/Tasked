import { NextRequest, NextResponse } from "next/server";
import { createPublicClient, fallback, http, isAddress } from "viem";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { requireCaller } from "@/lib/verify-caller";
import { isAdmin } from "@/lib/moderation";
import { privyServer } from "@/lib/privy-server";
import { sendEmail } from "@/lib/email";
import { MEZO_RPC_URLS } from "@/lib/rpc";
import { MEZO_IS_TESTNET } from "@/lib/constants";
import { TASKIFY_ABI, TASKIFY_ADDRESS } from "@/lib/taskify";
import { normalizeEmail } from "@/lib/email-normalize";
import { sendWelcomeEmail } from "@/lib/welcome-email-send";
import { finishSignupEmail } from "@/lib/welcome-email";

// Admin "Sign-ups" tab: people who didn't finish signing up, and the two fixes.
//
//   GET  /api/admin/signups?address=0x…
//     no_profile      registered on-chain, but no verified email on the profile
//                     (the profile save failed, usually a wallet not linked to the login)
//     not_registered  got the free gas top-up, never pressed Register
//   POST /api/admin/signups { address, action, target }
//     repair   no_profile: copy the email Privy verified for that wallet's login
//              onto the profile, then send the welcome email
//     remind   not_registered: send the one-time "finish signing up" email
//
// Emails come from Privy (the login that owns the wallet), never from the
// request, and are shown to admins masked.

const EXPLORER_API = process.env.MEZO_EXPLORER_API_URL ?? (MEZO_IS_TESTNET ? "" : "https://api.explorer.mezo.org");
// keccak256("UserRegistered(address,uint8,uint8)")
const USER_REGISTERED = "0xf94c64e7127f14a74c0a4f0b31b165fea20420ada4e010d862454a016715c8b7";

async function guard(req: NextRequest, address: unknown): Promise<NextResponse | null> {
  if (!supabaseAdmin) return NextResponse.json({ error: "Supabase not configured" }, { status: 503 });
  const addr = typeof address === "string" ? address : null;
  const denied = await requireCaller(req, addr);
  if (denied) return denied;
  if (!isAdmin(addr)) return NextResponse.json({ error: "Admins only." }, { status: 403 });
  return null;
}

/** Every registered wallet and when it registered (unix seconds), from the contract's UserRegistered logs. */
async function registrations(): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!EXPLORER_API || !TASKIFY_ADDRESS) throw new Error("Explorer API isn't configured for this network.");
  const url = `${EXPLORER_API}/api?module=logs&action=getLogs&address=${TASKIFY_ADDRESS}&topic0=${USER_REGISTERED}&fromBlock=0&toBlock=latest`;
  const res = await fetch(url, { cache: "no-store" });
  const data = (await res.json().catch(() => null)) as { result?: { topics: string[]; timeStamp: string }[] } | null;
  if (!res.ok || !Array.isArray(data?.result)) throw new Error("Couldn't read registrations from the explorer.");
  for (const log of data.result) out.set(`0x${log.topics[1].slice(-40)}`.toLowerCase(), parseInt(log.timeStamp, 16));
  return out;
}

interface Identity { email: string; name: string; source: "Google" | "email" }

/** The verified Google or email identity of the Privy login that owns `wallet`, if any. */
async function identityFor(wallet: string): Promise<Identity | null> {
  if (!privyServer) return null;
  try {
    const user = await privyServer.users().getByWalletAddress({ address: wallet });
    const google = user.linked_accounts.find((a) => a.type === "google_oauth");
    if (google && google.type === "google_oauth" && google.email) {
      return { email: google.email, name: google.name ?? google.email.split("@")[0], source: "Google" };
    }
    const email = user.linked_accounts.find((a) => a.type === "email");
    if (email && email.type === "email") return { email: email.address, name: email.address.split("@")[0], source: "email" };
  } catch {
    // Not found: no Taskify login uses this wallet.
  }
  return null;
}

function mask(email: string) {
  const [local, domain] = email.split("@");
  return `${local.slice(0, 2)}${"•".repeat(Math.max(1, Math.min(6, local.length - 2)))}@${domain}`;
}

async function isRegistered(wallet: string): Promise<boolean> {
  const client = createPublicClient({ transport: fallback(MEZO_RPC_URLS.map((url) => http(url))) });
  const row = (await client.readContract({ address: TASKIFY_ADDRESS!, abi: TASKIFY_ABI, functionName: "users", args: [wallet as `0x${string}`] })) as readonly unknown[];
  return Number(row[1] ?? 0) !== 0;
}

export async function GET(req: NextRequest) {
  const address = req.nextUrl.searchParams.get("address");
  const denied = await guard(req, address);
  if (denied) return denied;
  const db = supabaseAdmin!;

  let registered: Map<string, number>;
  try {
    registered = await registrations();
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 502 });
  }

  const [profiles, drips, reminders] = await Promise.all([
    db.from("profiles").select("address, google_email").in("address", [...registered.keys()]),
    db.from("gas_drips").select("address, created_at").not("tx_hash", "is", null),
    db.from("signup_reminders").select("address, sent_at"),
  ]);
  if (profiles.error) return NextResponse.json({ error: profiles.error.message }, { status: 500 });
  if (drips.error) return NextResponse.json({ error: drips.error.message }, { status: 500 });
  // Missing table (migration 0027 not run) just means no reminders yet.
  const remindedAt = new Map((reminders.data ?? []).map((r) => [String(r.address), String(r.sent_at)]));

  const withEmail = new Set((profiles.data ?? []).filter((p) => p.google_email).map((p) => String(p.address)));
  const candidates: { address: string; kind: "no_profile" | "not_registered"; since: number }[] = [];
  for (const [addr, at] of registered) if (!withEmail.has(addr)) candidates.push({ address: addr, kind: "no_profile", since: at });
  for (const d of drips.data ?? []) {
    const addr = String(d.address).toLowerCase();
    if (!registered.has(addr)) candidates.push({ address: addr, kind: "not_registered", since: Math.floor(new Date(String(d.created_at)).getTime() / 1000) });
  }

  const identities = await Promise.all(candidates.map((c) => identityFor(c.address)));

  // A no_profile fix fails if that email already sits on another wallet's profile; say which.
  const emails = identities.filter((i): i is Identity => Boolean(i)).map((i) => normalizeEmail(i.email));
  const { data: owners } = emails.length
    ? await db.from("profiles").select("address, google_email_normalized").in("google_email_normalized", emails)
    : { data: [] as { address: string; google_email_normalized: string }[] };
  const ownerOf = new Map((owners ?? []).map((o) => [String(o.google_email_normalized), String(o.address)]));

  const people = candidates
    .map((c, i) => {
      const id = identities[i];
      const takenBy = id ? ownerOf.get(normalizeEmail(id.email)) : undefined;
      return {
        address: c.address,
        kind: c.kind,
        since: c.since,
        email: id ? mask(id.email) : null,
        signedInWith: id?.source ?? null,
        // The same email is already the identity of a different, complete wallet.
        emailOnWallet: takenBy && takenBy !== c.address ? takenBy : null,
        remindedAt: remindedAt.get(c.address) ?? null,
      };
    })
    .sort((a, b) => b.since - a.since);

  return NextResponse.json({ people, privyConfigured: Boolean(privyServer) });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const denied = await guard(req, body?.address);
  if (denied) return denied;
  const db = supabaseAdmin!;
  const admin = String(body.address).toLowerCase();
  const target = typeof body?.target === "string" && isAddress(body.target) ? body.target.toLowerCase() : null;
  if (!target) return NextResponse.json({ error: "target wallet is required" }, { status: 400 });

  const id = await identityFor(target);
  if (!id) return NextResponse.json({ error: "No Taskify login with a verified Google account or email uses this wallet, so there's no address to use." }, { status: 409 });

  let registered: boolean;
  try {
    registered = await isRegistered(target);
  } catch {
    return NextResponse.json({ error: "Couldn't reach Mezo just now. Try again." }, { status: 502 });
  }

  if (body.action === "repair") {
    if (!registered) return NextResponse.json({ error: "This wallet isn't registered yet. Send a reminder instead." }, { status: 409 });
    const email = id.email.trim().toLowerCase();
    const { data: existing } = await db.from("profiles").select("google_email").eq("address", target).maybeSingle();
    if (existing?.google_email) return NextResponse.json({ error: "This profile already has an email." }, { status: 409 });
    const { error } = await db.from("profiles").upsert({
      address: target,
      google_email: email,
      google_name: id.name,
      email,
      email_verified: true, // verified by Google or Privy
      updated_at: new Date().toISOString(),
    }, { onConflict: "address" });
    if (error) {
      if (error.code === "23505") return NextResponse.json({ error: "That email is already the identity of another wallet's profile. The person needs to sign in with that wallet instead." }, { status: 409 });
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    const welcome = await sendWelcomeEmail(target);
    return NextResponse.json({ ok: true, welcome });
  }

  if (body.action === "remind") {
    if (registered) return NextResponse.json({ error: "This wallet has registered since. Nothing to remind." }, { status: 409 });
    const { error } = await db.from("signup_reminders").insert({ address: target, sent_by: admin });
    if (error) {
      if (error.code === "23505") return NextResponse.json({ error: "A reminder was already sent to this person." }, { status: 409 });
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    const { subject, html } = finishSignupEmail({ signInWith: id.source });
    await sendEmail(id.email, subject, html);
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
