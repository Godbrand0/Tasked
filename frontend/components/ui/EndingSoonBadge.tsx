"use client";

import { IconHourglass } from "@/components/icons";
import { useEndingSoon } from "@/lib/ending-soon";

/**
 * "Ending soon" marker for tasks that stop taking entries within 24 hours.
 * Renders nothing outside that window and toggles itself live (see
 * useEndingSoon). Uses the warning token plus an icon and text, so it never
 * relies on colour alone.
 */
export default function EndingSoonBadge({
  status,
  deadline,
  size = "md",
}: {
  status: string;
  deadline: number | null | undefined;
  /** "sm" for task cards, "md" for the task page. */
  size?: "sm" | "md";
}) {
  const endingSoon = useEndingSoon(status, deadline);
  if (!endingSoon) return null;

  const sm = size === "sm";
  return (
    <span
      className="ending-soon-badge"
      title="Entries close in under 24 hours"
      style={{
        background: "color-mix(in srgb, var(--warning) 12%, transparent)",
        color: "var(--warning)",
        border: "1px solid color-mix(in srgb, var(--warning) 32%, transparent)",
        borderRadius: "var(--radius-sm)",
        padding: sm ? "2px 8px" : "3px 10px",
        fontSize: sm ? 11 : 12,
        fontWeight: 700,
        letterSpacing: "0.01em",
        lineHeight: 1.4,
        whiteSpace: "nowrap",
        flexShrink: 0,
        display: "inline-flex",
        alignItems: "center",
        gap: sm ? 4 : 5,
      }}
    >
      <span className="ending-soon-icon" aria-hidden="true" style={{ display: "inline-flex" }}>
        <IconHourglass size={sm ? 11 : 12} />
      </span>
      Ending soon
    </span>
  );
}
