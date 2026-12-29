import Link from "next/link";
import { Task } from "@/lib/mock";
import { formatMUSD } from "@/lib/constants";
import { Badge, TierRangeBadge, StatusBadge } from "./Badge";
import Avatar from "./Avatar";
import Countdown from "./Countdown";
import EndingSoonBadge from "./EndingSoonBadge";
import { IconMegaphone } from "@/components/icons";
import ShareButton from "@/components/ui/ShareButton";
import { absoluteUrl } from "@/lib/url";

const TERMINAL_STATUSES = ["FUNDS_RELEASED", "CANCELLED", "GRANT_REJECTED"];

export default function TaskCard({ task, creatorAvatarUrl, reserveActionSpace = false }: { task: Task; creatorAvatarUrl?: string; reserveActionSpace?: boolean }) {
  const community = task.kind === "community";
  const count = community
    ? { n: task.submissionCount ?? task.submissions?.length ?? 0, noun: "participant" }
    : task.applicantCount !== undefined
    ? { n: task.applicantCount, noun: "applicant" }
    : null;
  const showCountdown = !TERMINAL_STATUSES.includes(task.status);

  return (
    <Link href={`/tasks/${task.id}`} style={{ textDecoration: "none", display: "block", height: "100%" }}>
      <div className="card-hover bounty-tile" data-kind={task.kind} style={{ border: "1px solid transparent" }}>
        <div className="bounty-head">
          <h3>{task.title}</h3>
          <span className="bounty-pay">{formatMUSD(task.amount)} {task.token}</span>
        </div>

        <p style={{ fontSize: 14, color: "var(--text-dim)", margin: 0, lineHeight: 1.6, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
          {task.description}
        </p>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <StatusBadge status={task.status} />
          <EndingSoonBadge status={task.status} deadline={task.deadline} />
          {community
            ? <Badge color="gray"><IconMegaphone size={12} /> Community · up to {task.maxWinners ?? 1} winner{(task.maxWinners ?? 1) !== 1 ? "s" : ""}</Badge>
            : <TierRangeBadge min={task.experienceMin} max={task.experienceMax} />}
          {task.fundingType === "grant" && <Badge color="purple">Grant</Badge>}
          {task.tags?.slice(0, 2).map((tag) => <Badge key={tag} color="gray">{tag}</Badge>)}
        </div>

        <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "8px 14px", marginTop: "auto", fontSize: 13, color: "var(--text-dim)", paddingRight: reserveActionSpace ? 110 : 0 }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            <Avatar src={creatorAvatarUrl} alt={task.creatorUsername} size={24} fontSize={10} gradient="linear-gradient(135deg, var(--primary), var(--secondary))" />
            {task.creatorUsername}
          </span>
          {showCountdown && <Countdown deadline={task.deadline} compact style={{ fontWeight: 600 }} />}
          {count && <span style={{ whiteSpace: "nowrap" }}>{count.n} {count.noun}{count.n !== 1 ? "s" : ""}</span>}
          <ShareButton
            variant="icon"
            url={absoluteUrl(`/tasks/${task.id}`)}
            title={`${task.title} — ${formatMUSD(task.amount)} ${task.token} bounty on Taskify`}
          />
        </div>
      </div>
    </Link>
  );
}
