"use client";

import Link from "next/link";
import { useWallet, formatAddress } from "@/lib/wallet-context";
import { useAllTasks, mapOnChainTask } from "@/lib/use-taskify";
import { useHiddenTaskIds, visibleTasks } from "@/lib/use-moderation";
import { formatMUSD, TIERS } from "@/lib/constants";
import Address from "@/components/ui/Address";
import { GOVERNANCE, MEZO_EXPLORER_URL, SECURITY_REVIEWS } from "@/lib/constants";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import ThemeToggle from "@/components/ui/ThemeToggle";
import { IconArrow } from "@/components/icons";

// Landing page

// ─── Shared primitives ────────────────────────────────────────────────────────

// Fades + slides a section into view the first time it crosses into the
// viewport (one-shot — disconnects after triggering so it doesn't re-fire
// on scroll-back-up). The hero animates on load instead via the .hero-in
// CSS keyframe (no scroll trigger needed there since it's already on screen).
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

const LANDING_NAV_LINKS: [string, string][] = [["#how-it-works", "How it works"], ["#who", "Who it's for"], ["/leaderboard", "Leaderboard"]];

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
      <div className="nav-inner" style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto minmax(0, 1fr)", alignItems: "center" }}>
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

// Up to three live open bounties. Nothing here is made up: with none to show
// (loading, RPC down, empty board) the stickers explain the flow instead.
function HeroStickers() {
  const { address } = useWallet();
  const { data } = useAllTasks();
  const hidden = useHiddenTaskIds();
  const open = visibleTasks(data ?? [], hidden, address)
    .map(t => mapOnChainTask(t, ""))
    .filter(t => t.status === "OPEN" && t.deadline * 1000 > Date.now())
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 3);

  if (open.length === 0) {
    return (
      <div className="sticker-stack">
        {[["Post it", "The reward locks in escrow"], ["Do it", "Apply, or just join in"], ["Get paid", "Approval releases the money"]].map(([title, body]) => (
          <div key={title} className="sticker"><b>{title}</b><span>{body}</span></div>
        ))}
      </div>
    );
  }
  return (
    <div className="sticker-stack">
      {open.map(t => (
        <Link key={t.id} href={`/tasks/${t.id}`} className="sticker">
          <b>{formatMUSD(t.amount)} {t.token}</b>
          <span>{t.title}</span>
          <small>{t.kind === "community" ? "Community" : "Development"} · locked in escrow</small>
        </Link>
      ))}
    </div>
  );
}

function Hero() {
  const { signIn } = useWallet();
  return (
    <section className="hero-screen">
      <div className="poster-hero">
        <div>
          <h1 className="hero-in">
            Do the thing. <span className="hl">Get the money.</span>
          </h1>
          <p className="hero-in" style={{ fontSize: "clamp(18px, 1.6vw, 26px)", color: "var(--text-muted)", lineHeight: 1.6, margin: "0 0 32px", maxWidth: "34ch", animationDelay: "80ms" }}>
            Bounties on Mezo, with the money held in escrow by a contract.
          </p>
          <div className="hero-in" style={{ display: "flex", gap: 16, flexWrap: "wrap", animationDelay: "140ms" }}>
            <Link href="/tasks" className="poster-btn btn-motion" style={{ background: "var(--primary)", color: "var(--on-primary)", fontWeight: 700, fontSize: 16, padding: "14px 28px", textDecoration: "none", display: "flex", alignItems: "center", gap: 8 }}>
              Find work <IconArrow />
            </Link>
            <button onClick={() => signIn("/create")} className="poster-btn btn-motion" style={{ background: "var(--surface)", color: "var(--text)", fontWeight: 700, fontSize: 16, padding: "14px 28px", cursor: "pointer" }}>
              Post a task
            </button>
          </div>
          <p className="hero-in" style={{ fontSize: 13, color: "var(--text-dim)", marginTop: 28, animationDelay: "200ms" }}>
            3–5% platform fee · MUSD or MEZO · 30-day wave rewards
          </p>
        </div>
        <div className="hero-in" style={{ animationDelay: "150ms" }}>
          <HeroStickers />
        </div>
      </div>
      <Ticker />
    </section>
  );
}

// ─── Ticker ───────────────────────────────────────────────────────────────────

const TICKER = ["Bitcoin-secured", "GitHub or X verified", "Escrow held by a contract", "Paid in MUSD or MEZO", "Sign in with email, Google or a wallet"];

function Ticker() {
  return (
    <div className="ticker">
      {/* Two copies so the loop has no seam; the second is hidden from screen readers. */}
      <div>
        {[0, 1].map(copy => (
          <ul key={copy} aria-hidden={copy === 1}>
            {TICKER.map(item => <li key={item}>{item}</li>)}
          </ul>
        ))}
      </div>
    </div>
  );
}

// ─── How it works ────────────────────────────────────────────────────────────

// Each step says where the reward is at that moment.
const STEPS = [
  { title: "You post a task", body: "Set the reward in MUSD or MEZO. It locks in escrow as the task goes live.", money: "Money moves into escrow" },
  { title: "Someone takes it on", body: "Development tasks go to one person whose tier fits. Community tasks are open to anyone with a proof link.", money: "Money stays in escrow" },
  { title: "You approve the work", body: "The contract pays the contributor, or splits the reward between your chosen winners.", money: "Money lands in their wallet" },
];

function HowItWorks() {
  return (
    <section id="how-it-works" className="band band-alt">
      <Reveal>
        <h2 className="shout">Where the money is, the whole way</h2>
        <ol className="flow">
          {STEPS.map(step => (
            <li key={step.title}>
              <span className="flow-money">{step.money}</span>
              <h3>{step.title}</h3>
              <p>{step.body}</p>
            </li>
          ))}
        </ol>
      </Reveal>
    </section>
  );
}

// ─── Experience matching ─────────────────────────────────────────────────────

function ExperienceSection() {
  const fills = ["var(--cream)", "var(--pop)", "var(--mint)", "var(--lilac)", "var(--coral)"];
  return (
    <section className="band">
      <Reveal className="split-head">
        <h2 className="shout">Fastest finger doesn&apos;t win here.</h2>
        <p>
          Owners set a lowest and highest tier. Contributors say where they stand when they register. The contract checks
          the two the moment someone applies, so a filter in the app is not the only thing in the way.
        </p>
      </Reveal>

      <Reveal delay={120}>
        <ol className="stairs">
          {TIERS.map((tier, i) => (
            <li key={tier.id} style={{ "--step": i, background: fills[i] } as React.CSSProperties}>
              <b>{tier.label}</b>
              <span>{tier.years}</span>
              <i>{tier.id}</i>
            </li>
          ))}
        </ol>
      </Reveal>
      <p className="footnote">Development tasks only. Memes, bug write-ups and social bounties are open to anyone.</p>
    </section>
  );
}

// ─── Who it's for ────────────────────────────────────────────────────────────

function RolesSection() {
  const { signIn } = useWallet();
  const router = useRouter();
  const roles = [
    {
      word: "Post it.",
      who: "You have work and a budget",
      body: "Fund it yourself, or ask the community grant pool to. Choose an experience range, or open it to everyone and pick several winners. Self-funded posters also earn a share of the wave pool.",
      cta: "Post a task",
      href: "/create",
      fill: "var(--coral)",
    },
    {
      word: "Do it.",
      who: "You want to get paid",
      body: "Verify with GitHub and go after development bounties that match your level, or link X and join community ones. Every finished task stays on your public profile.",
      cta: "Find work",
      href: "/tasks",
      fill: "var(--mint)",
    },
    {
      word: "Back it.",
      who: "You want a say in what gets built",
      body: "Deposit MUSD to fill the grant pool and climb from Bronze to Diamond. Deposits are permanent. Voting is separate: it comes from your veBTC on Mezo Earn and is in an invite-only pilot.",
      cta: "Support and vote",
      href: "/vote",
      fill: "var(--lilac)",
    },
  ];

  return (
    <section id="who">
      {roles.map(r => (
        <div key={r.word} className="strip" style={{ background: r.fill }}>
          <Reveal className="strip-row">
            <h2 className="shout">{r.word}</h2>
            <div>
              <h3>{r.who}</h3>
              <p>{r.body}</p>
            </div>
            <button type="button" className="poster-btn btn-motion" onClick={() => (r.href === "/tasks" ? router.push(r.href) : signIn(r.href))}>
              {r.cta} <IconArrow />
            </button>
          </Reveal>
        </div>
      ))}
    </section>
  );
}

// ─── Receipts: task states and security reviews ──────────────────────────────

const STATES = [
  ["Grant pending", "waiting on a vote, grant tasks only"],
  ["Open", "money locked, taking applicants"],
  ["Assigned", "one person picked"],
  ["In progress", "work underway"],
  ["Submitted", "waiting on the owner"],
  ["Funds released", "paid"],
];

function ProtocolSection() {
  return (
    <section className="band">
      <Reveal className="split-head">
        <h2 className="shout">Don&apos;t trust us. Check.</h2>
        <p>
          Every task moves through the same states, and the contract decides when. Community tasks jump from open
          straight to paid once the owner picks winners.
        </p>
      </Reveal>

      <Reveal>
        <ol className="track">
          {STATES.map(([name, note]) => (
            <li key={name}>
              <b>{name}</b>
              <span>{note}</span>
            </li>
          ))}
        </ol>
      </Reveal>

      <Reveal className="ledger">
        {SECURITY_REVIEWS.rounds.map(r => (
          <div key={r.name}>
            <b>{r.name}</b>
            <span>{r.date}</span>
            <span>{r.result}</span>
          </div>
        ))}
      </Reveal>
      <p className="footnote">
        Every finding across all three is resolved. None was a professional third-party audit, though. That is still
        planned, and until it happens this is necessary but not sufficient.{" "}
        <a href="/docs#security-reviews">Read the findings</a>
      </p>
    </section>
  );
}

// ─── Tokens ──────────────────────────────────────────────────────────────────

function TokensSection() {
  return (
    <section id="tokens" className="halves">
      <Reveal className="half" style={{ background: "var(--pop)" }}>
        <h2 className="shout">MUSD pays.</h2>
        <p>
          Mezo&apos;s Bitcoin-backed stablecoin. It locks in escrow when a task is created and goes straight to the
          contributor on approval, so 50 posted is 50 you know the worth of. Wave rewards pay out in it too, and tasks
          can also be posted and paid in MEZO.
        </p>
      </Reveal>
      <Reveal className="half" style={{ background: "var(--ink)", color: "var(--cream)" }} delay={120}>
        <h2 className="shout">veBTC votes.</h2>
        <p>
          Lock BTC on Mezo Earn and Taskify reads your weight from Mezo&apos;s own contracts each time you vote. Pair it
          with veMEZO through Mezo&apos;s Matching Market for up to 5×. Weight is snapshotted when a proposal opens, and
          your position never leaves Mezo Earn.
        </p>
      </Reveal>
    </section>
  );
}

// ─── Governance ──────────────────────────────────────────────────────────────

function GovernanceSection() {
  return (
    <section id="governance" className="band">
      <Reveal className="split-head">
        <h2 className="shout">No one person holds the keys.</h2>
        <p>
          The contract is owned by a {GOVERNANCE.threshold}-of-{GOVERNANCE.signers.length} Safe multisig on{" "}
          <a href={GOVERNANCE.safeAppUrl} target="_blank" rel="noreferrer">safe.mezo.org</a>, including an independent
          signer from the Mezo g6 community. Two signatures are required before anything administrative can happen.
        </p>
      </Reveal>

      <Reveal className="ledger">
        <div>
          <b>The Safe</b>
          <span>{GOVERNANCE.threshold} of {GOVERNANCE.signers.length}</span>
          <a href={`${MEZO_EXPLORER_URL}/address/${GOVERNANCE.safeAddress}`} target="_blank" rel="noreferrer">{GOVERNANCE.safeAddress}</a>
        </div>
        {GOVERNANCE.signers.map((signer, i) => (
          <div key={signer.address}>
            <b>Signer {i + 1}</b>
            <span>{signer.role}</span>
            <a href={`${MEZO_EXPLORER_URL}/address/${signer.address}`} target="_blank" rel="noreferrer">{signer.address}</a>
          </div>
        ))}
      </Reveal>

      <Reveal className="cans">
        <div>
          <h3>Two signers can</h3>
          <ul>
            {["Upgrade the contract", "Change the fee treasury address", "Set the veBTC / veMEZO weight sources", "Approve wallets for the voting pilot"].map(f => <li key={f}>{f}</li>)}
          </ul>
        </div>
        <div>
          <h3>Nobody can</h3>
          <ul>
            {["Withdraw or move funds locked in escrow", "Spend the grant pool outside an approved grant", "Cast or alter a grant vote", "Redirect the MUSD or MEZO token addresses"].map(f => <li key={f}>{f}</li>)}
          </ul>
        </div>
      </Reveal>

      <p className="footnote">
        Being straight with you: two of the three signers are Taskify team members, and there is no timelock on upgrades
        yet, so an approved upgrade takes effect immediately. Read the full breakdown, including what an upgrade could
        change, in the <a href="/docs#governance">governance docs</a> and <a href="/terms">Terms</a>.
      </p>
    </section>
  );
}

// ─── CTA ─────────────────────────────────────────────────────────────────────

function CTASection() {
  const { signIn } = useWallet();
  return (
    <section className="band closer">
      <Reveal>
        <h2 className="shout">Somebody&apos;s getting paid.<br />Might as well be you.</h2>
        <div style={{ display: "flex", gap: 16, flexWrap: "wrap", marginTop: 32 }}>
          <Link href="/tasks" className="poster-btn btn-motion" style={{ background: "var(--ink)", color: "var(--cream)" }}>Find work <IconArrow /></Link>
          <button type="button" onClick={() => signIn("/create")} className="poster-btn btn-motion">Post a task</button>
          <button type="button" onClick={() => signIn("/vote")} className="poster-btn btn-motion">Become a patron</button>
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
      <Hero />
      <HowItWorks />
      <ExperienceSection />
      <RolesSection />
      <ProtocolSection />
      <TokensSection />
      <GovernanceSection />
      <CTASection />
    </div>
  );
}
