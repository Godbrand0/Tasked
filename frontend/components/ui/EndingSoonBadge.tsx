"use client";

import { IconHourglass } from "@/components/icons";
import { useTaskEndingSoon } from "@/lib/ending-soon";

export default function EndingSoonBadge({
  status,
  deadline,
}: {
  status: string;
  deadline: number | null | undefined;
}) {
  const endingSoon = useTaskEndingSoon(status, deadline);
  if (!endingSoon) return null;
  const closesAt = new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date((deadline as number) * 1000));

  return (
    <span
      role="status"
      aria-label="Ending soon"
      title={`Entries close ${closesAt}`}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 4,
        flex: "0 0 auto",
        whiteSpace: "nowrap",
        padding: "2px 7px",
        borderRadius: "var(--radius-sm)",
        border: "1px solid color-mix(in srgb, var(--warning) 32%, transparent)",
        background: "color-mix(in srgb, var(--warning) 10%, transparent)",
        color: "var(--warning)",
        fontSize: 11,
        fontWeight: 700,
        lineHeight: 1.4,
      }}
    >
      <IconHourglass size={12} />
      Ending soon
    </span>
  );
}
