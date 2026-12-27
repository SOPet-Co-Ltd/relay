import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { summarizeBacklogTaskEffort } from "./backlog-effort";

describe("summarizeBacklogTaskEffort", () => {
  it("returns zeros when there are no tasks", () => {
    assert.deepEqual(summarizeBacklogTaskEffort([]), {
      devMinutes: 0,
      qaMinutes: 0,
      otherMinutes: 0,
      totalMinutes: 0,
      totalHours: 0,
      loggedTaskCount: 0,
    });
  });

  it("sums dev, qa, and fallback effort across non-cancelled tasks", () => {
    const summary = summarizeBacklogTaskEffort([
      { status: "DONE", developerEffort: 90, qaEffort: 30, effort: 30 },
      { status: "IN_PROGRESS", developerEffort: 60, qaEffort: null, effort: 60 },
      { status: "TODO", developerEffort: null, qaEffort: null, effort: 45 },
      { status: "CANCELLED", developerEffort: 120, qaEffort: 60, effort: 180 },
      { status: "TODO", developerEffort: null, qaEffort: null, effort: null },
    ]);

    assert.equal(summary.devMinutes, 150);
    assert.equal(summary.qaMinutes, 30);
    assert.equal(summary.otherMinutes, 45);
    assert.equal(summary.totalMinutes, 225);
    assert.equal(summary.totalHours, 3.8);
    assert.equal(summary.loggedTaskCount, 3);
  });
});
