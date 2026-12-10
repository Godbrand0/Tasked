"use client";

import { useEffect, useState } from "react";

/** How close to the deadline a task counts as "ending soon". */
export const ENDING_SOON_WINDOW_MS = 24 * 60 * 60 * 1000;

// setTimeout overflows above 2^31 - 1 ms (~24.8 days) and fires at once.
const MAX_TIMEOUT_MS = 2_147_483_647;

/**
 * True while a task is still taking entries and closes within 24 hours:
 * status OPEN, a real deadline (grant tasks in their vote have none), the
 * deadline still in the future, and under 24 hours away.
 *
 * `deadline` is unix seconds, matching the on-chain field.
 */
export function isEndingSoon(status: string, deadline: number | null | undefined, nowMs: number): boolean {
  if (status !== "OPEN" || !deadline || deadline <= 0) return false;
  const remaining = deadline * 1000 - nowMs;
  return remaining > 0 && remaining < ENDING_SOON_WINDOW_MS;
}

/**
 * The next moment `isEndingSoon` can flip for this task, or null if it never
 * will again (wrong status, no deadline, or already past the deadline).
 */
function nextBoundaryMs(status: string, deadline: number | null | undefined, nowMs: number): number | null {
  if (status !== "OPEN" || !deadline || deadline <= 0) return null;
  const deadlineMs = deadline * 1000;
  const windowStart = deadlineMs - ENDING_SOON_WINDOW_MS;
  if (nowMs < windowStart) return windowStart; // badge turns on here
  if (nowMs < deadlineMs) return deadlineMs; // badge turns off here
  return null;
}

/**
 * Live version of `isEndingSoon`. Instead of polling, it sets one timer for
 * the exact moment the answer changes (entering the 24-hour window, then the
 * deadline itself), so a card that crosses the mark while the page is open
 * updates without a reload. It also re-checks when the tab becomes visible
 * again, because browsers throttle timers in background tabs and a laptop
 * may have slept through the boundary.
 *
 * Returns false during server render and the first client render, so SSR
 * and hydration agree; the real value appears right after mount.
 */
export function useEndingSoon(status: string, deadline: number | null | undefined): boolean {
  const [endingSoon, setEndingSoon] = useState(false);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;

    const evaluate = () => {
      if (timer) clearTimeout(timer);
      const now = Date.now();
      setEndingSoon(isEndingSoon(status, deadline, now));
      const boundary = nextBoundaryMs(status, deadline, now);
      if (boundary !== null) {
        // +50ms so we land just after the boundary, not a hair before it.
        timer = setTimeout(evaluate, Math.min(boundary - now + 50, MAX_TIMEOUT_MS));
      }
    };

    const onVisible = () => {
      if (document.visibilityState === "visible") evaluate();
    };

    evaluate();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", evaluate);
    return () => {
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", evaluate);
    };
  }, [status, deadline]);

  return endingSoon;
}
