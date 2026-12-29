"use client";

import { useState, useEffect, useRef, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import { TIERS } from "@/lib/constants";
import { useWallet } from "@/lib/wallet-context";
import type { UserRole } from "@/lib/mock";
import { formatContractError } from "@/lib/errors";
import { assertGoogleAvailable } from "@/lib/identity";
import { useLinkAccount, usePrivy } from "@privy-io/react-auth";
import { oauthErrorMessage } from "@/lib/oauth-errors";
import { IconBriefcase, IconZap } from "@/components/icons";
import { EnvelopeSimple, GoogleLogo, Wallet, ArrowRight, Megaphone, Hammer, HandCoins } from "@phosphor-icons/react";

type Step = "wallet" | "identity" | "role" | "confirm";

const ROLE_OPTIONS: { id: UserRole; icon: React.ComponentType<{ size?: number }>; title: string; subtitle: string; desc: string; color: string; bg: string }[] = [
  { id: "creator",     icon: IconBriefcase, title: "Client",       subtitle: "I need work done",        color: "var(--primary)", bg: "color-mix(in srgb, var(--primary) 9%, transparent)",
    desc: "Post jobs, set the pay and choose who does them. The money is set aside until you approve the work. You can still take on other people's jobs." },
  { id: "contributor", icon: IconZap, title: "Freelancer", subtitle: "I want to earn",    color: "var(--secondary-light)", bg: "color-mix(in srgb, var(--secondary) 9%, transparent)",
    desc: "Find jobs that fit your experience, do the work and get paid. Every finished job builds your profile. You can still post jobs of your own." },
];

function StepDot({ label, active, done }: { label: string; active: boolean; done: boolean }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <div style={{ width: 28, height: 28, borderRadius: "50%", background: active ? "var(--primary)" : done ? "var(--success)" : "var(--border)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 700, color: (active || done) ? "var(--bg)" : "var(--text-dim)", transition: "all 0.2s", flexShrink: 0 }}>
        {done ? "✓" : label}
      </div>
    </div>
  );
}

export default function RegisterPage() {
  return (
    <Suspense>
      <RegisterPageInner />
    </Suspense>
  );
}

function RegisterPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { connected, isRegistered, address, refetchNativeBalance, connect, register: registerWallet, session } = useWallet();

  const [step, setStep] = useState<Step>(connected ? "identity" : "wallet");
  const [role, setRole] = useState<UserRole | null>(null);
  const [experienceLevel, setExperienceLevel] = useState(-1); // -1 = not yet chosen; 0 ("Newcomer") is a valid, falsy tier so it can't double as "unset"
  const [googleVerified, setGoogleVerified] = useState(false);
  const [googleEmail, setGoogleEmail] = useState("");
  const [googleName, setGoogleName] = useState("");
  const [googleAvatar, setGoogleAvatar] = useState("");
  const [googleError, setGoogleError] = useState("");
  const [gasGrant, setGasGrant] = useState("");
  // Signed proof of the Google/email identity; /api/profile only stores google_* from it.
  const [linkProof, setLinkProof] = useState("");
  const { ready: privyReady, authenticated: privyAuthed, user: privyUser, getAccessToken } = usePrivy();
  const [linkError, setLinkError] = useState("");
  // Wallet-only logins verify with Google or, if they'd rather (or their Google
  // already belongs to another login), with an email code. Either is linked
  // into the Privy login and earns the one-time gas top-up (/api/identity/me).
  const { linkGoogle, linkEmail } = useLinkAccount({
    onError: (err) => {
      const code = String(err);
      if (code === "oauth_user_denied" || code === "exited_link_flow") return;
      setLinkError(code === "linked_to_another_user"
        ? "That account already has its own Taskify login, so it can't be added to this wallet. Try a different one, or sign out and sign in with it instead."
        : `Couldn't link that account (${code.replace(/_/g, " ")}). Try again.`);
    },
  });
  // Changes when an account is linked, so the identity below is re-read (Google now wins).
  const linkedAccountCount = privyUser?.linkedAccounts?.length ?? 0;
  const [submitting, setSubmitting] = useState(false);
  const [registerError, setRegisterError] = useState("");
  const [needsGasHelp, setNeedsGasHelp] = useState(false);

  // If already registered redirect to dashboard
  useEffect(() => {
    if (isRegistered) router.push("/dashboard");
  }, [isRegistered, router]);

  // Advance from wallet step when wallet connects
  const prevConnected = useRef(connected);
  useEffect(() => {
    if (!prevConnected.current && connected && step === "wallet") {
      setStep("identity");
    }
    prevConnected.current = connected;
  }, [connected, step]);

  // A Privy email/Google login already proved who this is: use that verified
  // identity instead of asking for a second, unrelated Google sign-in (which
  // would let someone log in as Gmail A and register as Gmail B). Wallet-only
  // logins (MetaMask/Rabby) get identity:null and keep the Google step below.
  // Reads the verified identity and a fresh gas grant (they expire after 30
  // minutes, so ensureGas asks again right before the top-up).
  async function loadIdentity(): Promise<{ identity: { email: string; name: string } | null; gasGrant: string | null; linkProof?: string | null } | null> {
    if (!address) return null;
    try {
      const token = await getAccessToken();
      if (!token) return null;
      const res = await fetch("/api/identity/me", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ address }),
      });
      if (!res.ok) return null;
      return await res.json();
    } catch (err) {
      console.error("[identity-me] failed:", err);
      return null;
    }
  }

  useEffect(() => {
    if (!privyReady || !privyAuthed || !address) return;
    let cancelled = false;
    (async () => {
      const data = await loadIdentity();
      if (cancelled || !data?.identity) return;
      setGoogleEmail(data.identity.email);
      setGoogleName(data.identity.name);
      setGoogleAvatar("");
      setGoogleVerified(true);
      setGasGrant(data.gasGrant ?? "");
      setLinkProof(data.linkProof ?? "");
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [privyReady, privyAuthed, address, getAccessToken, linkedAccountCount]);

  // Read Google profile back from OAuth callback redirect
  useEffect(() => {
    const googleEmailParam = searchParams.get("google_email");
    const name = searchParams.get("google_name");
    const avatar = searchParams.get("google_avatar");
    const error = searchParams.get("google_error");

    if (googleEmailParam) {
      setGoogleEmail(googleEmailParam);
      setGoogleName(name ?? googleEmailParam.split("@")[0]);
      setGoogleAvatar(avatar ?? "");
      setGoogleVerified(true);
      // Short-lived token proving this Google identity — only present when
      // gas sponsorship is enabled. Used silently by handleRegister to top up
      // an empty wallet before the registerUser transaction.
      setGasGrant(searchParams.get("gas_grant") ?? "");
      setLinkProof(searchParams.get("link_proof") ?? "");
      // Clean params from URL without triggering navigation
      window.history.replaceState({}, "", "/register");
    }
    if (error) {
      setGoogleError(oauthErrorMessage("Google", error));
      window.history.replaceState({}, "", "/register");
    }
  }, [searchParams]);

  const selectedRole = ROLE_OPTIONS.find(r => r.id === role);
  const hasIdentity = googleVerified;
  const STEPS: Step[] = ["wallet", "identity", "role", "confirm"];
  const stepIdx = STEPS.indexOf(step);

  // Signed in (e.g. with a wallet): link Google into the Privy login itself, so
  // signing in with Google later reaches this same account and wallet. The
  // identity effect above re-runs on the new linked account and fills in the
  // Gmail, gas grant and link proof. Without a session, fall back to the
  // standalone Google OAuth.
  function handleEmailConnect() {
    setGoogleError("");
    setLinkError("");
    linkEmail();
  }

  function handleGoogleConnect() {
    setGoogleError("");
    setLinkError("");
    if (privyAuthed) linkGoogle();
    else window.location.href = "/api/auth/google?return_to=%2Fregister";
  }

  // Mezo gas is BTC — a brand-new wallet can't send registerUser until it
  // holds some. If gas sponsorship is on (gasGrant present), silently top up
  // an empty wallet here so registration is seamless; the user never sees a
  // "gas" step. Returns true when the wallet is ready to transact.
  async function ensureGas(): Promise<boolean> {
    if (!address) return false;
    let balance = await refetchNativeBalance();
    if (balance > BigInt(0)) return true;

    // The grant from page load may have expired while the user picked a role.
    let grant = gasGrant;
    if (privyAuthed) {
      const fresh = await loadIdentity();
      if (fresh?.gasGrant) grant = fresh.gasGrant;
    }

    if (!grant) {
      // Sponsorship isn't available — the user genuinely needs to fund the wallet.
      setNeedsGasHelp(true);
      return false;
    }

    const res = await fetch("/api/gas-drip", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ address, gasGrant: grant }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      // 409 = wallet isn't fresh / already topped up → it likely already has
      // gas from elsewhere; fall through and let registerUser try. Otherwise
      // surface the "get some BTC" path.
      // A 409 with still no BTC means no top-up is coming, so don't make the
      // user wait 18s for one; tell them why and show how to get gas.
      if (res.status === 409) balance = await refetchNativeBalance();
      if (res.status !== 409 || balance <= BigInt(0)) {
        setRegisterError(
          (data.error ?? "We couldn't finish setting up your wallet automatically.") +
            (data.reason ? ` [${data.reason}${data.detail ? `: ${data.detail}` : ""}]` : ""),
        );
        setNeedsGasHelp(true);
        return false;
      }
    }

    // Wait for the top-up to land.
    for (let i = 0; i < 12 && balance <= BigInt(0); i++) {
      await new Promise(r => setTimeout(r, 1500));
      balance = await refetchNativeBalance();
    }
    if (balance <= BigInt(0)) {
      setRegisterError("Your wallet setup is taking longer than expected — give it a moment and try again.");
      return false;
    }
    return true;
  }

  async function handleRegister() {
    const username = googleName || googleEmail.split("@")[0];
    if (!role || !username) return;
    setSubmitting(true);
    setRegisterError("");
    setNeedsGasHelp(false);
    // Without a session that owns this wallet, the on-chain registration would
    // go through but the profile (Gmail, name) would silently fail to save.
    if (session !== "ok") {
      setRegisterError(session === "unlinked"
        ? "This wallet isn't part of the account you're signed in with. Sign out using the bar at the bottom, then sign in with this wallet."
        : "You're not signed in. Sign in with this wallet using the bar at the bottom, then register.");
      setSubmitting(false);
      return;
    }
    try {
      // First, before the gas top-up spends sponsor BTC on a wallet that
      // registration is about to reject.
      if (address) await assertGoogleAvailable(googleEmail, address);
      if (!(await ensureGas())) return;
      // Google's email doubles as the notification email automatically —
      // wallet-context's register() syncs it to profiles.email directly.
      await registerWallet({ username, role, experienceLevel: Math.max(0, experienceLevel), googleEmail, googleName, googleAvatar, linkProof });
      router.push("/dashboard");
    } catch (err) {
      setRegisterError(formatContractError(err, "Registration failed. Please try again."));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="register-split">
      <aside className="block-primary register-side">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <Link href="/" className="wordmark" style={{ textDecoration: "none" }}>taskify</Link>
          <Link href="/" style={{ color: "var(--text)", fontSize: 14, fontWeight: 600, textDecoration: "none" }}>← Back</Link>
        </div>
        <div>
          <h1 className="page-title">
          {step === "wallet" ? "Post work. Do work. Get paid." : step === "identity" ? "Set up your profile" : step === "role" ? "Choose your starting role" : "Confirm & register"}
        </h1>
        <p style={{ fontSize: 15, color: "var(--text-dim)", maxWidth: 460, margin: 0 }}>
          {step === "wallet" ? "Sign in to Taskify, where the pay is set aside before anyone starts." : step === "identity" ? "This information verifies your identity and isn't shared publicly." : step === "role" ? "Pick how you'll mostly use Taskify. You can change it any time in Settings, and it never limits what you can do." : ""}
        </p>
        {step === "wallet" && (
          <ul className="perks">
            <li><i><Megaphone size={24} weight="duotone" /></i>Post a task and choose who does it</li>
            <li><i><Hammer size={24} weight="duotone" /></i>Take on builds or community tasks</li>
            <li><i><HandCoins size={24} weight="duotone" /></i>Get paid once your work is approved</li>
          </ul>
        )}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
        {STEPS.map((s, i) => (
          <div key={s} style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <StepDot label={String(i + 1)} active={step === s} done={stepIdx > i} />
            {i < STEPS.length - 1 && (
              <div style={{ width: 32, height: 1, background: stepIdx > i ? "color-mix(in srgb, var(--success) 25%, transparent)" : "var(--border)" }} />
            )}
          </div>
        ))}
        </div>
      </aside>

      <main className="register-main">
      {/* ── Step: Wallet ── */}
      {step === "wallet" && (
        <div style={{ width: "100%", maxWidth: 440, textAlign: "center" }}>
          <div className="panel" style={{ padding: 32, marginBottom: 20 }}>
            <h2 style={{ fontSize: 26, fontWeight: 800, color: "var(--text)", margin: "0 0 8px" }}>Welcome</h2>
            <p style={{ fontSize: 14, color: "var(--text-dim)", lineHeight: 1.7, margin: 0 }}>
              New or returning, pick a way in.
            </p>
            <div className="ways">
              <button type="button" onClick={connect}><EnvelopeSimple size={30} weight="duotone" />Email</button>
              <button type="button" onClick={connect}><GoogleLogo size={30} weight="duotone" />Google</button>
              <button type="button" onClick={connect}><Wallet size={30} weight="duotone" />Wallet</button>
            </div>
            <button onClick={connect} className="solid">
              Continue <ArrowRight size={18} weight="bold" />
            </button>
          </div>
          <div style={{ fontSize: 12, color: "var(--text-dim)", lineHeight: 1.6 }}>
            New to crypto? Use email or Google and we set everything up for you. If you connect your own wallet, you'll add a Google account next so we can email you about your tasks.
          </div>
        </div>
      )}

      {/* ── Step: Identity ── */}
      {step === "identity" && (
        <div style={{ width: "100%", maxWidth: 480, display: "flex", flexDirection: "column", gap: 20 }}>
          {address && (
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, background: "color-mix(in srgb, var(--success) 6%, transparent)", border: "1px solid color-mix(in srgb, var(--success) 19%, transparent)", borderRadius: 10, padding: "10px 16px" }}>
              <div style={{ width: 8, height: 8, borderRadius: "50%", background: "var(--success)", flexShrink: 0 }} />
              <span style={{ fontSize: 13, color: "var(--text-dim)" }}>Connected</span>
              <code style={{ fontSize: 13, fontWeight: 600, color: "var(--success)", minWidth: 0, overflowWrap: "anywhere" }}>{address}</code>
            </div>
          )}

          {/* Google — required Taskify identity; its email doubles as your notification email */}
          <div style={{ background: "var(--surface)", border: `2px solid ${googleVerified ? "color-mix(in srgb, var(--success) 40%, transparent)" : "transparent"}`, borderRadius: "var(--radius-lg)", padding: 24, transition: "border-color 0.2s" }}>
            {!googleVerified ? (
              <div style={{ display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", gap: 16 }}>
                <div style={{ width: 52, height: 52, borderRadius: 14, background: "var(--surface-2)", border: "1px solid var(--border-strong)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <svg width="26" height="26" viewBox="0 0 24 24">
                    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                    <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
                    <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
                  </svg>
                </div>
                <div>
                  <div style={{ fontSize: 16, fontWeight: 700, color: "var(--text)", marginBottom: 6 }}>
                    Verify your email <span style={{ color: "var(--danger)" }}>*</span>
                  </div>
                  <div style={{ fontSize: 13, color: "var(--text-dim)", lineHeight: 1.6 }}>
                    Use Google or any email address. It becomes your Taskify identity, gets you free network fees for your first actions, and is where we send notifications. GitHub and X are optional and can be linked later from Settings.
                  </div>
                </div>
                {linkError && (
                  <div style={{ fontSize: 13, color: "var(--danger)", background: "color-mix(in srgb, var(--danger) 9%, transparent)", border: "1px solid color-mix(in srgb, var(--danger) 19%, transparent)", borderRadius: 8, padding: "8px 12px", width: "100%", textAlign: "center" }}>
                    {linkError}
                  </div>
                )}
                {googleError && (
                  <div style={{ fontSize: 13, color: "var(--danger)", background: "color-mix(in srgb, var(--danger) 9%, transparent)", border: "1px solid color-mix(in srgb, var(--danger) 19%, transparent)", borderRadius: 8, padding: "8px 12px", width: "100%", textAlign: "center" }}>
                    {googleError}
                  </div>
                )}
                <button
                  onClick={handleGoogleConnect}
                  className="btn-motion"
                  style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "center", gap: 10, background: "var(--text)", color: "var(--bg)", fontWeight: 700, fontSize: 14, padding: "12px 20px", borderRadius: 10, border: "none", cursor: "pointer" }}>
                  Continue with Google
                </button>
                {privyAuthed && (
                  <button
                    onClick={handleEmailConnect}
                    className="btn-motion"
                    style={{ width: "100%", background: "transparent", color: "var(--text)", fontWeight: 700, fontSize: 14, padding: "12px 20px", borderRadius: 10, border: "1px solid var(--border-strong)", cursor: "pointer" }}>
                    Use email instead
                  </button>
                )}
              </div>
            ) : (
              <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
                {googleAvatar ? (
                  <Image src={googleAvatar} alt={googleName} width={48} height={48} style={{ borderRadius: "50%", flexShrink: 0 }} />
                ) : (
                  <div style={{ width: 48, height: 48, borderRadius: "50%", background: "linear-gradient(135deg, var(--success), var(--success-strong))", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 20, flexShrink: 0 }}>
                    {googleName.charAt(0).toUpperCase()}
                  </div>
                )}
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 15, fontWeight: 700, color: "var(--text)" }}>{googleName}</div>
                  <div style={{ fontSize: 13, color: "var(--success)" }}>{googleEmail}</div>
                </div>
                <div style={{ fontSize: 12, fontWeight: 600, color: "var(--success)", background: "color-mix(in srgb, var(--success) 9%, transparent)", border: "1px solid color-mix(in srgb, var(--success) 19%, transparent)", padding: "4px 10px", borderRadius: 6 }}>✓ Verified</div>
              </div>
            )}
          </div>

          <div style={{ display: "flex", gap: 10, marginTop: 8 }}>
            <button
              disabled={!hasIdentity}
              onClick={() => setStep("role")}
              className="btn-motion"
              style={{ width: "100%", background: hasIdentity ? "var(--primary)" : "var(--border-strong)", color: hasIdentity ? "var(--on-primary)" : "color-mix(in srgb, var(--text-faint) 53%, transparent)", fontWeight: 700, fontSize: 15, padding: "14px", borderRadius: 12, border: "none", cursor: hasIdentity ? "pointer" : "not-allowed" }}>
              Continue →
            </button>
          </div>
        </div>
      )}

      {/* ── Step: Role ── */}
      {step === "role" && (
        <div style={{ width: "100%", maxWidth: 680, display: "flex", flexDirection: "column", gap: 16 }}>
          {ROLE_OPTIONS.map(r => (
            <button key={r.id} aria-pressed={role === r.id} onClick={() => setRole(r.id)} className="card-hover"
              style={{ background: role === r.id ? r.bg : "var(--surface)", border: `2px solid ${role === r.id ? r.color : "transparent"}`, borderRadius: "var(--radius-lg)", padding: "20px 24px", cursor: "pointer", textAlign: "left", display: "flex", alignItems: "center", gap: 20 }}>
              <div style={{ width: 48, height: 48, borderRadius: 12, background: r.bg, border: `1px solid ${r.color}30`, display: "flex", alignItems: "center", justifyContent: "center", color: r.color, flexShrink: 0 }}><r.icon size={22} /></div>
              <div style={{ flex: 1 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 4 }}>
                  <span style={{ fontSize: 17, fontWeight: 700, color: "var(--text)" }}>{r.title}</span>
                  <span style={{ fontSize: 11, fontWeight: 600, color: r.color, background: r.bg, padding: "2px 8px", borderRadius: 4, border: `1px solid ${r.color}30` }}>{r.subtitle}</span>
                </div>
                <p style={{ fontSize: 13, color: "var(--text-dim)", margin: 0, lineHeight: 1.6 }}>{r.desc}</p>
              </div>
              <div style={{ width: 20, height: 20, borderRadius: "50%", border: `2px solid ${role === r.id ? r.color : "var(--border-strong)"}`, background: role === r.id ? r.color : "transparent", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                {role === r.id && <div style={{ width: 8, height: 8, borderRadius: "50%", background: "var(--bg)" }} />}
              </div>
            </button>
          ))}

          {/* Experience tier — asked for everyone, since anyone can apply to tasks */}
          {role && (
            <div>
              <label style={{ fontSize: 13, fontWeight: 600, color: "var(--text-muted)", display: "block", marginBottom: 8 }}>
                Experience Level <span style={{ color: "var(--danger)" }}>*</span>
              </label>
              <p style={{ fontSize: 12, color: "var(--text-dim)", margin: "0 0 10px", lineHeight: 1.6 }}>
                Decides which Development tasks you can apply to. You can update it later in Settings.
              </p>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {TIERS.map(tier => (
                  <button key={tier.id} aria-pressed={experienceLevel === tier.id} onClick={() => setExperienceLevel(tier.id)} className="btn-motion"
                    style={{ background: experienceLevel === tier.id ? tier.bg : "var(--surface)", border: `2px solid ${experienceLevel === tier.id ? tier.color : "transparent"}`, borderRadius: "var(--radius-md)", padding: "12px 16px", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "space-between", transition: "all 0.15s" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                      <div style={{ width: 30, height: 30, borderRadius: 8, background: tier.bg, border: `1px solid ${tier.color}30`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 800, color: tier.color }}>{tier.id}</div>
                      <div style={{ textAlign: "left" }}>
                        <div style={{ fontSize: 14, fontWeight: 700, color: "var(--text)" }}>{tier.label}</div>
                        <div style={{ fontSize: 12, color: "var(--text-dim)" }}>{tier.years}</div>
                      </div>
                    </div>
                    {experienceLevel === tier.id && <span style={{ color: tier.color }}>✓</span>}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div style={{ display: "flex", gap: 10, marginTop: 8 }}>
            <button onClick={() => setStep("identity")} className="btn-motion" style={{ flex: 1, background: "transparent", border: "1px solid var(--border)", color: "var(--text-muted)", fontWeight: 600, fontSize: 15, padding: "13px", borderRadius: 12, cursor: "pointer" }}>← Back</button>
            <button
              disabled={!role || experienceLevel < 0}
              onClick={() => setStep("confirm")}
              className="btn-motion"
              style={{ flex: 2, background: (role && experienceLevel >= 0) ? "var(--primary)" : "var(--border-strong)", color: (role && experienceLevel >= 0) ? "var(--on-primary)" : "color-mix(in srgb, var(--text-faint) 53%, transparent)", fontWeight: 700, fontSize: 15, padding: "13px", borderRadius: 12, border: "none", cursor: (role && experienceLevel >= 0) ? "pointer" : "not-allowed" }}>
              Review →
            </button>
          </div>
        </div>
      )}

      {/* ── Step: Confirm ── */}
      {step === "confirm" && selectedRole && (
        <div style={{ width: "100%", maxWidth: 480 }}>
          <div className="panel" style={{ marginBottom: 20 }}>
            <h2 className="panel-title">Registration summary</h2>
            {[
              { label: "Email", value: googleEmail },
              { label: "Role", value: selectedRole.title },
              { label: "Experience", value: `${TIERS[experienceLevel].label} (Tier ${experienceLevel})` },
            ].map(({ label, value }) => (
              <div key={label} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "12px 0", borderBottom: "1px solid var(--border)" }}>
                <span style={{ fontSize: 14, color: "var(--text-dim)" }}>{label}</span>
                <span style={{ fontSize: 14, fontWeight: 600, color: "var(--text)" }}>{value}</span>
              </div>
            ))}
          </div>

          {registerError && (
            <div style={{ fontSize: 13, color: "var(--danger)", background: "color-mix(in srgb, var(--danger) 9%, transparent)", border: "1px solid color-mix(in srgb, var(--danger) 19%, transparent)", borderRadius: 10, padding: "10px 14px", marginBottom: 16 }}>
              {registerError}
            </div>
          )}

          {/* Only shown if the wallet has no BTC and we couldn't set it up automatically. */}
          {needsGasHelp && (
            <div style={{ fontSize: 12, color: "var(--text-dim)", lineHeight: 1.6, marginBottom: 16 }}>
              Your wallet needs a small amount of BTC to cover network fees on Mezo.{" "}
              <Link href="/faq" style={{ color: "var(--primary)", textDecoration: "none" }}>How to get some →</Link>
            </div>
          )}

          <div style={{ display: "flex", gap: 10 }}>
            <button onClick={() => setStep("role")} className="btn-motion" style={{ flex: 1, background: "transparent", border: "1px solid var(--border)", color: "var(--text-muted)", fontWeight: 600, fontSize: 15, padding: "13px", borderRadius: 12, cursor: "pointer" }}>← Back</button>
            <button onClick={handleRegister} disabled={submitting} className="btn-motion"
              style={{ flex: 2, background: "var(--primary)", color: "var(--on-primary)", fontWeight: 700, fontSize: 15, padding: "13px", borderRadius: 12, border: "none", cursor: submitting ? "not-allowed" : "pointer", opacity: submitting ? 0.7 : 1 }}>
              {submitting ? "Registering…" : "Create my account →"}
            </button>
          </div>
        </div>
      )}
      </main>
    </div>
  );
}
