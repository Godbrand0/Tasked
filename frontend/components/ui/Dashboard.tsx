import Link from "next/link";
import Avatar from "./Avatar";
import { StatusBadge } from "./Badge";

/** Tinted header block: who you are, what you can do next, and your numbers. */
export function DashHero({ avatar, avatarAlt, eyebrow, title, badges, actions, stats }: {
  avatar?: string;
  avatarAlt: string;
  eyebrow?: React.ReactNode;
  title: React.ReactNode;
  badges?: React.ReactNode;
  actions: { href: string; label: string }[];
  stats: { label: string; value: React.ReactNode }[];
}) {
  return (
    <div className="block-primary dash-hero">
      <div className="dash-id">
        <div style={{ display: "flex", alignItems: "center", gap: 16, minWidth: 0 }}>
          <Avatar src={avatar} alt={avatarAlt} size={56} fontSize={20} gradient="linear-gradient(135deg, #FF004D, #5546FF)" />
          <div style={{ minWidth: 0 }}>
            {eyebrow && <div style={{ fontSize: 13, color: "var(--text-dim)" }}>{eyebrow}</div>}
            <h1>{title}</h1>
            {badges && <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 8 }}>{badges}</div>}
          </div>
        </div>
        <div className="dash-actions">
          {actions.map(a => <Link key={a.href} href={a.href} className="btn-motion">{a.label}</Link>)}
        </div>
      </div>
      <dl className="dash-stats">
        {stats.map(s => (
          <div key={s.label}>
            <dt>{s.label}</dt>
            <dd>{s.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** A badge that reads on the tinted block, where the tinted Badge colours would not. */
export function HeroBadge({ children }: { children: React.ReactNode }) {
  return <span style={{ padding: "3px 12px", borderRadius: 99, background: "rgba(255,255,255,0.65)", fontSize: 12, fontWeight: 600 }}>{children}</span>;
}

export function Panel({ title, aside, className, children }: { title?: string; aside?: React.ReactNode; className?: string; children: React.ReactNode }) {
  return (
    <section className={className ? `panel ${className}` : "panel"}>
      {title && (
        <div className="panel-head">
          <h2 className="panel-title">{title}</h2>
          {aside && <div style={{ fontSize: 13, color: "var(--text-dim)" }}>{aside}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export function TaskRow({ task, sub, action }: {
  task: { id: number; title: string; status: string };
  sub: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="row">
      <Link href={`/tasks/${task.id}`} className="row-main">
        <div className="row-title">{task.title}</div>
        <div className="row-sub">{sub}</div>
      </Link>
      <div className="row-end">
        <StatusBadge status={task.status} />
        {action}
      </div>
    </div>
  );
}

/** Full-page message: sign-in gates and "done" screens. */
export function Notice({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <div className="page">
      <div className="panel" style={{ textAlign: "center", padding: "clamp(48px, 12vh, 140px) 28px", display: "grid", justifyItems: "center" }}>
        <div style={{ display: "flex", justifyContent: "center", color: "var(--primary)", marginBottom: 16 }}>{icon}</div>
        <h1 style={{ margin: "0 0 12px", fontSize: 28, fontWeight: 600, letterSpacing: "-0.02em", color: "var(--text)" }}>{title}</h1>
        {children}
      </div>
    </div>
  );
}
