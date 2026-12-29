import Navbar from "@/components/Navbar";

// Outer app-page wrapper: full-height background + Navbar. Doesn't force a
// max-width container since pages differ on whether they need one wide
// content column (Container below) or several full-bleed bands each with
// their own inner container (see app/tasks/page.tsx).
export default function PageShell({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ minHeight: "100vh", background: "var(--bg)" }}>
      <Navbar />
      {children}
    </div>
  );
}

export function Container({ children, style }: {
  children: React.ReactNode;
  /** Ignored: pages run edge to edge. */
  maxWidth?: number;
  style?: React.CSSProperties;
}) {
  return <div className="page-container" style={{ ...style, maxWidth: "none", paddingLeft: "var(--gutter)", paddingRight: "var(--gutter)" }}>{children}</div>;
}
