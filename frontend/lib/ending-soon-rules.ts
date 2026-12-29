const ENDING_SOON_MS = 24 * 60 * 60 * 1000;

/** Returns whether an open task's future deadline is strictly under 24 hours away. */
export function isTaskEndingSoon(
  status: string,
  deadline: number | null | undefined,
  nowMs: number,
): boolean {
  if (status !== "OPEN" || !deadline || deadline <= 0) return false;

  const remainingMs = deadline * 1000 - nowMs;
  return remainingMs > 0 && remainingMs < ENDING_SOON_MS;
}
