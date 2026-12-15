import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isTaskEndingSoon } from "./ending-soon-rules";

const NOW_MS = Date.UTC(2026, 11, 14, 12);
const deadlineAfter = (hours: number) => (NOW_MS + hours * 60 * 60 * 1000) / 1000;

describe("isTaskEndingSoon", () => {
  it("returns true with 23 hours remaining on an open task", () => {
    assert.equal(isTaskEndingSoon("OPEN", deadlineAfter(23), NOW_MS), true);
  });

  it("returns false with 25 hours remaining", () => {
    assert.equal(isTaskEndingSoon("OPEN", deadlineAfter(25), NOW_MS), false);
  });

  it("returns false exactly 24 hours before the deadline", () => {
    assert.equal(isTaskEndingSoon("OPEN", deadlineAfter(24), NOW_MS), false);
  });

  it("returns false at the deadline boundary", () => {
    assert.equal(isTaskEndingSoon("OPEN", deadlineAfter(0), NOW_MS), false);
  });

  it("returns false after the deadline", () => {
    assert.equal(isTaskEndingSoon("OPEN", deadlineAfter(-1), NOW_MS), false);
  });

  it("returns false for a closed task even when its deadline is near", () => {
    assert.equal(isTaskEndingSoon("FUNDS_RELEASED", deadlineAfter(2), NOW_MS), false);
    assert.equal(isTaskEndingSoon("CANCELLED", deadlineAfter(2), NOW_MS), false);
    assert.equal(isTaskEndingSoon("SUBMITTED", deadlineAfter(2), NOW_MS), false);
  });

  it("returns false when a task has no deadline", () => {
    assert.equal(isTaskEndingSoon("OPEN", 0, NOW_MS), false);
    assert.equal(isTaskEndingSoon("OPEN", null, NOW_MS), false);
  });
});
