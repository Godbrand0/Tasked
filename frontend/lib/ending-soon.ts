"use client";

import { useEffect, useState } from "react";
import { isTaskEndingSoon } from "@/lib/ending-soon-rules";

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_TIMER_MS = 2_147_483_647;

export function useTaskEndingSoon(status: string, deadline: number | null | undefined): boolean {
  const [endingSoon, setEndingSoon] = useState(false);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;

    const refresh = () => {
      if (timer) clearTimeout(timer);

      const now = Date.now();
      setEndingSoon(isTaskEndingSoon(status, deadline, now));

      if (status !== "OPEN" || !deadline || deadline <= 0) return;
      const deadlineMs = deadline * 1000;
      const entersWindowAt = deadlineMs - DAY_MS;
      const nextChange = now < entersWindowAt ? entersWindowAt : now < deadlineMs ? deadlineMs : null;

      if (nextChange !== null) {
        // Wake just after the boundary so the strict < 24h rule is respected.
        timer = setTimeout(refresh, Math.min(nextChange - now + 25, MAX_TIMER_MS));
      }
    };

    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };

    refresh();
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refreshWhenVisible);

    return () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [status, deadline]);

  return endingSoon;
}
