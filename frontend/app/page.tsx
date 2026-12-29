"use client";

import Link from "next/link";
import { useWallet, formatAddress } from "@/lib/wallet-context";
import { useAllTasks, mapOnChainTask } from "@/lib/use-taskify";
import { useHiddenTaskIds, visibleTasks } from "@/lib/use-moderation";
import { formatMUSD } from "@/lib/constants";
import Address from "@/components/ui/Address";
import { GOVERNANCE, SECURITY_REVIEWS } from "@/lib/constants";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Megaphone, Hammer, HandCoins, HandHeart, LockKey, UsersThree, ShieldCheck, CheckCircle, Coins, CurrencyBtc, GithubLogo, UserCircle, Scales, Plus, ArrowRight } from "@phosphor-icons/react";
import ThemeToggle from "@/components/ui/ThemeToggle";
import { IconArrow } from "@/components/icons";

// Landing page

// ─── Shared primitives ────────────────────────────────────────────────────────

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ display: "inline-block", background: "var(--pop)", color: "var(--ink)", border: "2px solid var(--border)", borderRadius: 6, padding: "4px 12px", fontSize: 12, fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", marginBottom: 18, transform: "rotate(-1.5deg)" }}>
      {children}
    </div>
  );
}

function Card({ children, style }: { children: React.ReactNode; style?: React.CSSProperties }) {
  return (
    <div className="poster-card" style={{ background: "var(--surface)", padding: 28, ...style }}>
      {children}
    </div>
  );
}

// Fades + slides a section into view the first time it crosses into the
// viewport (one-shot — disconnects after triggering so it doesn't re-fire
// on scroll-back-up). The hero animates on load instead via the .hero-in
// CSS keyframe (no scroll trigger needed there since it's already on screen).
function useSeen(ref: React.RefObject<Element | null>) {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { setSeen(true); observer.disconnect(); }
    }, { threshold: 0.3 });
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return seen;
}

function Reveal({ children, delay = 0, style, className }: { children: React.ReactNode; delay?: number; style?: React.CSSProperties; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.15, rootMargin: "0px 0px -40px 0px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      className={className}
      style={{
        opacity: visible ? 1 : 0,
        transform: visible ? "none" : "translateY(28px)",
        transition: `opacity var(--duration-slow) var(--ease-out) ${delay}ms, transform var(--duration-slow) var(--ease-out) ${delay}ms`,
        ...style,
      }}
    >
      {children}
    </div>
  );
}

// ─── Navbar ───────────────────────────────────────────────────────────────────

const ROLE_DASHBOARD: Record<string, string> = {
  creator:     "/creator",
  contributor: "/contributor",
};

const LANDING_NAV_LINKS: [string, string][] = [["/docs", "How it works"], ["#questions", "Questions"], ["/leaderboard", "Leaderboard"]];

function LandingNavbar() {
  const router = useRouter();
  const { connected, isRegistered, signIn, disconnect, role, address } = useWallet();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [addressDropdownOpen, setAddressDropdownOpen] = useState(false);
  const addressDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handler(e: MouseEvent) {
      if (addressDropdownRef.current && !addressDropdownRef.current.contains(e.target as Node)) {
        setAddressDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const dashboardHref = role ? ROLE_DASHBOARD[role] : "/register";

  return (
    <nav style={{ position: "sticky", top: 0, zIndex: 50, backdropFilter: "blur(16px)", background: "color-mix(in srgb, var(--bg) 85%, transparent)", borderBottom: "1px solid var(--border)" }}>
      <style>{`.taskify-nav-link:hover { color: var(--text) !important; } .landing-btn-outline:hover { border-color: color-mix(in srgb, var(--primary) 50%, transparent) !important; color: var(--text) !important; box-shadow: var(--shadow-md) !important; } .landing-btn-primary:hover { background: var(--primary-strong) !important; }`}</style>
      {/* maxWidth is 1200 + 2×24px padding (not 1200) so the padded content area itself is exactly
          1200px wide, lining up with the unpadded maxWidth:1200 containers every section below uses */}
      <div className="nav-inner" style={{ maxWidth: "none", margin: "0 auto", boxSizing: "border-box", display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto minmax(0, 1fr)", alignItems: "center" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, justifySelf: "start" }}>
          <span className="wordmark">taskify</span>
        </div>

        {/* Centered against the full bar width via the grid's auto middle column, not left/right sibling widths */}
        <div style={{ alignItems: "center", gap: 32, justifySelf: "center" }} className="hidden min-[1200px]:flex">
          {LANDING_NAV_LINKS.map(([href, label]) => (
            <a key={label} href={href} className="taskify-nav-link" style={{ color: "var(--text-muted)", fontSize: 14, fontWeight: 500, textDecoration: "none", transition: "color 0.15s" }}>{label}</a>
          ))}
        </div>

        <div className="nav-actions landing-nav-actions" style={{ display: "flex", alignItems: "center", justifySelf: "end" }}>
          <ThemeToggle />
          {/* Signed in: abbreviated address with a sign-out dropdown. Signed out: "Sign in" (desktop; the mobile menu has its own). */}
          {connected ? (
            <div ref={addressDropdownRef} style={{ position: "relative" }} className="hidden min-[1200px]:block">
              <button
                onClick={() => setAddressDropdownOpen(o => !o)}
                className="poster-btn landing-btn-outline btn-motion"
                style={{ display: "flex", alignItems: "center", gap: 8, color: "var(--text)", fontSize: 14, fontWeight: 600, padding: "8px 14px", background: "var(--surface)", border: "1px solid var(--border-strong)", borderRadius: 8, boxShadow: "var(--shadow-md)", cursor: "pointer", transition: "all 0.15s" }}>
                <div style={{ width: 7, height: 7, borderRadius: "50%", background: "var(--success)", flexShrink: 0 }} />
                <span style={{ fontFamily: "var(--font-geist-mono)", fontSize: 13 }}>{formatAddress(address)}</span>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ transform: addressDropdownOpen ? "rotate(180deg)" : "none", transition: "transform 0.15s" }}><polyline points="6 9 12 15 18 9" /></svg>
              </button>

              {addressDropdownOpen && (
                <div style={{ position: "absolute", top: "calc(100% + 10px)", right: 0, background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 14, padding: 8, minWidth: 220, boxShadow: "0 16px 48px rgba(0,0,0,0.5)", zIndex: 100 }}>
                  <div style={{ padding: "10px 12px 12px", borderBottom: "1px solid var(--border)", marginBottom: 6, fontSize: 11, fontFamily: "var(--font-geist-mono)", color: "color-mix(in srgb, var(--text-faint) 50%, transparent)", wordBreak: "break-all" }}>
                    <Address value={address}>{address}</Address>
                  </div>
                  <button
                    onClick={() => { disconnect(); setAddressDropdownOpen(false); }}
                    style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 12px", borderRadius: 8, fontSize: 13, color: "var(--danger)", background: "transparent", border: "none", cursor: "pointer", width: "100%", textAlign: "left" }}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                      <polyline points="16 17 21 12 16 7" />
                      <line x1="21" y1="12" x2="9" y2="12" />
                    </svg>
                    Sign out
                  </button>
                </div>
              )}
            </div>
          ) : (
            <button
              onClick={() => signIn()}
              className="poster-btn landing-btn-outline btn-motion hidden min-[1200px]:flex"
              style={{ alignItems: "center", gap: 8, color: "var(--text)", fontSize: 14, fontWeight: 600, padding: "8px 14px", background: "var(--surface)", border: "1px solid var(--border-strong)", borderRadius: 8, boxShadow: "var(--shadow-md)", cursor: "pointer", transition: "all 0.15s" }}>
              Sign in
            </button>
          )}

          {/* Primary action: Sign up → Finish sign-up → Dashboard, depending on where the user is */}
          <button
            onClick={() => {
              if (!connected) { signIn(); return; }
              router.push(isRegistered ? dashboardHref : "/register");
            }}
            className="poster-btn landing-btn-primary btn-motion nav-mobile-btn"
            style={{ background: "var(--primary)", color: "var(--on-primary)", fontSize: 14, fontWeight: 700, padding: "8px 18px", borderRadius: 8, border: "none", boxShadow: "0 4px 14px color-mix(in srgb, var(--primary) 35%, transparent)", cursor: "pointer", transition: "background 0.15s", display: "flex", alignItems: "center", gap: 6 }}>
            {!connected ? "Sign up" : isRegistered ? "Dashboard" : "Finish sign-up"} <IconArrow />
          </button>

          {/* Mobile menu toggle */}
          <button
            onClick={() => setMobileMenuOpen(o => !o)}
            className="flex min-[1200px]:hidden"
            aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
            aria-expanded={mobileMenuOpen}
            style={{ width: 34, height: 34, borderRadius: 8, border: "1px solid var(--border)", background: "var(--surface)", color: "var(--text-muted)", cursor: "pointer", alignItems: "center", justifyContent: "center", flexShrink: 0 }}
          >
            {mobileMenuOpen ? (
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
            ) : (
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="3" y1="6" x2="21" y2="6" /><line x1="3" y1="12" x2="21" y2="12" /><line x1="3" y1="18" x2="21" y2="18" /></svg>
            )}
          </button>
        </div>
      </div>

      {/* Mobile menu panel */}
      {mobileMenuOpen && (
        <div className="flex min-[1200px]:hidden nav-mobile-panel" style={{ borderTop: "1px solid var(--border)", padding: "12px 24px 20px", flexDirection: "column", gap: 4, background: "var(--bg)" }}>
          {LANDING_NAV_LINKS.map(([href, label]) => (
            <a key={label} href={href} onClick={() => setMobileMenuOpen(false)}
              style={{ padding: "10px 12px", borderRadius: 8, color: "var(--text-muted)", fontSize: 15, fontWeight: 500, textDecoration: "none" }}>
              {label}
            </a>
          ))}
          {connected && (
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, padding: "10px 12px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, fontFamily: "var(--font-geist-mono)", color: "var(--text-dim)" }}>
                <div style={{ width: 7, height: 7, borderRadius: "50%", background: "var(--success)", flexShrink: 0 }} />
                <Address value={address} />
              </div>
              <button onClick={disconnect} style={{ background: "none", border: "none", color: "var(--danger)", fontSize: 12, fontWeight: 600, cursor: "pointer", padding: 0 }}>
                Sign out
              </button>
            </div>
          )}
          {!connected && (
            <button onClick={() => { setMobileMenuOpen(false); signIn(); }} style={{ marginTop: 8, padding: "10px 12px", borderRadius: 8, color: "var(--text-muted)", background: "var(--surface)", border: "1px solid var(--border)", fontSize: 15, fontWeight: 600, cursor: "pointer", textAlign: "left" }}>
              Sign in
            </button>
          )}
        </div>
      )}
    </nav>
  );
}

// ─── Hero ─────────────────────────────────────────────────────────────────────

function HeroStickers() {
  const { signIn } = useWallet();
  const router = useRouter();
  const cards = [
    { title: "Post it", body: "Describe the job and set the pay", action: "Post a task", icon: <Megaphone size={34} weight="duotone" />, go: () => signIn("/create") },
    { title: "Do it", body: "Apply for a job, or join an open task", action: "Find work", icon: <Hammer size={34} weight="duotone" />, go: () => router.push("/tasks") },
    { title: "Get paid", body: "Your pay is released once the work is approved", action: "See how", icon: <HandCoins size={34} weight="duotone" />, go: () => document.getElementById("how-it-works")?.scrollIntoView({ behavior: "smooth" }) },
  ];
  return (
    <div className="sticker-stack">
      {cards.map(c => (
        <button key={c.title} type="button" onClick={c.go} className="sticker">
          <i>{c.icon}</i>
          <b>{c.title}</b>
          <span>{c.body}</span>
          <em>{c.action} <ArrowRight size={14} weight="bold" /></em>
        </button>
      ))}
    </div>
  );
}

// Up to three open bounties from the contract; renders nothing when there are none.
function LiveTasks() {
  const { address } = useWallet();
  const { data } = useAllTasks();
  const hidden = useHiddenTaskIds();
  const open = visibleTasks(data ?? [], hidden, address)
    .map(t => mapOnChainTask(t, ""))
    .filter(t => t.status === "OPEN" && t.deadline * 1000 > Date.now())
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 3);

  if (open.length === 0) return null;
  return (
    <div className="live">
      {open.map(t => (
        <Link key={t.id} href={`/tasks/${t.id}`} className="poster-card live-task">
          <em>Live now</em>
          <b>{formatMUSD(t.amount)} {t.token}</b>
          <span>{t.title}</span>
          <IconArrow />
        </Link>
      ))}
    </div>
  );
}

function Hero() {
  const { signIn } = useWallet();
  return (
    <section className="hero-section" style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "center", gap: 36, padding: "32px var(--gutter)", overflow: "hidden" }}>
      <div className="poster-hero">
        <div>
          <h1 className="hero-in">
            Post the work. <span className="hl">Or get paid for it.</span>
          </h1>
          <p className="hero-in" style={{ fontSize: 19, color: "var(--text-muted)", lineHeight: 1.6, margin: "0 0 32px", maxWidth: 500, animationDelay: "80ms" }}>
            Taskify connects people who need work done with people who can do it. The pay is set aside first and released when the work is approved.
          </p>
          <div className="hero-in" style={{ display: "flex", gap: 16, flexWrap: "wrap", animationDelay: "140ms" }}>
            <button onClick={() => signIn("/create")} className="poster-btn btn-motion" style={{ background: "var(--primary)", color: "var(--on-primary)", fontWeight: 700, fontSize: 16, padding: "14px 28px", cursor: "pointer", display: "flex", alignItems: "center", gap: 8 }}>
              Post a task <IconArrow />
            </button>
            <Link href="/tasks" className="poster-btn btn-motion" style={{ background: "var(--surface)", color: "var(--text)", fontWeight: 700, fontSize: 16, padding: "14px 28px", textDecoration: "none", display: "flex", alignItems: "center", gap: 8 }}>
              Find work <IconArrow />
            </Link>
          </div>
          <p className="hero-in" style={{ fontSize: 13, color: "var(--text-dim)", marginTop: 28, animationDelay: "200ms" }}>
            Sign in with email or Google · 3–5% fee · no crypto know-how needed
          </p>
        </div>
        <div className="hero-in" style={{ animationDelay: "150ms" }}>
          <HeroStickers />
        </div>
      </div>
      <LiveTasks />
    </section>
  );
}

// ─── Trust bar ────────────────────────────────────────────────────────────────

function TrustBar() {
  const items = [
    { icon: <CurrencyBtc size={20} weight="duotone" />, label: "Secured by Bitcoin" },
    { icon: <GithubLogo size={20} weight="duotone" />, label: "Verified profiles" },
    { icon: <LockKey size={20} weight="duotone" />, label: "Pay set aside upfront" },
    { icon: <Coins size={20} weight="duotone" />, label: "Paid in digital dollars" },
    { icon: <UserCircle size={20} weight="duotone" />, label: "Sign in with email, Google or a wallet" },
  ];
  return (
    <div className="ticker" style={{ borderTop: "1px solid var(--border)", borderBottom: "1px solid var(--border)", padding: "18px 0" }}>
      <div className="ticker-track">
        {[...items, ...items, ...items, ...items].map((item, i) => (
          <div key={i} aria-hidden={i >= items.length}>
            <span>{item.icon}</span>
            {item.label}
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── How it works ─────────────────────────────────────────────────────────────

function HowItWorks() {
  const [open, setOpen] = useState<number | null>(null);
  const steps = [
    { title: "Set the pay", short: "The money is set aside the moment a task goes live.", more: "Post a job for one freelancer with the experience you need, or a community task anyone can join.", fill: "#FFD2A8", icon: <LockKey size={40} weight="duotone" /> },
    { title: "Apply, or join in", short: "Jobs go to one freelancer. Community tasks are open to all.", more: "Your experience level is checked when you apply for a job. Community tasks only need a link to what you made.", fill: "#FFE4C7", icon: <UsersThree size={40} weight="duotone" /> },
    { title: "Approve and pay", short: "Approving the work pays the freelancer automatically.", more: "Approve one freelancer's work, or pick several winners on a community task and share the pay between them.", fill: "#FFF0BD", icon: <HandCoins size={40} weight="duotone" /> },
  ];

  return (
    <section id="how-it-works" style={{ padding: "96px var(--gutter)", background: "var(--bg-alt)" }}>
      <Reveal style={{ textAlign: "center", marginBottom: 56 }}>
        <SectionLabel>How it works</SectionLabel>
        <h2 style={{ fontSize: "clamp(28px, 4vw, 42px)", fontWeight: 800, letterSpacing: "-0.03em", margin: 0, color: "var(--text)" }}>
          Three steps to get it done.
        </h2>
        <p style={{ fontSize: 16, color: "var(--text-dim)", textAlign: "center", marginTop: 12 }}>
          Each step happens automatically. The Taskify team never holds your money.
        </p>
      </Reveal>

      <div className="howsteps">
        {steps.map((step, i) => (
          <Reveal key={step.title} delay={i * 100}>
            <button type="button" className="poster-card step" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}>
              <i style={{ background: step.fill }}>{step.icon}</i>
              <h3>{step.title}</h3>
              <p>{step.short}</p>
              <span className="more"><span>{step.more}</span></span>
              <em><Plus size={15} weight="bold" /> {open === i ? "Less" : "More"}</em>
            </button>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

// ─── Experience Matching ──────────────────────────────────────────────────────

const STAIR_FILLS = ["#FBF1EA", "#F6E4D8", "#FFD9BF", "#F2BC98", "#E0875A"];

function Stairs({ tiers }: { tiers: { id: number; label: string; years: string }[] }) {
  const ref = useRef<HTMLOListElement>(null);
  const seen = useSeen(ref);
  const [pick, setPick] = useState(0);
  return (
    <>
    <ol ref={ref} className={seen ? "stairs in" : "stairs"}>
      {tiers.map((tier, i) => (
        <li key={tier.id} role="button" tabIndex={0} aria-pressed={pick === i} onClick={() => setPick(i)} onKeyDown={e => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), setPick(i))} style={{ "--step": i, background: STAIR_FILLS[i] } as React.CSSProperties}>
          <b>{tier.label}</b>
          <span>{tier.years}</span>
          <i>{tier.id}</i>
        </li>
      ))}
    </ol>
    <p className="pick-note" aria-live="polite"><b>{tiers[pick].label}:</b> can apply for jobs that ask for this level.</p>
    </>
  );
}

function ExperienceSection() {
  const tiers = [
    { id: 0, label: "Newcomer", years: "0 – 1 year",  color: "var(--text-dim)", bg: "var(--neutral-tint)" },
    { id: 1, label: "Junior",   years: "1 – 2 years", color: "var(--blue)", bg: "color-mix(in srgb, var(--blue-strong) 9%, transparent)" },
    { id: 2, label: "Mid-level",years: "2 – 3 years", color: "var(--secondary-light)", bg: "color-mix(in srgb, var(--secondary) 9%, transparent)" },
    { id: 3, label: "Senior",   years: "3 – 5 years", color: "var(--primary)", bg: "color-mix(in srgb, var(--primary) 9%, transparent)" },
    { id: 4, label: "Expert",   years: "5+ years",    color: "var(--gold)", bg: "color-mix(in srgb, var(--gold) 9%, transparent)" },
  ];

  return (
    <section style={{ padding: "96px var(--gutter)" }}>
      {/* 3fr/2fr instead of an even split — the left column's "On-chain:" bullet needs the extra
          width to stay on one line; the tier-ladder card on the right doesn't need the room. */}
      <div className="grid grid-cols-1 lg:grid-cols-2" style={{ maxWidth: "none", margin: "0 auto", gap: 64, alignItems: "center" }}>
        {/* Left */}
        <Reveal>
          <SectionLabel>Experience levels</SectionLabel>
          <h2 style={{ fontSize: "clamp(26px, 3.5vw, 40px)", fontWeight: 800, letterSpacing: "-0.03em", margin: "0 0 20px", color: "var(--text)" }}>
            From{" "}
            <span className="hl">
              "first to apply"
            </span>{" "}
            to "best fit applies"
          </h2>
          <p style={{ fontSize: 15, color: "var(--text-dim)", textAlign: "justify", lineHeight: 1.8, margin: "0 0 28px" }}>
            Clients choose the lowest and highest experience level for a job. Freelancers pick their level when they sign up, and it is checked when they apply.
          </p>
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            {[
              { label: "Clients", text: "Hear from people who fit the job." },
              { label: "Freelancers", text: "See work that suits you." },
              { label: "Fair for everyone", text: "The level check happens automatically and can't be skipped." },
            ].map(({ label, text }) => (
              <div key={label} style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
                <div style={{ width: 20, height: 20, borderRadius: "50%", background: "color-mix(in srgb, var(--primary) 9%, transparent)", border: "1px solid color-mix(in srgb, var(--primary) 19%, transparent)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, marginTop: 1, color: "var(--primary)" }}>
                  <CheckCircle size={18} weight="duotone" />
                </div>
                <div>
                  <span style={{ fontSize: 14, fontWeight: 700, color: "var(--text)" }}>{label}: </span>
                  <span style={{ fontSize: 14, color: "var(--text-dim)" }}>{text}</span>
                </div>
              </div>
            ))}
          </div>
        </Reveal>

        {/* Right side: tier stairs */}
        <div>
          <Stairs tiers={tiers} />
          <p style={{ fontSize: 13, color: "var(--text-dim)", textAlign: "center", marginTop: 14, lineHeight: 1.6 }}>
            Levels apply to jobs only. Community tasks are open to anyone.
          </p>
        </div>
      </div>
    </section>
  );
}

// ─── User Roles ───────────────────────────────────────────────────────────────

function RolesSection() {
  const { signIn } = useWallet();
  const router = useRouter();
  const roles = [
    {
      icon: <Megaphone size={28} weight="duotone" />,
      color: "var(--primary)",
      bg: "color-mix(in srgb, var(--primary) 9%, transparent)",
      title: "Client",
      subtitle: "You need something done",
      desc: "Describe the job, set the pay and choose who does it. The money is set aside when you post, and paid out when you approve the work.",
      features: [
        "Hire one freelancer for a job, or open it to everyone",
        "Choose the experience level you need",
        "Reward several winners at once on community tasks",
        "Pay only after you approve the work",
        "Earn a monthly bonus when you pay for your own tasks",
      ],
      cta: "Post a Task",
      href: "/create",
    },
    {
      icon: <Hammer size={28} weight="duotone" />,
      color: "var(--secondary)",
      bg: "color-mix(in srgb, var(--secondary) 9%, transparent)",
      title: "Freelancer",
      subtitle: "You want to earn",
      desc: "Apply for jobs that match your experience, or join open community tasks like memes and write-ups. No coding needed for those.",
      features: [
        "See jobs that fit your experience level",
        "Join community tasks by sharing a link to your work",
        "Keep a record of every job you finish",
        "Show your earnings and history on a public profile",
      ],
      cta: "Find Work",
      href: "/tasks",
    },
    {
      icon: <HandHeart size={28} weight="duotone" />,
      color: "var(--success)",
      bg: "color-mix(in srgb, var(--success) 9%, transparent)",
      title: "Supporter",
      subtitle: "You want to back good ideas",
      desc: "Add money to the community fund, which pays for tasks that benefit everyone. A small invited group currently votes on which ones.",
      features: [
        "Anyone with an account can add to the fund",
        "Money added to the fund stays in the fund",
        "Levels from Bronze to Diamond show your support",
        "Voting is invite-only for now",
      ],
      cta: "Support & Vote",
      href: "/vote",
    },
  ];

  return (
    <section style={{ padding: "96px var(--gutter)", background: "var(--bg-alt)" }}>
      <div style={{ maxWidth: "none", margin: "0 auto" }}>
        <Reveal style={{ textAlign: "center", marginBottom: 64 }}>
          <SectionLabel>Who is Taskify for?</SectionLabel>
          <h2 style={{ fontSize: "clamp(28px, 4vw, 42px)", fontWeight: 800, letterSpacing: "-0.03em", margin: 0, color: "var(--text)" }}>
            Hire, earn, or support. Do any or all.
          </h2>
          <p style={{ fontSize: 16, color: "var(--text-dim)", textAlign: "center", marginTop: 12 }}>
            Pick the one that sounds like you. You can change it any time, and it never limits what you can do.
          </p>
        </Reveal>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 24 }}>
          {roles.map(({ icon, color, bg, title, subtitle, desc, features, cta, href }, i) => (
            <Reveal key={title} delay={i * 100} className="poster-card" style={{ background: "var(--surface)", padding: 28, display: "flex", flexDirection: "column" }}>
              <div style={{ width: 56, height: 56, borderRadius: 12, background: bg, border: `1px solid ${color}30`, display: "flex", alignItems: "center", justifyContent: "center", color, marginBottom: 20 }}>
                {icon}
              </div>
              <div style={{ fontSize: 11, fontWeight: 700, color, letterSpacing: "0.06em", textTransform: "uppercase", marginBottom: 6 }}>{subtitle}</div>
              <h3 style={{ fontSize: 22, fontWeight: 800, color: "var(--text)", margin: "0 0 10px" }}>{title}</h3>
              <p style={{ fontSize: 14, color: "var(--text-dim)", textAlign: "justify", lineHeight: 1.7, margin: "0 0 24px" }}>{desc}</p>
              <details className="role-more">
                <summary>What you can do <Plus size={15} weight="bold" /></summary>
              <ul style={{ listStyle: "none", margin: "0 0 24px", padding: 0, display: "flex", flexDirection: "column", gap: 10, flexGrow: 1 }}>
                {features.map((f) => (
                  <li key={f} style={{ display: "flex", alignItems: "flex-start", gap: 10, fontSize: 13, color: "var(--text-muted)" }}>
                    <span style={{ color, flexShrink: 0, marginTop: 1 }}><CheckCircle size={18} weight="duotone" /></span>
                    {f}
                  </li>
                ))}
              </ul>
              </details>
              <button onClick={() => (href === "/tasks" ? router.push(href) : signIn(href))} className="btn-motion" style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, padding: "12px", borderRadius: 10, background: bg, border: `1px solid ${color}30`, color, fontSize: 14, fontWeight: 700, cursor: "pointer", width: "100%" }}>
                {cta} <IconArrow />
              </button>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

// ─── Protocol Mechanics ───────────────────────────────────────────────────────

const FLOW_HELP = [
  "A task asking for community money waits for a vote.",
  "The task is live and the pay is set aside.",
  "The client has chosen a freelancer.",
  "The freelancer is doing the work.",
  "The work is in, waiting for the client to approve.",
  "The client approved, and the freelancer was paid.",
];
const FLOW = ["Voting", "Open", "Assigned", "In progress", "Submitted", "Paid"];

function ProtocolSection() {
  const [now, setNow] = useState(0);

  const [held, setHeld] = useState(false);

  useEffect(() => {
    if (held || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = setInterval(() => setNow(n => (n + 1) % FLOW.length), 1300);
    return () => clearInterval(timer);
  }, [held]);

  return (
    <section style={{ padding: "96px var(--gutter)" }}>
      <Reveal style={{ textAlign: "center", marginBottom: 64 }}>
        <SectionLabel>Follow along</SectionLabel>
        <h2 style={{ fontSize: "clamp(28px, 4vw, 42px)", fontWeight: 800, letterSpacing: "-0.03em", margin: 0, color: "var(--text)" }}>
          See where every task stands
        </h2>
      </Reveal>

      <Reveal>
        <ol className="flowline">
          {FLOW.map((label, i) => (
            <li key={label} className={i === now ? "done now" : i < now ? "done" : undefined}>
              <button type="button" onClick={() => { setHeld(true); setNow(i); }}>
                <i>{i + 1}</i>
                {label}
              </button>
            </li>
          ))}
        </ol>
        <p className="pick-note" aria-live="polite">{FLOW_HELP[now]}</p>
        <p className="flow-note">
          Voting is only for tasks paid by the community fund. Community tasks go straight from Open to Paid when the client picks winners.
        </p>
      </Reveal>

      <Reveal delay={150}>
        <div className="checks">
          {SECURITY_REVIEWS.rounds.map(r => (
            <a key={r.name} href="/docs#security-reviews" className="poster-card">
              <b>{r.name}</b>
              <span>{r.date}: {r.result}</span>
            </a>
          ))}
        </div>
        <p className="flow-note">
          No independent security audit yet. Changes to the system need {GOVERNANCE.threshold} of {GOVERNANCE.signers.length} keyholders to agree.{" "}
          <a href="/docs#security-reviews" style={{ color: "var(--primary)" }}>Read the findings</a> ·{" "}
          <a href="/docs#governance" style={{ color: "var(--primary)" }}>Who can change the system</a>
        </p>
      </Reveal>
    </section>
  );
}

const QUESTIONS = [
  ["What is a client?", "The person who needs something done. A client describes the job, sets the pay and approves the finished work."],
  ["What is a freelancer?", "The person who does the job and gets paid for it. One account can be both a client and a freelancer."],
  ["How do I know I will get paid?", "The client's money is set aside before the job starts. It is released when the client approves your work."],
  ["Do I need to know about crypto?", "No. Sign in with your email or Google and an account is created for you. Payments are made in digital money, and each action has a very small network fee."],
  ["What are MUSD and MEZO?", "The two currencies on Taskify. MUSD is a digital dollar. MEZO is the token of Mezo, the network Taskify runs on, and its price can change."],
  ["What does it cost?", "Taskify keeps 3% of tasks you pay for yourself, and 5% of tasks paid from the community fund."],
];

function TokensSection() {
  return (
    <section id="questions" style={{ padding: "96px var(--gutter)", background: "var(--bg-alt)" }}>
      <Reveal style={{ textAlign: "center", marginBottom: 48 }}>
        <SectionLabel>New here?</SectionLabel>
        <h2 style={{ fontSize: "clamp(28px, 4vw, 42px)", fontWeight: 800, letterSpacing: "-0.03em", margin: 0, color: "var(--text)" }}>
          Questions people ask
        </h2>
      </Reveal>
      <div className="answers">
        {QUESTIONS.map(([q, a]) => (
          <details key={q} className="poster-card">
            <summary>{q}<Plus size={18} weight="bold" /></summary>
            <p>{a}</p>
          </details>
        ))}
      </div>
      <p className="flow-note"><a href="/faq" style={{ color: "var(--primary)" }}>Read all the answers</a></p>
    </section>
  );
}

// ─── CTA ──────────────────────────────────────────────────────────────────────

function CTASection() {
  const { signIn } = useWallet();
  return (
    <section style={{ padding: "96px var(--gutter)" }}>
      <Reveal style={{ maxWidth: "none", margin: "0 auto", background: "linear-gradient(135deg, var(--surface) 0%, var(--bg-alt) 100%)", border: "1px solid color-mix(in srgb, var(--primary) 16%, transparent)", borderRadius: 24, padding: "64px 48px", textAlign: "center", position: "relative", overflow: "hidden" }}>
        <div style={{ position: "absolute", top: -100, left: "50%", transform: "translateX(-50%)", width: 600, height: 400, background: "radial-gradient(ellipse, color-mix(in srgb, var(--primary) 10%, transparent) 0%, transparent 70%)", pointerEvents: "none" }} />
        <div style={{ position: "relative" }}>
          <SectionLabel>Get started</SectionLabel>
          <h2 style={{ fontSize: "clamp(30px, 5vw, 52px)", fontWeight: 800, letterSpacing: "-0.03em", margin: "0 0 20px", color: "var(--text)" }}>
            Got something to get done?
          </h2>
          <p style={{ fontSize: 17, color: "var(--text-dim)", textAlign: "justify", margin: "0 auto 40px", maxWidth: 480, lineHeight: 1.7 }}>
            Post a task, find work, or support good ideas.
          </p>
          <div style={{ display: "flex", gap: 14, justifyContent: "center", flexWrap: "wrap" }}>
            <button onClick={() => signIn("/create")} className="btn-motion" style={{ background: "var(--primary)", color: "var(--on-primary)", fontWeight: 700, fontSize: 15, padding: "14px 28px", borderRadius: 10, border: "none", cursor: "pointer", display: "flex", alignItems: "center", gap: 8 }}>
              Post a Task <IconArrow />
            </button>
            <a href="/tasks" className="btn-motion" style={{ background: "color-mix(in srgb, var(--secondary) 9%, transparent)", color: "var(--secondary-light)", fontWeight: 700, fontSize: 15, padding: "14px 28px", borderRadius: 10, textDecoration: "none", border: "1px solid color-mix(in srgb, var(--secondary) 19%, transparent)", display: "flex", alignItems: "center", gap: 8 }}>
              Find Work
            </a>
            <button onClick={() => signIn("/vote")} className="btn-motion" style={{ background: "color-mix(in srgb, var(--success) 9%, transparent)", color: "var(--success)", fontWeight: 700, fontSize: 15, padding: "14px 28px", borderRadius: 10, border: "1px solid color-mix(in srgb, var(--success) 19%, transparent)", cursor: "pointer", display: "flex", alignItems: "center", gap: 8 }}>
              Become a supporter
            </button>
          </div>
        </div>
      </Reveal>
    </section>
  );
}


// ─── Page ─────────────────────────────────────────────────────────────────────

export default function Home() {
  return (
    <div className="poster font-(family-name:--font-geist-sans)">
      <LandingNavbar />
      <div className="fold">
        <Hero />
        <TrustBar />
      </div>
      <HowItWorks />
      <ExperienceSection />
      <RolesSection />
      <ProtocolSection />
      <TokensSection />
      <CTASection />
    </div>
  );
}
