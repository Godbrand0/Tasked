import "server-only";
import { LOGO_CID } from "@/lib/email";

// The one email Taskify sends when someone finishes signing up
// (app/api/welcome-email/route.ts), with next steps for the role they picked.
// Plain inline styles, matching the notification emails in lib/notifications.ts,
// since mail clients ignore stylesheets.

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

type Role = "creator" | "contributor";

const NEXT_STEPS: Record<Role, { intro: string; steps: [string, string][]; cta: string; path: string }> = {
  contributor: {
    intro: "You're set up as a contributor. Find a task, do the work, and get paid in MUSD or MEZO straight to your wallet.",
    steps: [
      ["Browse open tasks", "Community tasks are open to everyone. Development tasks match your experience tier."],
      ["Join or apply", "Submit a proof link for a community task, or apply for a development task."],
      ["Get paid", "When the creator approves your work, the reward is released from escrow to your wallet."],
    ],
    cta: "Browse tasks",
    path: "/tasks",
  },
  creator: {
    intro: "You're set up as a creator. Post a task, lock the reward in escrow, and pay whoever delivers.",
    steps: [
      ["Post a task", "Describe the work and set the reward. It's locked in escrow, so contributors know it's real."],
      ["Pick who does it", "Choose an applicant for a development task, or let anyone join a community task."],
      ["Release the reward", "Approve the work and the payment goes straight to the contributor's wallet."],
    ],
    cta: "Post your first task",
    path: "/create",
  },
};

export function welcomeEmail(opts: { name: string; role: Role; address: string }): { subject: string; html: string } {
  const base = process.env.NEXT_PUBLIC_BASE_URL || "https://www.taskifybounties.com";
  const plan = NEXT_STEPS[opts.role];
  const name = escapeHtml(opts.name);
  const shortAddress = `${opts.address.slice(0, 6)}…${opts.address.slice(-4)}`;

  const steps = plan.steps
    .map(([title, body], i) => `
        <tr>
          <td style="vertical-align: top; padding: 0 12px 14px 0;">
            <div style="width: 26px; height: 26px; border-radius: 13px; background: #FCE6EC; color: #E0003F; font-weight: 800; font-size: 13px; line-height: 26px; text-align: center;">${i + 1}</div>
          </td>
          <td style="vertical-align: top; padding: 0 0 14px;">
            <div style="font-size: 14px; font-weight: 700; color: #171717;">${title}</div>
            <div style="font-size: 13px; color: #6E6B62; line-height: 1.55; margin-top: 2px;">${body}</div>
          </td>
        </tr>`)
    .join("");

  const html = `
  <div style="background:#F3F0E9; padding: 32px 16px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;">
    <div style="max-width: 480px; margin: 0 auto; background: #FFFFFF; border: 1px solid #E3DFD6; border-radius: 16px; overflow: hidden;">
      <div style="background: linear-gradient(135deg, #E0003F, #990070); padding: 20px 28px;">
        <img src="cid:${LOGO_CID}" width="28" height="28" alt="" style="width: 28px; height: 28px; border-radius: 7px; vertical-align: middle;" />
        <span style="color: #FFFFFF; font-weight: 800; font-size: 18px; letter-spacing: -0.02em; margin-left: 10px; vertical-align: middle;">Taskify</span>
      </div>
      <div style="padding: 28px;">
        <h1 style="margin: 0 0 12px; font-size: 22px; font-weight: 800; color: #171717;">Welcome to Taskify, ${name}</h1>
        <p style="margin: 0 0 22px; font-size: 15px; color: #403D37; line-height: 1.6;">${plan.intro}</p>
        <table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse: collapse; margin-bottom: 10px;">${steps}
        </table>
        <a href="${base}${plan.path}" style="display: inline-block; background: #E0003F; color: #FFFFFF; text-decoration: none; padding: 12px 24px; border-radius: 10px; font-weight: 700; font-size: 14px;">${plan.cta} →</a>
        <div style="background: #F1EEE7; border: 1px solid #E3DFD6; border-radius: 10px; padding: 14px 16px; margin-top: 24px; font-size: 13px; color: #403D37; line-height: 1.6;">
          <strong>Your Taskify wallet:</strong> <span style="font-family: ui-monospace, Menlo, monospace;">${shortAddress}</span><br/>
          Sign in with the same email, Google account or wallet you used today to reach this account.
          Link GitHub or X, and choose which notifications you get, in <a href="${base}/settings" style="color: #E0003F; text-decoration: none;">Settings</a>.
        </div>
      </div>
      <div style="border-top: 1px solid #E3DFD6; padding: 16px 28px; background: #F3F0E9;">
        <p style="margin: 0; font-size: 12px; color: #8B877C; line-height: 1.6;">
          You're getting this one-time email because this address was used to sign up on Taskify. If that wasn't you, you can ignore it.
        </p>
      </div>
    </div>
  </div>`;

  return { subject: "Welcome to Taskify 🎉", html };
}

// One-time nudge for someone who started signing up (their wallet got the gas
// top-up) but never pressed Register. Sent by an admin from the Sign-ups tab
// (/api/admin/signups).
export function finishSignupEmail(opts: { signInWith: "Google" | "email" }): { subject: string; html: string } {
  const base = process.env.NEXT_PUBLIC_BASE_URL || "https://www.taskifybounties.com";
  const how = opts.signInWith === "Google" ? "the same Google account" : "this email address";
  const html = `
  <div style="background:#F3F0E9; padding: 32px 16px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;">
    <div style="max-width: 480px; margin: 0 auto; background: #FFFFFF; border: 1px solid #E3DFD6; border-radius: 16px; overflow: hidden;">
      <div style="background: linear-gradient(135deg, #E0003F, #990070); padding: 20px 28px;">
        <img src="cid:${LOGO_CID}" width="28" height="28" alt="" style="width: 28px; height: 28px; border-radius: 7px; vertical-align: middle;" />
        <span style="color: #FFFFFF; font-weight: 800; font-size: 18px; letter-spacing: -0.02em; margin-left: 10px; vertical-align: middle;">Taskify</span>
      </div>
      <div style="padding: 28px;">
        <h1 style="margin: 0 0 12px; font-size: 22px; font-weight: 800; color: #171717;">You're one step from finishing</h1>
        <p style="margin: 0 0 16px; font-size: 15px; color: #403D37; line-height: 1.6;">
          You started signing up for Taskify but didn't finish. Your wallet already has the free BTC it needs for network fees, so it only takes a minute:
        </p>
        <ol style="margin: 0 0 22px; padding-left: 20px; font-size: 14px; color: #403D37; line-height: 1.7;">
          <li>Sign in with ${how}.</li>
          <li>Pick your role: contributor or creator.</li>
          <li>Press <strong>Register on Mezo</strong>.</li>
        </ol>
        <a href="${base}/register" style="display: inline-block; background: #E0003F; color: #FFFFFF; text-decoration: none; padding: 12px 24px; border-radius: 10px; font-weight: 700; font-size: 14px;">Finish signing up →</a>
        <p style="margin: 22px 0 0; font-size: 13px; color: #6E6B62; line-height: 1.6;">
          Got stuck last time? Reply to this email or visit <a href="${base}/support" style="color: #E0003F; text-decoration: none;">support</a> and we'll help.
        </p>
      </div>
      <div style="border-top: 1px solid #E3DFD6; padding: 16px 28px; background: #F3F0E9;">
        <p style="margin: 0; font-size: 12px; color: #8B877C; line-height: 1.6;">
          You're getting this one-time reminder because this address was used to start a Taskify sign-up. If you've changed your mind, ignore it and we won't email again.
        </p>
      </div>
    </div>
  </div>`;
  return { subject: "Finish signing up for Taskify", html };
}
