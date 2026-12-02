"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { authedFetch } from "@/lib/authed-fetch";
import LoadingState from "@/components/ui/LoadingState";

// Admin "Sign-ups" tab: people who started signing up and didn't finish, with
// a fix for each kind. See app/api/admin/signups/route.ts.

interface Person {
  address: string;
  kind: "no_profile" | "not_registered";
  since: number;
  email: string | null;
  signedInWith: "Google" | "email" | null;
  emailOnWallet: string | null;
  remindedAt: string | null;
}

const CARD: React.CSSProperties = { background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, padding: 16 };
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const day = (unix: number) => new Date(unix * 1000).toLocaleDateString(undefined, { dateStyle: "medium" });

const WELCOME_NOTE: Record<string, string> = {
  sent: "Profile fixed and the welcome email sent.",
  already_sent: "Profile fixed. They'd already had the welcome email.",
  no_email: "Profile fixed, but there was no email to send the welcome to.",
  unavailable: "Profile fixed. The welcome email couldn't be sent right now.",
  not_registered: "Profile fixed.",
};

export default function SignupsPanel({ address }: { address: string }) {
  const [people, setPeople] = useState<Person[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, { ok: boolean; text: string }>>({});

  const load = useCallback(async () => {
    const res = await authedFetch(`/api/admin/signups?address=${address}`).catch(() => null);
    const data = await res?.json().catch(() => null);
    if (!res?.ok) { setError(data?.error ?? "Couldn't load sign-ups."); return; }
    setError("");
    setPeople(data.people);
  }, [address]);

  useEffect(() => { void load(); }, [load]);

  async function act(target: string, action: "repair" | "remind") {
    setBusy(target);
    try {
      const res = await authedFetch("/api/admin/signups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ address, action, target }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "That didn't work.");
      setNotes((n) => ({ ...n, [target]: { ok: true, text: action === "repair" ? WELCOME_NOTE[data.welcome] ?? "Profile fixed." : "Reminder sent." } }));
      await load();
    } catch (err) {
      setNotes((n) => ({ ...n, [target]: { ok: false, text: err instanceof Error ? err.message : "That didn't work." } }));
    } finally {
      setBusy(null);
    }
  }

  if (error) return <p role="alert" style={{ color: "var(--danger)", fontSize: 13 }}>{error}</p>;
  if (!people) return <LoadingState label="Checking sign-ups…" />;

  const noProfile = people.filter((p) => p.kind === "no_profile");
  const notRegistered = people.filter((p) => p.kind === "not_registered");

  const row = (p: Person) => {
    const note = notes[p.address];
    const canAct = Boolean(p.email) && !(p.kind === "no_profile" && p.emailOnWallet) && !(p.kind === "not_registered" && p.remindedAt);
    return (
      <div key={p.address} style={{ ...CARD, display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        <div style={{ flex: "1 1 260px", fontSize: 13, color: "var(--text-muted)", lineHeight: 1.6 }}>
          <Link href={`/profile/${p.address}`} style={{ color: "var(--text)", fontWeight: 700, textDecoration: "none", fontFamily: "var(--font-mono, monospace)" }}>{short(p.address)}</Link>
          <span style={{ color: "var(--text-dim)" }}> · {p.kind === "no_profile" ? "registered" : "got gas"} {day(p.since)}</span>
          <br />
          {p.email
            ? <>Signed in with {p.signedInWith}: <strong style={{ color: "var(--text)" }}>{p.email}</strong></>
            : <span style={{ color: "var(--text-dim)" }}>No Taskify login with a verified email uses this wallet, so we can&apos;t contact them.</span>}
          {p.emailOnWallet && (
            <><br /><span style={{ color: "var(--warning)" }}>That email is already on wallet {short(p.emailOnWallet)}, which is likely their real account.</span></>
          )}
          {p.remindedAt && <><br /><span style={{ color: "var(--text-dim)" }}>Reminder sent {new Date(p.remindedAt).toLocaleDateString(undefined, { dateStyle: "medium" })}.</span></>}
          {note && <><br /><span style={{ color: note.ok ? "var(--success)" : "var(--danger)" }}>{note.text}</span></>}
        </div>
        {canAct && (
          <button
            disabled={busy !== null}
            onClick={() => act(p.address, p.kind === "no_profile" ? "repair" : "remind")}
            className="btn-motion"
            style={{ fontWeight: 700, fontSize: 13, padding: "9px 14px", borderRadius: 8, border: "none", background: "var(--primary)", color: "var(--on-primary)", cursor: busy ? "default" : "pointer", opacity: busy === p.address ? 0.6 : 1 }}
          >
            {busy === p.address ? "Working…" : p.kind === "no_profile" ? "Fix profile & welcome" : "Send reminder"}
          </button>
        )}
      </div>
    );
  };

  const heading = (title: string, hint: string, n: number) => (
    <div style={{ margin: "8px 0 10px" }}>
      <h2 style={{ fontSize: 16, fontWeight: 800, color: "var(--text)", margin: 0 }}>{title} ({n})</h2>
      <p style={{ fontSize: 13, color: "var(--text-dim)", margin: "4px 0 0", lineHeight: 1.6 }}>{hint}</p>
    </div>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {heading(
        "Registered, but no profile",
        "They're registered on-chain, but their email and name were never saved, so they show as a bare address and get no emails. Fixing copies the email their login already verified onto the profile and sends the welcome email.",
        noProfile.length,
      )}
      {noProfile.length === 0 ? <p style={{ fontSize: 13, color: "var(--text-dim)" }}>Nobody. Every registered wallet has a profile.</p> : noProfile.map(row)}

      {heading(
        "Got gas, never registered",
        "Their wallet received the free gas top-up but they never pressed Register. The gas is usually still there, so finishing takes a minute. A reminder is one email, sent once.",
        notRegistered.length,
      )}
      {notRegistered.length === 0 ? <p style={{ fontSize: 13, color: "var(--text-dim)" }}>Nobody.</p> : notRegistered.map(row)}
    </div>
  );
}
