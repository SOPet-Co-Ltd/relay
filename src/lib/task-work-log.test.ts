import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  computeTaskEffortFromWorkLogs,
  isQaWorkLogEntry,
  nextWorkLogRound,
  summarizeWorkLogs,
} from "./task-work-log";

describe("task work log helpers", () => {
  it("increments round numbers sequentially", () => {
    assert.equal(nextWorkLogRound(0), 1);
    assert.equal(nextWorkLogRound(1), 2);
    assert.equal(nextWorkLogRound(4), 5);
  });

  it("accumulates dev, qa, and pm effort across multiple rounds without overwriting", () => {
    const summary = summarizeWorkLogs([
      { role: "DEVELOPER", action: "DEV_HANDOFF", effortMinutes: 45 },
      { role: "QA", action: "QA_RESEND_TO_DEV", effortMinutes: 20 },
      { role: "DEVELOPER", action: "DEV_HANDOFF", effortMinutes: 30 },
      { role: "QA", action: "QA_PASS", effortMinutes: 15 },
      { role: "PM", action: "LOG_EFFORT", effortMinutes: 10 },
    ]);
    assert.equal(summary.rounds, 5);
    assert.equal(summary.devMinutes, 75);
    assert.equal(summary.qaMinutes, 35);
    assert.equal(summary.pmMinutes, 10);
    assert.equal(summary.totalMinutes, 120);
  });

  it("classifies QA and DEV work log entries accurately", () => {
    assert.equal(isQaWorkLogEntry({ action: "QA_PASS", role: "QA" }), true);
    assert.equal(isQaWorkLogEntry({ action: "QA_FAIL", role: "ADMIN" }), true);
    assert.equal(
      isQaWorkLogEntry({ action: "QA_RESEND_TO_DEV", role: "QA" }),
      true,
    );
    assert.equal(
      isQaWorkLogEntry({ action: "DEV_HANDOFF", role: "DEVELOPER" }),
      false,
    );
    assert.equal(
      isQaWorkLogEntry({ action: "DEV_COMPLETE", role: "QA" }),
      false,
    );
    assert.equal(
      isQaWorkLogEntry({ action: "LOG_EFFORT", role: "QA" }, "DEV"),
      true,
    );
    assert.equal(
      isQaWorkLogEntry({ action: "LOG_EFFORT", role: "DEVELOPER" }, "QA"),
      true,
    );
    assert.equal(
      isQaWorkLogEntry({ action: "LOG_EFFORT", role: "DEVELOPER" }, "DEV"),
      false,
    );
  });

  it("recomputes task effort totals from work logs without clobbering the other bucket", () => {
    assert.deepEqual(
      computeTaskEffortFromWorkLogs("DEV", [
        { role: "DEVELOPER", action: "DEV_HANDOFF", effortMinutes: 40 },
      ]),
      { developerEffort: 40, qaEffort: undefined, effort: 40 },
    );

    assert.deepEqual(
      computeTaskEffortFromWorkLogs("QA", [
        { role: "QA", action: "QA_PASS", effortMinutes: 25 },
      ]),
      { developerEffort: undefined, qaEffort: 25, effort: 25 },
    );

    assert.deepEqual(
      computeTaskEffortFromWorkLogs("DEV", [
        { role: "DEVELOPER", action: "DEV_HANDOFF", effortMinutes: 45 },
        { role: "DEVELOPER", action: "DEV_COMPLETE", effortMinutes: 15 },
      ]),
      { developerEffort: 60, qaEffort: undefined, effort: 60 },
    );

    assert.deepEqual(
      computeTaskEffortFromWorkLogs("DEV", [
        { role: "DEVELOPER", action: "DEV_HANDOFF", effortMinutes: 50 },
        { role: "QA", action: "QA_PASS", effortMinutes: 20 },
      ]),
      { developerEffort: 50, qaEffort: 20, effort: 50 },
    );
  });
});
