"use client";

import Select from "@/components/ui/Select";
import { useEffect, useState, useRef } from "react";
import { useRouter } from "next/navigation";
import { useAccount } from "wagmi";
import Link from "next/link";
import PageShell from "@/components/ui/PageShell";
import { Notice } from "@/components/ui/Dashboard";
import { TIERS, MAX_DESCRIPTION_LENGTH } from "@/lib/constants";
import { useWallet } from "@/lib/wallet-context";
import { TASKIFY_ADDRESS, tokenAddress } from "@/lib/taskify";
import { extractTaskId, toRawMUSD, useApproveIfNeeded, useTaskifyTx } from "@/lib/use-taskify";
import { formatContractError } from "@/lib/errors";
import { IconLock, IconBriefcase, IconMegaphone, IconBallot, IconCode, IconLandmark, IconImage } from "@/components/icons";
import { authedFetch } from "@/lib/authed-fetch";
import { MAX_TASK_IMAGES, taskImageProblem } from "@/lib/task-images";

type FundingType = "self" | "grant";
type Currency = "MUSD" | "MEZO";
type TaskKind = "development" | "community";

const TASK_TOPICS = [
  "DeFi / Protocol",
  "NFT / Marketplace",
  "Infrastructure / Tooling",
  "Frontend / UI",
  "Smart Contracts / Solidity",
  "Security / Audit",
  "Testing / QA",
  "Documentation",
  "Data / Analytics",
  "Other",
];

interface ImagePreview { name: string; url: string; size: number; file: File }

export default function CreatePage() {
  const router = useRouter();
  const { connected, isRegistered } = useWallet();
  const { address } = useAccount();
  const { ensureApproval } = useApproveIfNeeded();
  const { send } = useTaskifyTx();

  const [taskKind, setTaskKind] = useState<TaskKind>("development");
  const [fundingType, setFundingType] = useState<FundingType>("self");
  const [currency, setCurrency] = useState<Currency>("MUSD");

  // Grant-funded tasks are always paid out in MUSD from the patron pool —
  // applyForGrant() has no token param, so MEZO isn't a real option here.
  // Force it back to MUSD if MEZO was picked while self-funded.
  useEffect(() => {
    if (fundingType === "grant") setCurrency("MUSD");
  }, [fundingType]);
  const [maxWinners, setMaxWinners] = useState(5);
  const [title, setTitle] = useState("");
  const [topic, setTopic] = useState(TASK_TOPICS[0]);
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [githubIssueUrl, setGithubIssueUrl] = useState("");
  const [githubIssueFetching, setGithubIssueFetching] = useState(false);
  const [githubIssueData, setGithubIssueData] = useState<{ number: number; repo: string; url: string } | null>(null);
  const [githubIssueError, setGithubIssueError] = useState("");
  const [expMin, setExpMin] = useState(0);
  const [expMax, setExpMax] = useState(4);
  const [deadline, setDeadline] = useState("");
  const [workDurationDays, setWorkDurationDays] = useState(14);
  const [tags, setTags] = useState("");
  const [grantJustification, setGrantJustification] = useState("");
  const [images, setImages] = useState<ImagePreview[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [createdTaskId, setCreatedTaskId] = useState<number | null>(null);
  const [descriptionSaveFailed, setDescriptionSaveFailed] = useState(false);
  const [heldForReview, setHeldForReview] = useState(false);
  const [imageError, setImageError] = useState("");
  const [imagesFailed, setImagesFailed] = useState(0);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const fee = fundingType === "self" ? 0.03 : 0.05;
  const numAmount = parseFloat(amount) || 0;
  const feeAmt = numAmount * fee;
  const netAmt = numAmount - feeAmt;
  const perWinnerAmt = taskKind === "community" && maxWinners > 0 ? netAmt / maxWinners : netAmt;
  const descriptionTooLong = description.trim().length > MAX_DESCRIPTION_LENGTH;
  const valid =
    title.trim().length > 0 &&
    numAmount >= 1 &&
    !descriptionTooLong &&
    (taskKind === "development"
      ? expMin <= expMax && (fundingType === "self" || grantJustification.trim().length > 20)
      : maxWinners >= 1 && maxWinners <= 20);

  function handleTaskKindChange(kind: TaskKind) {
    setTaskKind(kind);
    if (kind === "community") setFundingType("self"); // grant-funded community tasks aren't supported yet
  }

  function handleImageUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    const problems: string[] = [];
    const accepted: ImagePreview[] = [];
    for (const file of files) {
      const problem = taskImageProblem(file);
      if (problem) problems.push(problem);
      else accepted.push({ name: file.name, url: URL.createObjectURL(file), size: file.size, file });
    }
    const room = MAX_TASK_IMAGES - images.length;
    if (accepted.length > room) problems.push(`Only ${MAX_TASK_IMAGES} images can be attached.`);
    accepted.slice(room).forEach(img => URL.revokeObjectURL(img.url));
    setImages(prev => [...prev, ...accepted.slice(0, room)]);
    setImageError(problems.join(" "));
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function removeImage(idx: number) {
    setImages(prev => {
      const gone = prev[idx];
      if (gone) URL.revokeObjectURL(gone.url);
      return prev.filter((_, i) => i !== idx);
    });
  }

  async function handleGithubIssueLink(url: string) {
    setGithubIssueUrl(url);
    setGithubIssueError("");
    setGithubIssueData(null);

    // Parse: https://github.com/{owner}/{repo}/issues/{number}
    const match = url.match(/github\.com\/([^/]+)\/([^/]+)\/issues\/(\d+)/);
    if (!match) return;

    const [, owner, repo, issueNumber] = match;
    setGithubIssueFetching(true);
    try {
      const res = await fetch(`https://api.github.com/repos/${owner}/${repo}/issues/${issueNumber}`);
      if (!res.ok) throw new Error("Issue not found");
      const issue = await res.json();
      const body: string = issue.body ?? "";
      setTitle(issue.title ?? "");
      setDescription(body);
      setGithubIssueData({ number: issue.number, repo: `${owner}/${repo}`, url: issue.html_url });
      // A long issue body silently exceeds what the API accepts. Say so here
      // rather than letting the create succeed on-chain and the description
      // save fail afterwards.
      if (body.trim().length > MAX_DESCRIPTION_LENGTH) {
        setGithubIssueError(
          `This issue's body is ${body.trim().length.toLocaleString()} characters, over the ${MAX_DESCRIPTION_LENGTH.toLocaleString()} limit. Trim the description below before posting — the GitHub link stays attached either way.`
        );
      }
    } catch {
      setGithubIssueError("Could not fetch issue. Check the URL and make sure the repo is public.");
    } finally {
      setGithubIssueFetching(false);
    }
  }

  async function handleSubmit() {
    if (!valid || !address) return;
    setSubmitting(true);
    setSubmitError("");
    try {
      const token = tokenAddress(currency);
      if (!token || !TASKIFY_ADDRESS) throw new Error("Contract not configured");
      const deadlineTs = deadline ? Math.floor(new Date(deadline).getTime() / 1000) : 0;

      let taskId: number | undefined;

      if (fundingType === "grant") {
        const workDurationSeconds = BigInt(workDurationDays * 86400);
        const receipt = await send("applyForGrant", [title, toRawMUSD(numAmount), expMin, expMax, workDurationSeconds]);
        taskId = extractTaskId(receipt, "GrantApplied");
      } else {
        await ensureApproval(token, address, TASKIFY_ADDRESS, toRawMUSD(numAmount));
        if (taskKind === "community") {
          const receipt = await send("createCommunityTask", [title, toRawMUSD(numAmount), token, maxWinners, BigInt(deadlineTs)]);
          taskId = extractTaskId(receipt, "TaskCreated");
        } else {
          const receipt = await send("createTask", [title, toRawMUSD(numAmount), token, expMin, expMax, BigInt(deadlineTs)]);
          taskId = extractTaskId(receipt, "TaskCreated");
        }
      }

      setCreatedTaskId(taskId ?? null);

      // Best-effort — the task is already live on-chain regardless of
      // whether this off-chain write succeeds; a failure here just means
      // the task shows no description until edited/retried (the creator can
      // add it from the task page — see the "Edit description" affordance
      // in app/tasks/[id]/page.tsx).
      if (taskId !== undefined && description.trim()) {
        try {
          const res = await authedFetch("/api/task-content", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              taskId,
              description: description.trim(),
              tags: tags.split(",").map(t => t.trim()).filter(Boolean),
              // githubIssueData only populates when the URL matches the
              // strict github.com/owner/repo/issues/N pattern (used to
              // auto-fetch title/description) — fall back to whatever raw
              // URL was typed so a link that doesn't match still gets saved.
              githubRepoUrl: githubIssueData?.url || githubIssueUrl.trim() || null,
              grantJustification: fundingType === "grant" ? grantJustification.trim() : null,
            }),
          });
          if (!res.ok) setDescriptionSaveFailed(true);
          else if ((await res.json().catch(() => null))?.moderation === "pending_review") setHeldForReview(true);
        } catch {
          setDescriptionSaveFailed(true);
        }
      } else if (taskId === undefined && description.trim()) {
        setDescriptionSaveFailed(true);
      }

      // Attachments, one at a time (see app/api/task-images/route.ts). Best-effort
      // like the description: the task is already on-chain, and the creator can
      // add any that failed from the task page.
      if (taskId !== undefined && images.length > 0) {
        let failed = 0;
        for (const img of images) {
          const form = new FormData();
          form.append("taskId", String(taskId));
          form.append("file", img.file);
          const res = await authedFetch("/api/task-images", { method: "POST", body: form }).catch(() => null);
          if (!res?.ok) failed++;
        }
        setImagesFailed(failed);
      } else if (taskId === undefined && images.length > 0) {
        setImagesFailed(images.length);
      }

      // No description saved means /api/task-content didn't screen the task,
      // so screen the on-chain title on its own.
      if (taskId !== undefined && !description.trim()) {
        const res = await fetch("/api/moderation/screen", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ taskId }),
        }).catch(() => null);
        if ((await res?.json().catch(() => null))?.moderation === "pending_review") setHeldForReview(true);
      }

      if (fundingType === "grant" && taskId !== undefined) {
        authedFetch("/api/notify-patrons", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ taskId, taskTitle: title, amount: `${numAmount} MUSD`, creatorAddress: address }),
        }).catch(() => {});
      }

      // Opt-in "new task" alerts. Self-funded tasks only (a grant task isn't open
      // until its vote passes). The server re-reads the task from the chain, so
      // it only needs the id; best-effort like the patron notification above.
      if (fundingType !== "grant" && taskId !== undefined) {
        fetch("/api/notify-new-task", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ taskId }),
        }).catch(() => {});
      }

      setSubmitted(true);
    } catch (err) {
      setSubmitError(formatContractError(err, "Transaction failed. Please try again."));
    } finally {
      setSubmitting(false);
    }
  }

  // Gate: must be connected + registered as creator
  if (!connected || !isRegistered) {
    return (
      <PageShell>
        <Notice icon={<IconLock size={44} />} title="Sign in to post a task">
          <p className="page-lead">You need a Taskify account to post a task. Sign up with email, Google or a wallet; it takes a minute.</p>
          <Link href="/register" className="solid btn-motion">Sign up</Link>
        </Notice>
      </PageShell>
    );
  }

  if (submitted) {
    return (
      <PageShell>
        <Notice
          icon={taskKind === "community" ? <IconMegaphone size={52} /> : fundingType === "self" ? <IconLock size={52} /> : <IconBallot size={52} />}
          title={heldForReview ? "Task posted, pending review" : taskKind === "community" ? "Community task is live!" : fundingType === "self" ? "Task posted & escrow locked!" : "Grant application submitted!"}
        >
          <p className="page-lead" style={{ lineHeight: 1.7 }}>
            {taskKind === "community"
              ? `${numAmount.toLocaleString()} ${currency} is locked in escrow, open for anyone to join. Pick up to ${maxWinners} winners from the submissions whenever you're ready.`
              : fundingType === "self"
              ? `${numAmount.toLocaleString()} ${currency} is now locked in escrow. Your task is live in the bounty board.`
              : "Your grant application enters a 3-day community voting period. Voting weight comes from patrons' veBTC position on Mezo Earn."}
          </p>
          {heldForReview && (
            <div role="status" style={{ background: "color-mix(in srgb, var(--warning) 9%, transparent)", border: "1px solid color-mix(in srgb, var(--warning) 30%, transparent)", borderRadius: 10, padding: "12px 16px", marginBottom: 24, fontSize: 13, color: "var(--text-muted)", textAlign: "left", lineHeight: 1.6 }}>
              <strong style={{ color: "var(--text)" }}>Your task is being reviewed.</strong> Something in it matched our content guidelines, so it won&apos;t appear on the bounty board until our team checks it, usually within a day. You&apos;ll get a notification when it&apos;s approved.
            </div>
          )}
          {descriptionSaveFailed && (
            <div style={{ background: "var(--warning-tint, #fff3cd)", border: "1px solid var(--warning, #e0a100)", borderRadius: 10, padding: "12px 16px", marginBottom: 24, fontSize: 13, color: "var(--text-muted)", textAlign: "left" }}>
              Your task is live, but the description couldn&apos;t be saved. {createdTaskId !== null ? "Open the task and add it from there." : "Try adding it again from the task page once it appears in the bounty board."}
            </div>
          )}
          {imagesFailed > 0 && (
            <div style={{ background: "var(--warning-tint, #fff3cd)", border: "1px solid var(--warning, #e0a100)", borderRadius: 10, padding: "12px 16px", marginBottom: 24, fontSize: 13, color: "var(--text-muted)", textAlign: "left" }}>
              {imagesFailed === 1 ? "1 image" : `${imagesFailed} images`} couldn&apos;t be uploaded. {createdTaskId !== null ? "Open the task and add them under Attachments." : "Add them from the task page once it appears in the bounty board."}
            </div>
          )}
          <div style={{ display: "flex", gap: 12, justifyContent: "center", flexWrap: "wrap" }}>
            {createdTaskId !== null && (
              <Link href={`/tasks/${createdTaskId}`} className="btn-motion" style={{ background: "var(--primary)", color: "var(--on-primary)", fontWeight: 700, fontSize: 14, padding: "12px 24px", borderRadius: 10, textDecoration: "none" }}>
                View Your Task →
              </Link>
            )}
            <Link href="/tasks" className="btn-motion" style={{ background: createdTaskId !== null ? "var(--neutral-tint)" : "var(--primary)", color: createdTaskId !== null ? "var(--text-muted)" : "var(--on-primary)", fontWeight: createdTaskId !== null ? 600 : 700, fontSize: 14, padding: "12px 24px", borderRadius: 10, textDecoration: "none", border: createdTaskId !== null ? "1px solid var(--border)" : "none" }}>
              View Bounty Board
            </Link>
            <Link href="/creator" className="btn-motion" style={{ background: "var(--bg)", color: "var(--text-muted)", fontWeight: 600, fontSize: 14, padding: "12px 24px", borderRadius: 10, textDecoration: "none", border: "1px solid var(--border)" }}>
              My Dashboard
            </Link>
          </div>
        </Notice>
      </PageShell>
    );
  }

  return (
    <PageShell>
      <div className="page">
        <div style={{ fontSize: 13, color: "var(--text-dim)", marginBottom: 6 }}>
          <Link href="/creator" style={{ color: "var(--text-dim)", textDecoration: "none" }}>My Dashboard</Link> / Post task
        </div>
        <h1 className="page-title">Post a task</h1>
        <p className="page-lead">Lock funds in escrow and match the right contributors automatically.</p>

        <div className="page-columns">
          <div className="stack">
            <section className="panel stack" style={{ gap: 12 }}>
              <h2 className="panel-title" style={{ marginBottom: 4 }}>What kind of task?</h2>
              <div className="choices">
                {(["development", "community"] as TaskKind[]).map(kind => (
                  <button key={kind} type="button" aria-pressed={taskKind === kind} onClick={() => handleTaskKindChange(kind)} className="choice">
                    <b>{kind === "development" ? <IconCode size={16} /> : <IconMegaphone size={16} />} {kind === "development" ? "Development" : "Community"}</b>
                    <span>{kind === "development" ? "One contributor applies, you assign them, they get paid on approval." : "Anyone joins with proof; you pick up to N winners and the payout splits evenly."}</span>
                  </button>
                ))}
              </div>
              {taskKind === "development" ? (
                <div className="choices">
                  {(["self", "grant"] as FundingType[]).map(type => (
                    <button key={type} type="button" aria-pressed={fundingType === type} onClick={() => setFundingType(type)} className="choice">
                      <b>{type === "self" ? <IconLock size={16} /> : <IconLandmark size={16} />} {type === "self" ? "Self-funded (3% fee)" : "Apply for grant (5% fee)"}</b>
                      <span>{type === "self" ? "You lock the bounty now." : "Patrons vote on paying it from the pool."}</span>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="hint-box">Community tasks are self-funded only (3% fee); grant-funded community tasks aren't supported yet.</div>
              )}
              {fundingType === "grant" && (
                <div className="hint-box">
                  Grant tasks enter a <strong>3-day community voting period</strong>. Voting weight comes from patrons&apos; veBTC position on Mezo Earn, currently limited to an approved pilot group of veBTC holders. If approved, MUSD from the patron pool funds the escrow automatically.
                </div>
              )}
            </section>

            <section className="panel stack" style={{ gap: 20 }}>
              <h2 className="panel-title" style={{ marginBottom: 0 }}>The work</h2>
          {taskKind === "development" && (
            <Field label="GitHub Issue" hint="Paste a GitHub issue URL to auto-fill title and description">
              <div style={{ position: "relative" }}>
                <svg style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)" }} width="16" height="16" viewBox="0 0 24 24" fill="var(--text-dim)">
                  <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.531 1.032 1.531 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2z" />
                </svg>
                <input
                  value={githubIssueUrl}
                  onChange={e => handleGithubIssueLink(e.target.value)}
                  placeholder="https://github.com/org/repo/issues/123"
                  className="control" style={{ paddingLeft: 38, paddingRight: githubIssueFetching ? 40 : 14 }}
                />
                {githubIssueFetching && (
                  <div style={{ position: "absolute", right: 12, top: "50%", transform: "translateY(-50%)", fontSize: 13, color: "var(--text-dim)" }}>…</div>
                )}
              </div>
              {githubIssueData && (
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 8, fontSize: 13, color: "var(--success)" }}>
                  <span>✓ Linked to</span>
                  <a href={githubIssueData.url} target="_blank" rel="noopener noreferrer"
                    style={{ color: "var(--success)", fontWeight: 600, textDecoration: "none" }}>
                    {githubIssueData.repo}#{githubIssueData.number}
                  </a>
                  <span style={{ color: "var(--text-dim)" }}>· title & description filled in</span>
                </div>
              )}
              {githubIssueError && (
                <div style={{ marginTop: 6, fontSize: 12, color: "var(--danger)" }}>{githubIssueError}</div>
              )}
            </Field>
          )}
          <Field label="Task Title" required hint="keep it small: one clear, bite-sized deliverable">
            <input value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. Fix broken footer layout on mobile" maxLength={200}
              className="control" />
            <div style={{ fontSize: 12, color: "var(--text-dim)", marginTop: 4, textAlign: "right" }}>{title.length}/200</div>
          </Field>
          <Field label="Task Topic" required>
              <Select label="Topic" value={topic} onChange={setTopic} options={TASK_TOPICS.map(t => ({ value: t, label: t }))} />
            </Field>
          <Field label="Description" required hint="scope it to a few hours–a couple of days of work">
            <textarea value={description} onChange={e => setDescription(e.target.value)}
              placeholder="Describe the task scope, deliverables, acceptance criteria, and any technical requirements. Given the bounty size, keep this to a single well-defined fix or improvement (e.g. 'make the dashboard page responsive on mobile') rather than an open-ended feature." rows={8}
              className="control" style={{ resize: "vertical", fontFamily: "inherit", lineHeight: 1.7, minHeight: 160 }} />
            {description.trim().length > MAX_DESCRIPTION_LENGTH * 0.8 && (
              <div style={{ marginTop: 6, fontSize: 12, color: descriptionTooLong ? "var(--danger)" : "var(--text-dim)", textAlign: "right" }}>
                {description.trim().length.toLocaleString()} / {MAX_DESCRIPTION_LENGTH.toLocaleString()}
                {descriptionTooLong && " — too long to save"}
              </div>
            )}
          </Field>
          <Field label="Tags" hint="Comma separated (helps contributors search and filter)">
            <input value={tags} onChange={e => setTags(e.target.value)} placeholder="e.g. React, Solidity, TypeScript"
              className="control" />
            {tags.trim() && (
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
                {tags.split(",").map(t => t.trim()).filter(Boolean).map(t => (
                  <span key={t} style={{ background: "var(--neutral-tint)", color: "var(--text-muted)", border: "1px solid var(--border)", borderRadius: 6, padding: "3px 10px", fontSize: 12 }}>{t}</span>
                ))}
              </div>
            )}
          </Field>
          <Field label="Attachments" hint="Up to 5 images, 4 MB each: screenshots, mockups, diagrams (PNG, JPG, GIF, WebP). Everyone who opens the task can see them.">
            <input ref={fileInputRef} type="file" multiple accept="image/png,image/jpeg,image/gif,image/webp" onChange={handleImageUpload} style={{ display: "none" }} />
            <div
              onClick={() => images.length < 5 && fileInputRef.current?.click()}
              className={images.length < 5 ? "border-hover" : undefined}
              style={{ border: "2px dashed var(--border)", borderRadius: 18, padding: "24px", textAlign: "center", cursor: images.length < 5 ? "pointer" : "default", transition: "border-color var(--duration-fast) ease", background: "var(--bg)" }}
            >
              <div style={{ display: "flex", justifyContent: "center", color: "var(--text-faint)", marginBottom: 8 }}><IconImage size={26} /></div>
              <div style={{ fontSize: 14, fontWeight: 600, color: "var(--text-muted)" }}>
                {images.length < 5 ? "Click to upload images" : "Maximum 5 images reached"}
              </div>
              <div style={{ fontSize: 12, color: "var(--text-dim)", marginTop: 4 }}>{images.length}/{MAX_TASK_IMAGES} added, uploaded when you post the task</div>
            </div>
            {imageError && <div style={{ color: "var(--danger)", fontSize: 13, marginTop: 8 }}>{imageError}</div>}
            {images.length > 0 && (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(120px, 1fr))", gap: 10, marginTop: 12 }}>
                {images.map((img, i) => (
                  <div key={i} style={{ position: "relative", borderRadius: 10, overflow: "hidden", border: "1px solid var(--border)", aspectRatio: "1" }}>
                    <img src={img.url} alt={img.name} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                    <button
                      type="button"
                      aria-label={`Remove ${img.name}`}
                      onClick={() => removeImage(i)}
                      className="btn-motion"
                      style={{ position: "absolute", top: 4, right: 4, width: 22, height: 22, borderRadius: "50%", background: "rgba(0,0,0,0.7)", border: "none", color: "var(--danger)", cursor: "pointer", fontSize: 14, display: "flex", alignItems: "center", justifyContent: "center", lineHeight: 1 }}>
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}
          </Field>
            </section>

            <section className="panel stack" style={{ gap: 20 }}>
              <h2 className="panel-title" style={{ marginBottom: 0 }}>Payment and timing</h2>
          <Field label="Payment Currency" required hint={fundingType === "grant" ? "Grant tasks pay out in MUSD from the patron pool" : undefined}>
              <div className="chips">
                {(["MUSD", "MEZO"] as Currency[]).map(c => (
                  <button key={c} type="button" aria-pressed={currency === c} disabled={fundingType === "grant" && c === "MEZO"} onClick={() => setCurrency(c)} className="chip">
                    {c}
                  </button>
                ))}
              </div>
            </Field>
          <Field label={fundingType === "self" ? `Bounty Amount (${currency})` : `Requested Amount (${currency})`} required>
            <div style={{ position: "relative" }}>
              <input type="number" value={amount} onChange={e => setAmount(e.target.value)} placeholder="e.g. 500" min="1"
                className="control" style={{ paddingRight: 64 }} />
              <span style={{ position: "absolute", right: 14, top: "50%", transform: "translateY(-50%)", fontSize: 13, fontWeight: 700, color: currency === "MUSD" ? "var(--success)" : "var(--secondary-light)" }}>{currency}</span>
            </div>
          </Field>
          {fundingType === "grant" && (
            <Field label="Why should this be grant-funded?" required hint="Explain the public good, ecosystem value, and why this can't be self-funded. Patrons use this to vote.">
              <textarea value={grantJustification} onChange={e => setGrantJustification(e.target.value)}
                placeholder="e.g. This open-source indexer would eliminate the need for every Mezo dApp to run its own node, saving the ecosystem $500–$2k/month per team..." rows={5}
                className="control" style={{ resize: "vertical", fontFamily: "inherit", lineHeight: 1.7 }} />
              <div style={{ fontSize: 12, color: grantJustification.length < 20 ? "var(--danger)" : "var(--text-dim)", marginTop: 4 }}>
                {grantJustification.length < 20 ? `${20 - grantJustification.length} more chars required` : "✓ Good"} · {grantJustification.length} chars
              </div>
            </Field>
          )}
          {taskKind === "development" && (
            <Field label="Experience Range" required>
              <div className="inset">
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 16, marginBottom: 16 }}>
                  {(["min", "max"] as const).map(bound => (
                    <div key={bound}>
                      <div style={{ fontSize: 12, fontWeight: 600, color: "var(--text-dim)", marginBottom: 8 }}>{bound === "min" ? "Minimum tier" : "Maximum tier"}</div>
                      <Select label={bound === "min" ? "Minimum tier" : "Maximum tier"} value={bound === "min" ? expMin : expMax} onChange={v => bound === "min" ? setExpMin(v) : setExpMax(v)}
                        options={TIERS.map(t => ({ value: t.id, label: t.label, hint: t.years, disabled: bound === "max" ? t.id < expMin : t.id > expMax }))} />
                    </div>
                  ))}
                </div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {TIERS.filter(t => t.id >= expMin && t.id <= expMax).map(t => (
                    <span key={t.id} style={{ background: t.bg, color: t.color, border: `1px solid ${t.color}30`, borderRadius: 6, padding: "3px 10px", fontSize: 12, fontWeight: 600 }}>{t.label}</span>
                  ))}
                </div>
              </div>
              {expMin > expMax && <div style={{ fontSize: 12, color: "var(--danger)", marginTop: 6 }}>Minimum must be ≤ maximum</div>}
            </Field>
          )}
          {taskKind === "community" && (
            <Field label="Number of Winners" required hint="Owner picks up to this many participants; payout splits evenly">
              <input type="number" value={maxWinners} onChange={e => setMaxWinners(Math.max(1, Math.min(20, Number(e.target.value) || 1)))} min={1} max={20}
                className="control" />
              {numAmount >= 1 && (
                <div style={{ fontSize: 12, color: "var(--text-dim)", marginTop: 8 }}>
                  Each winner receives roughly <strong style={{ color: "var(--success)" }}>{perWinnerAmt.toLocaleString(undefined, { maximumFractionDigits: 2 })} {currency}</strong> if all {maxWinners} slots are paid.
                </div>
              )}
            </Field>
          )}
          {fundingType === "self" && (
            <Field label="Deadline" required hint="Date the work must be completed by">
              <input
                type="date"
                value={deadline}
                onChange={e => setDeadline(e.target.value)}
                min={new Date(Date.now() + 86400000).toISOString().split("T")[0]}
                className="control" style={{ cursor: "pointer" }}
              />
            </Field>
          )}
          {fundingType === "grant" && (
            <Field label="Time to Complete (if approved)" required hint="Starts counting from approval, not from today: the 3-day patron vote happens first">
              <Select label="Time allowed for the work" value={workDurationDays} onChange={setWorkDurationDays} options={[7, 14, 30, 60, 90].map(d => ({ value: d, label: `${d} days` }))} />
            </Field>
          )}
            </section>
          </div>

          <div className="block-primary sticky-side" style={{ padding: 24 }}>
            <div style={{ fontSize: 13, color: "var(--text-dim)" }}>{fundingType === "self" ? "You lock" : "You request"}</div>
            <div style={{ fontSize: 40, fontWeight: 700, letterSpacing: "-0.03em", lineHeight: 1.15, overflowWrap: "anywhere" }}>
              {numAmount.toLocaleString()} <span style={{ fontSize: 18, fontWeight: 600 }}>{currency}</span>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 10, margin: "16px 0", paddingTop: 16, borderTop: "1px solid var(--border)" }}>
              <Row label={`Platform fee (${fee * 100}%)`} value={`−${feeAmt.toLocaleString(undefined, { maximumFractionDigits: 2 })} ${currency}`} />
              <Row label="Contributor receives" value={`${netAmt.toLocaleString(undefined, { maximumFractionDigits: 2 })} ${currency}`} bold />
            </div>
            <p style={{ fontSize: 13, color: "var(--text-muted)", lineHeight: 1.6, margin: "0 0 16px" }}>
              {taskKind === "community"
              ? <>Your wallet will be prompted to transfer <strong>{numAmount || "..."} {currency}</strong> into escrow via <code style={{ fontSize: 12 }}>createCommunityTask</code>. Anyone can join with a proof link; you'll pick up to {maxWinners} winners later via <code style={{ fontSize: 12 }}>selectWinners</code>, which pays everyone in one transaction.</>
              : fundingType === "self"
              ? <>Your wallet will be prompted to transfer <strong>{numAmount || "..."} {currency}</strong> into escrow via <code style={{ fontSize: 12 }}>createTask</code>. A post-condition asserts the exact amount leaving your account.</>
              : <>Clicking <strong style={{ color: "var(--text)" }}>Submit Grant Application</strong> calls <code style={{ fontSize: 12 }}>applyForGrant</code>. No {currency} leaves your wallet; community patrons vote on whether to fund from the grant pool.</>}
            </p>
            {submitError && (
              <div role="alert" style={{ fontSize: 13, color: "#B8253E", background: "#FFFFFF", borderRadius: 12, padding: "10px 14px", marginBottom: 12 }}>
                {submitError}
              </div>
            )}
            <button disabled={!valid || submitting} onClick={handleSubmit} className="btn-motion"
              style={{ width: "100%", background: valid ? "var(--coral)" : "rgba(23,23,23,0.12)", color: valid ? "var(--ink)" : "var(--text-dim)", fontWeight: 700, fontSize: 15, padding: "15px", borderRadius: 14, border: "none", cursor: valid ? "pointer" : "not-allowed", opacity: submitting ? 0.7 : 1 }}>
              {submitting ? "Submitting…" : taskKind === "community" ? `Lock ${numAmount || "..."} ${currency} & Open to Community` : fundingType === "self" ? `Lock ${numAmount || "..."} ${currency} & Post Task` : "Submit Grant Application"}
            </button>
          </div>
        </div>
      </div>
    </PageShell>
  );
}

// ─── Helpers ──────────────────────────────────────────────────────────────────


function Field({ label, required, hint, children }: { label: string; required?: boolean; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: 6, marginBottom: 8 }}>
        <label style={{ fontSize: 14, fontWeight: 600, color: "var(--text)" }}>{label}</label>
        {required && <span style={{ color: "var(--danger)", fontSize: 12 }}>*</span>}
        {hint && <span style={{ fontSize: 12, color: "var(--text-dim)" }}>· {hint}</span>}
      </div>
      {children}
    </div>
  );
}

function Row({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <div className="kv">
      <span>{label}</span>
      <span style={{ fontWeight: bold ? 700 : 600 }}>{value}</span>
    </div>
  );
}
