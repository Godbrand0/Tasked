"use client";

import Link from "next/link";

import { GOVERNANCE, MEZO_EXPLORER_URL, SECURITY_REVIEWS } from "@/lib/constants";

interface DocSection {
  id: string;
  title: string;
  body: React.ReactNode;
}

const MEZO_EARN_URL = "https://mezo.org/earn";
const TASKIFY_PROXY = process.env.NEXT_PUBLIC_TASKIFY_CONTRACT ?? "";

const SECTIONS: DocSection[] = [
  {
    id: "overview",
    title: "Overview",
    body: (
      <>
        <p>
          Taskify is a bounty board built on Mezo. Owners post tasks and lock MUSD (or MEZO) in escrow,
          contributors apply and get paid on approval, and Patrons fund a shared grant pool and vote on which
          grant-funded tasks get built.
        </p>
        <p>
          Every step that matters — escrow, experience gating, payout, voting weight — is enforced automatically
          by Taskify itself, not by a central party. Nobody, including the Taskify team, can move escrowed
          funds outside the paths the system allows.
        </p>
      </>
    ),
  },
  {
    id: "accounts",
    title: "Signing in & accounts",
    body: (
      <>
        <p>
          There are two ways to sign in, and both end up as an ordinary Mezo wallet address:
        </p>
        <ul>
          <li>
            <strong>Email or Google</strong> — a wallet is created for you automatically (by Privy, the sign-in
            provider), so you need no extension or seed phrase. It&apos;s the easiest way to start; for larger
            balances, send your earnings to a wallet whose keys you control.
          </li>
          <li>
            <strong>An existing wallet</strong> — MetaMask, Rabby and other browser wallets, or any
            WalletConnect mobile wallet.
          </li>
        </ul>
        <p>
          <strong>One identity, one account.</strong> Each Google or email identity can be linked to a single
          Taskify wallet. Gmail addresses are compared ignoring capitals, dots and plus-tags, so
          a.b+x@gmail.com and ab@gmail.com are the same identity. If you sign in with an identity that already
          belongs to another wallet, Taskify blocks the sign-in and points you to that wallet instead of opening
          a second account.
        </p>
        <p>
          Email and Google sign-ins register with the identity they verified, with no separate Google step.
          Wallet sign-ins still connect a Google account when they register. New contributor wallets verified
          through Google also get a one-time BTC top-up so their first actions work. Email-only sign-ins can claim
          it too by linking a Google account on the registration page. See <Link href="/faq#account-github-x" style={{ color: "var(--primary)" }}>the FAQ</Link> for
          common questions.
        </p>
      </>
    ),
  },
  {
    id: "task-types",
    title: "Task types",
    body: (
      <>
        <p>Every task is one of two kinds, chosen at creation and fixed for its lifetime:</p>
        <ul>
          <li>
            <strong>Development</strong> — a single contributor applies, the Owner picks one assignee from the
            applicants, and the full escrow (minus fee) releases to them when their submission is approved. Gated by
            an experience-tier range the Owner sets.
          </li>
          <li>
            <strong>Community</strong> — open to any registered wallet, no experience gate. Anyone joins with a
            proof-of-participation link (a post, a write-up, a PR — whatever the task asks for). The Owner reviews
            submissions and picks winners, up to the limit set when the task was posted; the escrow splits evenly
            between them in one transaction.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: "funding-types",
    title: "Funding types & fees",
    body: (
      <>
        <p>Development tasks can be funded one of two ways:</p>
        <ul>
          <li>
            <strong>Self-funded</strong> — the Owner deposits the full bounty themselves at creation. 3% platform
            fee.
          </li>
          <li>
            <strong>Grant-funded</strong> — the Owner proposes the task with no upfront deposit. If patrons approve
            it by vote (see below), MUSD is drawn from the shared grant pool automatically. 5% platform fee.
          </li>
        </ul>
        <p>Community tasks are always self-funded (3%) — grant-funded Community tasks aren&apos;t supported yet.</p>
        <p>Every fee splits the same way: 60% to the Taskify treasury, 40% into the current wave pool.</p>
      </>
    ),
  },
  {
    id: "lifecycle",
    title: "Task lifecycle",
    body: (
      <>
        <p>A task moves through a fixed set of statuses. The exact path depends on how it&apos;s funded and what kind it is:</p>
        <p style={{ fontFamily: "var(--font-geist-mono, monospace)", fontSize: 13, lineHeight: 2, color: "var(--text-muted)" }}>
          Development, self-funded:<br />
          Open → Assigned → In Progress → Submitted → Payment Released<br />
          (Open can also go to Cancelled or Expired; Submitted can go back to Open via a rejected submission.)
          <br /><br />
          Development, grant-funded:<br />
          Grant Pending → (vote) → Open → Assigned → In Progress → Submitted → Payment Released<br />
          (Grant Pending resolves to either Open, on approval, or Grant Rejected.)
          <br /><br />
          Community:<br />
          Open → Payment Released (winners are selected and paid in one step)<br />
          (Open can also go to Cancelled or Expired before any winners are picked.)
        </p>
        <p>
          A creator can <strong>cancel</strong> a self-funded task before it&apos;s assigned, refunded minus the fee.
          Anyone can <strong>mark a task expired</strong> once it&apos;s past its deadline and hasn&apos;t reached
          Submitted — this never touches work that&apos;s already been delivered or a grant proposal that was never
          funded.
        </p>
      </>
    ),
  },
  {
    id: "experience",
    title: "Experience tiers",
    body: (
      <>
        <p>
          Contributors declare a tier at registration (self-attested, changeable once a day). Development tasks set
          a minimum and maximum tier at creation — Taskify checks the match automatically the moment a contributor
          applies, not just in the interface.
        </p>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
          <thead>
            <tr style={{ textAlign: "left", color: "var(--text-dim)" }}>
              <th style={{ padding: "6px 8px" }}>Tier</th>
              <th style={{ padding: "6px 8px" }}>Experience</th>
            </tr>
          </thead>
          <tbody>
            {[
              ["Newcomer", "0 – 1 year"],
              ["Junior", "1 – 2 years"],
              ["Mid-level", "2 – 3 years"],
              ["Senior", "3 – 5 years"],
              ["Expert", "5+ years"],
            ].map(([label, years]) => (
              <tr key={label} style={{ borderTop: "1px solid var(--border)" }}>
                <td style={{ padding: "8px", fontWeight: 600, color: "var(--text)" }}>{label}</td>
                <td style={{ padding: "8px", color: "var(--text-dim)" }}>{years}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p>Community tasks skip the experience gate entirely — anyone registered can join.</p>
      </>
    ),
  },
  {
    id: "voting",
    title: "Grant voting & veBTC",
    body: (
      <>
        <p>
          Taskify doesn&apos;t custody anything for governance. Voting weight is read live from your{" "}
          <strong>veBTC</strong> position on{" "}
          <a href={MEZO_EARN_URL} target="_blank" rel="noreferrer" style={{ color: "var(--primary)" }}>Mezo Earn</a>
          {" "}— lock BTC there to mint veBTC, and pair it with a veMEZO lock via Mezo&apos;s Matching Market to boost
          weight up to 5x. It&apos;s completely decoupled from MUSD deposits: depositing into the pool funds grants
          and earns Patron tiers, but grants no votes on its own.
        </p>
        <p>
          Each grant proposal opens a 3-day voting window and fixes a snapshot — both the timestamp and which veBTC
          source Taskify reads from — the moment it opens. Locking veBTC after a vote has started doesn&apos;t let
          you swing it, and the snapshot can&apos;t be affected by a later change to that source.
        </p>
        <p>
          A proposal passes at <strong>70%</strong> support of cast weight. Grant voting is currently in an
          invite-only pilot: holding real veBTC weight is necessary but not sufficient — only wallets the project
          owner has explicitly approved can cast a vote. Reach out via{" "}
          <a href="https://x.com/taskifyhq" target="_blank" rel="noreferrer" style={{ color: "var(--primary)" }}>@taskifyhq</a>{" "}
          if you hold veBTC and want to be considered.
        </p>
      </>
    ),
  },
  {
    id: "patrons",
    title: "Patron tiers & wave rewards",
    body: (
      <>
        <p>
          Any registered wallet can deposit MUSD into the shared grant pool (minimum 50 MUSD), independent of role or
          voting status. Cumulative deposits unlock a tier:
        </p>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
          <thead>
            <tr style={{ textAlign: "left", color: "var(--text-dim)" }}>
              <th style={{ padding: "6px 8px" }}>Tier</th>
              <th style={{ padding: "6px 8px" }}>Total deposited</th>
            </tr>
          </thead>
          <tbody>
            {[
              ["Bronze", "100+ MUSD"],
              ["Silver", "500+ MUSD"],
              ["Gold", "1,000+ MUSD"],
              ["Diamond", "5,000+ MUSD"],
            ].map(([label, min]) => (
              <tr key={label} style={{ borderTop: "1px solid var(--border)" }}>
                <td style={{ padding: "8px", fontWeight: 600, color: "var(--text)" }}>{label}</td>
                <td style={{ padding: "8px", color: "var(--text-dim)" }}>{min}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p>
          Separately, every self-funded task&apos;s fee sends 40% into a rolling <strong>wave</strong> pool. Every 30
          days, the wave closes and that pool splits among the wave&apos;s self-funded creators, proportional to how
          many tasks each one posted — a small ongoing incentive for creators who keep the board active. Grant-funded
          tasks contribute fees to the wave pool too, but don&apos;t count toward any creator&apos;s share.
        </p>
      </>
    ),
  },
  {
    id: "governance",
    title: "Governance & contract control",
    body: (
      <>
        <p>
          Taskify&apos;s contract is upgradeable, so it matters a great deal who is allowed to upgrade it. Nobody
          holds that power alone. Ownership of the deployed contract sits with a{" "}
          <strong>2-of-3 Safe multisig</strong> on{" "}
          <a href={GOVERNANCE.safeAppUrl} target="_blank" rel="noreferrer" style={{ color: "var(--primary)" }}>safe.mezo.org</a>
          {" "}— at least two of three independent signers must approve before any administrative change takes effect.
        </p>
        <p>
          One of those three signers is a member of the <strong>Mezo g6 community</strong>, outside the Taskify team.
          That means the team cannot reach the threshold on its own: no upgrade, no treasury change and no voter
          approval can happen without someone independent signing it too.
        </p>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
          <thead>
            <tr style={{ textAlign: "left", color: "var(--text-dim)" }}>
              <th style={{ padding: "6px 8px" }}>Signer</th>
              <th style={{ padding: "6px 8px" }}>Address</th>
            </tr>
          </thead>
          <tbody>
            {GOVERNANCE.signers.map(signer => (
              <tr key={signer.address} style={{ borderTop: "1px solid var(--border)" }}>
                <td style={{ padding: "8px", fontWeight: 600, color: "var(--text)" }}>{signer.role}</td>
                <td style={{ padding: "8px", color: "var(--text-dim)", wordBreak: "break-all" }}>
                  <a href={`${MEZO_EXPLORER_URL}/address/${signer.address}`} target="_blank" rel="noreferrer" style={{ color: "var(--primary)" }}>
                    <code>{signer.address}</code>
                  </a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p>
          The Safe itself is{" "}
          <a href={`${MEZO_EXPLORER_URL}/address/${GOVERNANCE.safeAddress}`} target="_blank" rel="noreferrer" style={{ color: "var(--primary)" }}>
            <code>{GOVERNANCE.safeAddress}</code>
          </a>. You don&apos;t have to take any of this on trust: read <code>getOwners()</code> and{" "}
          <code>getThreshold()</code> on that address, then read <code>CONTRACT_OWNER()</code> and{" "}
          <code>treasuryAddress()</code> on the Taskify contract
          {TASKIFY_PROXY ? (
            <>
              {" "}(
              <a href={`${MEZO_EXPLORER_URL}/address/${TASKIFY_PROXY}`} target="_blank" rel="noreferrer" style={{ color: "var(--primary)" }}>
                <code>{TASKIFY_PROXY}</code>
              </a>
              )
            </>
          ) : null}
          , and confirm all three match.
        </p>

        <h3>What the multisig can and cannot do</h3>
        <p>To be clear about the tradeoffs, here is the full extent of the privileged powers:</p>
        <ul>
          <li>
            <strong>Upgrade the contract</strong> (<code>upgradeToAndCall</code>) — this is the significant one. A
            UUPS upgrade can change any of the rules described on this page, including the rules that govern escrowed
            funds. It is what lets security fixes ship quickly, and it is also the power you are trusting the
            signers with.
          </li>
          <li><strong>Change the treasury address</strong> (<code>setTreasuryAddress</code>) — where the protocol&apos;s fee share is sent.</li>
          <li><strong>Set the veBTC / veMEZO escrow sources</strong> (<code>setVeBTCEscrow</code>, <code>setVeMEZOEscrow</code>) — which Mezo contracts voting weight is read from.</li>
          <li><strong>Approve pilot voters</strong> (<code>setApprovedVoters</code>) — the invite-only grant-voting allowlist.</li>
          <li><strong>Hand over ownership</strong> (<code>transferOwnership</code>, then <code>acceptOwnership</code> by the new owner) — a two-step transfer, so ownership can never be sent to an address that can&apos;t claim it.</li>
        </ul>
        <p>And what it cannot do, by construction:</p>
        <ul>
          <li>It <strong>cannot withdraw, move or release escrowed task funds</strong>. There is no function that lets any owner touch a task&apos;s escrow — release happens only through the normal lifecycle (creator approval, cancellation or expiry).</li>
          <li>It <strong>cannot spend the grant pool</strong> outside an executed, community-approved grant.</li>
          <li>It <strong>cannot change the outcome of a vote</strong>, or vote on your behalf.</li>
          <li>It <strong>cannot redirect the payment tokens</strong> — the MUSD and MEZO addresses are immutable and fixed at deployment.</li>
          <li>It <strong>cannot stall wave rewards</strong> — <code>advanceWave</code> is permissionless by design, so anyone can close a wave if the signers go quiet.</li>
        </ul>

        <h3>Honest limitations</h3>
        <p>
          Two of the three signers are Taskify team members, so this is a meaningful reduction in centralisation
          rather than its elimination. There is also currently <strong>no timelock</strong>: once two signers approve
          an upgrade, it takes effect immediately, with no enforced delay in which users could exit first. Adding a
          timelock on upgrades is on the roadmap. Until it ships, please size your exposure with that in mind — and
          see the{" "}
          <Link href="/terms" style={{ color: "var(--primary)" }}>Terms</Link> for the formal statement of this risk.
        </p>
      </>
    ),
  },
  {
    id: "security-reviews",
    title: "Security reviews",
    body: (
      <>
        <p>
          The contract has been through <strong>three security reviews</strong>. Every finding raised across all
          three has been resolved. Start with the caveat, though, because it matters more than the rest of this
          section: <strong>none of these was a professional third-party audit.</strong> Two were internal reviews by
          the team, one was an external automated scan. A paid audit by an independent firm is planned before the
          contract holds larger sums, and until it happens you should size your exposure accordingly.
        </p>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
          <thead>
            <tr style={{ textAlign: "left", color: "var(--text-dim)" }}>
              <th style={{ padding: "6px 8px" }}>Review</th>
              <th style={{ padding: "6px 8px" }}>Scope</th>
              <th style={{ padding: "6px 8px" }}>Outcome</th>
            </tr>
          </thead>
          <tbody>
            {SECURITY_REVIEWS.rounds.map(r => (
              <tr key={r.name} style={{ borderTop: "1px solid var(--border)" }}>
                <td style={{ padding: "8px", fontWeight: 600, color: "var(--text)" }}>
                  {r.name}
                  <div style={{ fontWeight: 400, color: "var(--text-faint)", fontSize: 12 }}>{r.date}</div>
                </td>
                <td style={{ padding: "8px", color: "var(--text-dim)" }}>{r.scope}</td>
                <td style={{ padding: "8px", color: "var(--text-dim)" }}>{r.result}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <h3>The September 2026 review in detail</h3>
        <p>
          This is the round worth reading, because it is the one that produced the multisig described above. It
          deliberately targeted what the earlier rounds could not have covered: the contract had become upgradeable,
          and it had gone live on mainnet holding real funds. Reviewed at <code>{SECURITY_REVIEWS.latest.commit}</code>;
          findings were confirmed by execution rather than by reading alone ({SECURITY_REVIEWS.latest.verification}).
        </p>
        {SECURITY_REVIEWS.latest.findings.map(f => (
          <div key={f.title} style={{ borderLeft: "2px solid var(--border)", paddingLeft: 14, margin: "0 0 18px" }}>
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 4 }}>
              <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", color: "var(--text-dim)" }}>
                {f.severity}
              </span>
              <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.04em", textTransform: "uppercase", color: "var(--success)" }}>
                · Resolved
              </span>
            </div>
            <div style={{ fontWeight: 700, color: "var(--text)", marginBottom: 4 }}>{f.title}</div>
            <p style={{ margin: "0 0 6px" }}>{f.detail}</p>
            <p style={{ margin: 0, color: "var(--text-dim)" }}>{f.resolution}</p>
          </div>
        ))}
        <p>
          Note that the first of those was never a flaw in the code — the upgrade gate was implemented correctly. It
          was an operational problem with who held the key, and it was closed by an on-chain transaction rather than
          a code change. The remaining three were latent: none was exploitable by an outside attacker, and each would
          have bitten during a future upgrade or ownership change. All three are now fixed in the deployed
          implementation.
        </p>

        <h3>Also tested and found sound</h3>
        <p>Knowing what was checked and held is part of the result, so these are recorded too:</p>
        <ul>
          {SECURITY_REVIEWS.latest.alsoTested.map(t => <li key={t}>{t}</li>)}
        </ul>

        <h3>What is still outstanding</h3>
        <ul>
          <li>
            <strong>No professional third-party audit yet.</strong> The most important gap, and the reason to treat
            everything above as necessary but not sufficient.
          </li>
          <li>
            <strong>No timelock on upgrades.</strong> Recommended by the September review and still open — see{" "}
            <a href="#governance" style={{ color: "var(--primary)" }}>Governance &amp; contract control</a>.
          </li>
        </ul>
        <p>
          One recommendation from that review has since been completed beyond what it asked for: it suggested moving
          the 2-of-2 Safe to 2-of-3 for key-loss redundancy, which has been done, with the third signer drawn from
          the Mezo community rather than the team. The full write-ups for the first two rounds live in{" "}
          <code>TASKIFY_SECURITY_AUDIT.md</code> in the repository.
        </p>
      </>
    ),
  },
  {
    id: "wallet",
    title: "Wallet & sending tokens",
    body: (
      <>
        <p>
          The <Link href="/wallet" style={{ color: "var(--primary)" }}>Wallet</Link> page (linked from your
          dashboard) shows your MUSD, MEZO and BTC balances and lets you send MUSD or MEZO to any other address.
          It works from every kind of wallet, including one created by an email or Google sign-in.
        </p>
        <ul>
          <li>
            <strong>Send</strong> — choose the token, enter a recipient and amount (or Max), review, and confirm
            in your wallet. The review step shows the full address in groups of four characters so you can check
            it. The transfer is a standard token transfer signed by you; it doesn&apos;t pass through Taskify.
          </li>
          <li>
            <strong>Protections</strong> — the form rejects invalid or bad-checksum addresses, your own address,
            the zero address, and the MUSD, MEZO, BTC and Taskify contracts, where funds would be lost. Other
            smart-contract recipients need an explicit acknowledgement.
          </li>
          <li>
            <strong>Fees</strong> — Taskify charges nothing. The network fee is paid in BTC and is a small
            fraction of a cent, so the sending wallet needs a little BTC.
          </li>
          <li>
            <strong>History</strong> — transfers in and out, with task payouts and refunds labelled, each linking
            to the Mezo explorer.
          </li>
        </ul>
        <p>Transfers are final: Taskify can&apos;t reverse or recover one, so send a small test amount to a new address first.</p>
        <h3>Cashing out to Base (To Base tab)</h3>
        <p>
          The <Link href="/wallet?tab=base" style={{ color: "var(--primary)" }}>To Base</Link> tab turns MUSD on
          Mezo into USDC on Base, for example to cash out a bounty through an exchange or spend it in a Base app.
          It uses <a href="https://skim-bridge.vercel.app/docs.html" target="_blank" rel="noopener noreferrer" style={{ color: "var(--primary)" }}>Skim</a>,
          a small-amount bridge between Mezo and Base, and works from every kind of Taskify sign-in.
        </p>
        <ol>
          <li>Enter an amount of MUSD and the Base address that should receive USDC (<em>Use my address</em> fills in your own; an exchange&apos;s Base deposit address also works).</li>
          <li>Review the estimate: what you receive in USDC and Skim&apos;s fee (2%, at least $0.05). If an amount can&apos;t be paid right now, the tab says why before you send anything.</li>
          <li>Confirm two small transactions: an approval for the exact amount, then the deposit. Both are paid in BTC gas, which the one-time top-up covers.</li>
          <li>The tab follows your transfer until the USDC arrives on Base, usually within a minute, and links both transactions.</li>
        </ol>
        <ul>
          <li>
            <strong>Limits</strong> — Skim is in a pilot with small limits: about $1 per withdrawal, one payout per Base
            address per UTC day, and a daily total for everyone. A second withdrawal to the same Base address on the
            same day is not lost: it waits and is paid automatically after 00:00 UTC.
          </li>
          <li>
            <strong>First load</strong> — Skim&apos;s service sleeps when idle, so the tab can take up to a minute to
            connect the first time.
          </li>
          <li>
            <strong>Skim&apos;s own site</strong> — you can also sign in on Skim with the same email or Google
            account you use here and reach the same wallet. Use the sign-in method you actually use on Taskify: if
            your Gmail is only saved on your profile, link Google to your login first (see the FAQ), or Google on Skim
            opens a new, empty wallet.
          </li>
          <li>
            <strong>Who runs it</strong> — Skim is a separate service, not part of Taskify or Mezo. Taskify
            doesn&apos;t hold your funds during the transfer. Like any transfer, a withdrawal to the wrong Base
            address can&apos;t be reversed.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: "safety",
    title: "Escrow & wallet safety",
    body: (
      <>
        <p>
          Funds move only through Taskify itself: MUSD or MEZO locks in at task creation and only leaves escrow
          when the Owner approves submitted work, a task is cancelled before assignment, or a task expires past its
          deadline. There&apos;s no intermediary holding funds at any point, and Taskify only ever requests
          an approval for the exact amount about to be escrowed — never unlimited.
        </p>
        <p>
          For wallet setup and phishing-safety guidance, and how sending works, see the{" "}
          <Link href="/faq#wallet-safety" style={{ color: "var(--primary)" }}>Wallet safety</Link> section of the
          FAQ.
        </p>
      </>
    ),
  },
];

export default function DocsPage() {
  return (
    <div style={{ minHeight: "100vh", background: "var(--bg)" }}>
      <div className="grid grid-cols-1 lg:grid-cols-[220px_1fr]" style={{ maxWidth: 960, margin: "0 auto", padding: "56px 24px 96px", gap: 48 }}>
        {/* Sidebar nav */}
        <div>
          <Link href="/" style={{ color: "var(--text-dim)", fontSize: 14, textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 6, marginBottom: 24 }}>
            ← Back to Taskify
          </Link>
          <nav className="hidden lg:block" style={{ position: "sticky", top: 24, display: "flex", flexDirection: "column", gap: 4 }}>
            {SECTIONS.map(s => (
              <a key={s.id} href={`#${s.id}`} style={{ fontSize: 13, color: "var(--text-dim)", textDecoration: "none", padding: "6px 10px", borderRadius: 8 }}>
                {s.title}
              </a>
            ))}
          </nav>
        </div>

        {/* Content */}
        <div>
          <h1 style={{ fontSize: 34, fontWeight: 800, color: "var(--text)", margin: "0 0 8px", letterSpacing: "-0.02em" }}>
            How Taskify works
          </h1>
          <p style={{ fontSize: 14, color: "var(--text-dim)", margin: "0 0 40px" }}>
            The full reference. For quick answers, see the{" "}
            <Link href="/faq" style={{ color: "var(--primary)", textDecoration: "none" }}>FAQ</Link> instead.
          </p>

          <div style={{ display: "flex", flexDirection: "column", gap: 48 }}>
            {SECTIONS.map(s => (
              <section key={s.id} id={s.id} style={{ scrollMarginTop: 24 }}>
                <h2 style={{ fontSize: 20, fontWeight: 700, color: "var(--text)", margin: "0 0 16px", paddingBottom: 10, borderBottom: "1px solid var(--border)" }}>
                  {s.title}
                </h2>
                <div style={{ fontSize: 14, color: "var(--text-muted)", lineHeight: 1.8 }} className="docs-body">
                  {s.body}
                </div>
              </section>
            ))}
          </div>

          <div style={{ borderTop: "1px solid var(--border)", marginTop: 48, paddingTop: 24, display: "flex", gap: 20 }}>
            <Link href="/faq" style={{ color: "var(--primary)", fontSize: 13, textDecoration: "none" }}>Read the FAQ →</Link>
            <Link href="/terms" style={{ color: "var(--primary)", fontSize: 13, textDecoration: "none" }}>Terms &amp; Conditions →</Link>
            <Link href="/privacy" style={{ color: "var(--primary)", fontSize: 13, textDecoration: "none" }}>Privacy Policy →</Link>
          </div>
        </div>
      </div>

      <style>{`
        .docs-body p { margin: 0 0 14px; }
        .docs-body ul { margin: 0 0 14px; padding-left: 20px; }
        .docs-body li { margin-bottom: 8px; }
        .docs-body code { background: var(--neutral-tint); border-radius: 4px; padding: 1px 6px; font-size: 12px; }
        .docs-body h3 { font-size: 15px; font-weight: 700; color: var(--text); margin: 24px 0 10px; }
      `}</style>
    </div>
  );
}
