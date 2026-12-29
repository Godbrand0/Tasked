"use client";

import Link from "next/link";
import { useState } from "react";
import DocPage, { slug } from "@/components/ui/DocPage";

function IconChevron({ open }: { open: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
      style={{ flexShrink: 0, transform: open ? "rotate(180deg)" : "rotate(0deg)", transition: "transform 0.2s" }}>
      <polyline points="6 9 12 15 18 9" />
    </svg>
  );
}

interface FaqItem { q: string; a: string }
interface FaqGroup { group: string; items: FaqItem[] }

const FAQ_GROUPS: FaqGroup[] = [
  {
    group: "The basics",
    items: [
      { q: "What is Taskify?", a: "Taskify connects people who need work done with people who can do it. A client posts a task and sets the pay aside. A freelancer does the work. When the client approves it, the freelancer is paid. This all happens automatically, so the Taskify team never holds your money." },
      { q: "What is a client, and what is a freelancer?", a: "A client is the person who needs something done and pays for it. A freelancer is the person who does the work and gets paid. One account can be both, and you can switch the role you show at any time." },
      { q: "Do I need to know anything about crypto?", a: "No. Sign in with your email or Google and an account with a wallet is created for you. A wallet is simply where your money is kept. Each action has a very small network fee." },
      { q: "What are MUSD and MEZO?", a: "The two currencies on Taskify. MUSD is a digital dollar backed by Bitcoin, so the pay you see is the value you expect. MEZO is the token of Mezo, the network Taskify runs on, and its price can change." },
      { q: "What does it cost?", a: "3% on tasks a client pays for, and 5% on tasks paid by the community fund. 60% of each fee goes to Taskify and 40% goes into a monthly bonus shared between active clients." },
      { q: "Is my money safe?", a: "The pay is set aside when a task is posted. It only moves when the client approves the work, when the task is cancelled before anyone is chosen, or when the deadline passes. Nobody at Taskify has a button to take it. The system can be updated, though, and an update could change these rules, so any change needs 2 of 3 keyholders to agree, one of whom is from the Mezo community. See Who runs Taskify below." },
      { q: "Has Taskify been checked for security problems?", a: "There have been three security reviews, two by the team and one automated scan by an outside tool, and every problem found has been fixed. None was a paid audit by an independent company. One is planned. Until then, start with small amounts." },
    ],
  },
  {
    group: "Posting and finding work",
    items: [
      { q: "What are experience levels?", a: "There are five, from Newcomer to Expert. A client picks the lowest and highest level for a job, and you pick yours when you sign up. It is checked automatically when you apply." },
      { q: "What is the difference between a job and a community task?", a: "A job is for one freelancer: you apply, the client chooses you, you do the work and get paid. A community task is open to everyone: share a link to what you made, and the client picks one or more winners who share the pay." },
      { q: "What kind of tasks work best?", a: "Small, clear ones: a fix to a website, a short write-up, a social post, testing something and reporting problems. A task someone can finish in a few hours or a couple of days gets applicants and gets paid faster." },
      { q: "Can I post a big project as one task?", a: "You can, but it is better split into several small tasks, each with its own pay and deadline." },
    ],
  },
  {
    group: "Your account",
    items: [
      { q: "Can I use the same email on two accounts?", a: "No. Each email or Google account can be linked to one Taskify account. For Gmail, capitals, dots and plus-tags are ignored." },
      { q: "It says my account already exists. What do I do?", a: "That email is already linked to another wallet, shown partly hidden on screen. Sign out, then sign in the way you did the first time. If you can't get into it, message @taskifyhq on X or Telegram. There is no way to move an account to a new wallet yet." },
      { q: "Do I need GitHub or X?", a: "No. They are optional and can be added in Settings. GitHub helps clients trust that you can do coding jobs. X is a handle you enter yourself and is not checked." },
    ],
  },
  {
    group: "Keeping your money safe",
    items: [
      { q: "Will Taskify ever ask for my seed phrase or private key?", a: "Never. These are the secret words or code that control a wallet. Anyone who asks for them is a scammer, including anyone claiming to be from Taskify." },
      { q: "What am I agreeing to when I confirm a payment?", a: "Taskify only asks to use the exact amount for what you are doing, never an unlimited amount. Read each confirmation and cancel it if the amount is wrong." },
      { q: "What is the network fee?", a: "A tiny fee paid in BTC (Bitcoin) for each action, such as signing up, applying or sending in work. New accounts get a one-time top-up to cover the first few actions, once per email and wallet. After that you add a little BTC yourself." },
      { q: "How do I know I am on the real site?", a: "Bookmark it and use the bookmark. Don't follow links from private messages or ads. The only official account on X is @taskifyhq." },
    ],
  },
  {
    group: "Sending money",
    items: [
      { q: "Can I send my earnings somewhere else?", a: "Yes. Open Wallet, choose MUSD or MEZO, enter the address and amount, check it and confirm. Taskify charges nothing; you pay only the small network fee." },
      { q: "What if I send to the wrong address?", a: "It cannot be undone. Check the full address on the review step, and send a small test amount first to any new address." },
      { q: "Where can I see past payments?", a: "On the History tab of the Wallet page." },
    ],
  },
  {
    group: "Cashing out to Base",
    items: [
      {
        q: "How do I move my MUSD to Base?",
        a: "Open Wallet and choose the To Base tab. Enter the MUSD amount and a Base address (your own, or an exchange's Base deposit address), review the estimate, and confirm two small transactions: an approval and the deposit. USDC usually arrives on Base within a minute. The tab uses Skim, a small-amount bridge between Mezo and Base.",
      },
      {
        q: "What does it cost?",
        a: "Skim takes 2% of the amount, at least $0.05, and the review screen shows exactly what you'll receive before you confirm. Taskify charges nothing. The two Mezo transactions also need a tiny amount of BTC for gas, which the one-time BTC top-up covers.",
      },
      {
        q: "Why can I only withdraw about $1?",
        a: "Skim is running a pilot with small limits while it's tested with real users: about $1 per withdrawal, one payout per Base address per UTC day, and a daily total across everyone. The tab checks the current limits and tells you before you send if an amount can't be paid. The limits will rise as the pilot goes on.",
      },
      {
        q: "My withdrawal says it's waiting. Is my money safe?",
        a: "Yes. Your deposit is recorded and will be paid automatically once the reason clears, for example after 00:00 UTC if that Base address already received a payout today, or once the day's total resets. You don't need to do anything or send it again.",
      },
      {
        q: "Can I use my Taskify account on Skim's own site?",
        a: "Yes. Sign in on Skim with the same email or Google account you use on Taskify and you'll see the same wallet and balance. Use the method you actually sign in with here. If you sign in to Taskify with a wallet or email and only added Gmail to your profile, Google on Skim opens a new, empty wallet; link Google to your login on Taskify first (the Link Google prompt or Settings), then both work.",
      },
    ],
  },
  {
    group: "Community fund and voting",
    items: [
      { q: "What is the community fund?", a: "Money added by supporters to pay for tasks that benefit everyone. Money added to it stays in it. Supporters get a level from Bronze to Diamond." },
      { q: "Who decides which tasks it pays for?", a: "A community vote. Voting is invite-only for now. Your voting strength comes from Bitcoin you have locked on Mezo Earn (called veBTC), not from money you add to the fund. To be considered, message @taskifyhq on X." },
    ],
  },
  {
    group: "Who runs Taskify",
    items: [
      { q: "Who can change the system?", a: "Changes need 2 of 3 keyholders to agree. Two are Taskify team members and one is from the Mezo community. That means the two team members can act together. There is also no waiting period yet: an approved change takes effect at once." },
      { q: "Can the team take money set aside for a task?", a: "There is no function that lets anyone withdraw it. However, a system update could change the rules, which is why the point above matters. See the Terms." },
      { q: "How can I check this myself?", a: "The Docs page lists the addresses, the security findings and how to verify them." },
    ],
  },
  {
    group: "Emails and alerts",
    items: [
      { q: "How do I hear about new tasks?", a: "Open Settings, then Notifications, add your email and switch on new task alerts. They are off by default, and we send a link to confirm your email first." },
      { q: "I'm not getting emails. What should I check?", a: "Check that alerts are on in Settings, then look in your spam folder. If one is there, mark it as not spam. Confirmation links expire after 7 days and can be sent again from Settings." },
    ],
  },
];

export default function FaqPage() {
  const [openKey, setOpenKey] = useState<string | null>("The basics:0");

  return (
    <DocPage
      title="Frequently Asked Questions"
      lead={<>Still stuck? Reach out via <a href="https://x.com/taskifyhq" target="_blank" rel="noopener noreferrer" style={{ color: "var(--primary)" }}>@taskifyhq on X</a>.</>}
      contents={FAQ_GROUPS.map((g) => ({ id: slug(g.group), title: g.group }))}
    >
      {FAQ_GROUPS.map((group) => (
        <section key={group.group} id={slug(group.group)} style={{ scrollMarginTop: 88, marginBottom: 32 }}>
          <h2 className="panel-title">{group.group}</h2>
          <div className="faq-list">
            {group.items.map((item, i) => {
              const key = `${group.group}:${i}`;
              const open = openKey === key;
              return (
                <div key={item.q} style={{ background: open ? "var(--community-tint)" : "var(--surface)", borderRadius: "var(--radius-md)" }}>
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => setOpenKey(open ? null : key)}
                    style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, padding: "18px 22px", background: "none", border: "none", cursor: "pointer", textAlign: "left", font: "inherit", color: "var(--text)" }}>
                    <span style={{ fontSize: 15, fontWeight: 600 }}>{item.q}</span>
                    <IconChevron open={open} />
                  </button>
                  {open && <div className="prose" style={{ padding: "0 22px 20px" }}>{item.a}</div>}
                </div>
              );
            })}
          </div>
        </section>
      ))}

      <div className="doc-links">
        <Link href="/terms">Read the Terms &amp; Conditions</Link>
        <Link href="/privacy">Privacy Policy</Link>
      </div>
    </DocPage>
  );
}
