import PageShell from "./PageShell";

/** Layout for the text pages: title, a contents column on wide screens, then the text. */
export default function DocPage({ title, lead, contents, children }: {
  title: string;
  lead: React.ReactNode;
  contents: { id: string; title: string }[];
  children: React.ReactNode;
}) {
  return (
    <PageShell>
      <div className="page">
        <h1 className="page-title">{title}</h1>
        <p className="page-lead">{lead}</p>
        <div className="doc-columns">
          <nav className="doc-nav" aria-label="Contents">
            {contents.map((c) => <a key={c.id} href={`#${c.id}`}>{c.title}</a>)}
          </nav>
          <div style={{ minWidth: 0 }}>{children}</div>
        </div>
      </div>
    </PageShell>
  );
}

export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-");
