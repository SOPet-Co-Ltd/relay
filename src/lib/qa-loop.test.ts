import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  canHandoffToQa,
  canTestTask,
} from "./permissions";
import {
  QaLoopError,
  assertCanClaimQaTask,
  assertCanHandoffToQa,
  assertCanRecordQaResult,
  assertQaHasTestCases,
  assertTaskNotLockedForDev,
  completedAtForQaResult,
  deriveQaTaskStatusFromChecks,
  isQaResult,
  isQaTaskBatchable,
  isTaskLockedForDev,
  normalizeTestCaseWorkLinks,
  workLinksFromBacklogOption,
  qaHandoffStatus,
  qaResultStatus,
  reopenAfterQaFail,
  resolveDevTaskTargetId,
  resolveQaCheckTarget,
} from "./qa-loop";
import {
  PullTaskError,
  canTransitionTask,
  resolvePullAction,
} from "./pull-task";
import type { AppRole } from "./types";

const ALL_ROLES: AppRole[] = [
  "MANAGEMENT",
  "QA",
  "DEVELOPER",
  "PM",
  "ADMIN",
];

const ctx = {
  ownerId: "dev1",
  userId: "dev1",
  projectStatus: "ACTIVE",
  sprintState: "ACTIVE",
};

describe("QA permissions (PMS-QA-002, PMS-QA-004)", () => {
  it("lets the owning developer or ADMIN hand off to QA", () => {
    assert.equal(canHandoffToQa("DEVELOPER", "dev1", "dev1"), true);
    assert.equal(canHandoffToQa("ADMIN", "dev1", "admin"), true);
    assert.equal(canHandoffToQa("DEVELOPER", "dev1", "dev2"), false);
    assert.equal(canHandoffToQa("QA", "dev1", "qa1"), false);
    assert.equal(canHandoffToQa("PM", "dev1", "pm1"), false);
    assert.equal(canHandoffToQa("MANAGEMENT", "dev1", "m1"), false);
  });

  it("lets only QA and ADMIN record a QA result", () => {
    assert.equal(canTestTask("QA"), true);
    assert.equal(canTestTask("ADMIN"), true);
    for (const role of ALL_ROLES.filter((r) => r !== "QA" && r !== "ADMIN")) {
      assert.equal(canTestTask(role), false, role);
    }
  });
});

describe("QA handoff (PMS-QA-002)", () => {
  it("moves IN_PROGRESS to IN_QA", () => {
    assert.equal(qaHandoffStatus("IN_PROGRESS"), "IN_QA");
    assert.equal(
      assertCanHandoffToQa({
        ...ctx,
        role: "DEVELOPER",
        from: "IN_PROGRESS",
      }),
      "IN_QA",
    );
  });

  it("rejects handoff from any status other than IN_PROGRESS", () => {
    for (const from of [
      "TODO",
      "IN_QA",
      "FAILED_QA",
      "DONE",
      "CANCELLED",
    ] as const) {
      assert.throws(() => qaHandoffStatus(from), QaLoopError, from);
    }
  });

  it("blocks a non-owner developer from handing off", () => {
    assert.throws(
      () =>
        assertCanHandoffToQa({
          ...ctx,
          role: "DEVELOPER",
          userId: "dev2",
          from: "IN_PROGRESS",
        }),
      (error: unknown) => {
        assert.ok(error instanceof QaLoopError);
        assert.match(error.message, /permission to hand off to QA/i);
        return true;
      },
    );
  });

  it("blocks QA from handing off", () => {
    assert.throws(
      () =>
        assertCanHandoffToQa({
          ...ctx,
          role: "QA",
          userId: "qa1",
          from: "IN_PROGRESS",
        }),
      QaLoopError,
    );
  });
});

describe("QA result transitions (PMS-QA-004, PMS-QA-005, PMS-TSK-004–005)", () => {
  it("accepts pass and fail", () => {
    assert.equal(isQaResult("pass"), true);
    assert.equal(isQaResult("fail"), true);
    assert.equal(isQaResult("DONE"), false);
  });

  it("maps pass to DONE and fail to FAILED_QA", () => {
    assert.equal(qaResultStatus("pass"), "DONE");
    assert.equal(qaResultStatus("fail"), "FAILED_QA");
  });

  it("lets QA pass from IN_QA to DONE with a completion date", () => {
    const now = new Date("2026-12-23T04:00:00.000Z");
    assert.equal(
      assertCanRecordQaResult({
        ...ctx,
        role: "QA",
        from: "IN_QA",
        result: "pass",
      }),
      "DONE",
    );
    assert.equal(
      completedAtForQaResult("pass", now)?.toISOString(),
      now.toISOString(),
    );
  });

  it("requires at least one test case for QA tasks and targets sourceTaskId on resend", () => {
    assert.throws(() => assertQaHasTestCases("QA", 0), QaLoopError);
    assert.doesNotThrow(() => assertQaHasTestCases("QA", 1));
    assert.doesNotThrow(() => assertQaHasTestCases("DEV", 0));
    assert.doesNotThrow(() => assertQaHasTestCases("PM", 0));
    assert.equal(resolveDevTaskTargetId("dev_exact", "dev_latest"), "dev_exact");
    assert.equal(resolveDevTaskTargetId(null, "dev_latest"), "dev_latest");
    assert.equal(resolveDevTaskTargetId(null, null), null);
  });

  it("lets QA fail from IN_QA to FAILED_QA without a completion date", () => {
    const now = new Date("2026-12-23T04:00:00.000Z");
    assert.equal(
      assertCanRecordQaResult({
        ...ctx,
        role: "QA",
        from: "IN_QA",
        result: "fail",
      }),
      "FAILED_QA",
    );
    assert.equal(completedAtForQaResult("fail", now), null);
  });

  it("lets ADMIN record pass and fail", () => {
    assert.equal(
      assertCanRecordQaResult({
        ...ctx,
        role: "ADMIN",
        from: "IN_QA",
        result: "pass",
      }),
      "DONE",
    );
    assert.equal(
      assertCanRecordQaResult({
        ...ctx,
        role: "ADMIN",
        from: "IN_QA",
        result: "fail",
      }),
      "FAILED_QA",
    );
  });

  it("blocks the developer from recording a QA result", () => {
    assert.throws(
      () =>
        assertCanRecordQaResult({
          ...ctx,
          role: "DEVELOPER",
          from: "IN_QA",
          result: "pass",
        }),
      (error: unknown) => {
        assert.ok(error instanceof QaLoopError);
        assert.match(error.message, /permission to record a QA result/i);
        return true;
      },
    );
  });

  it("lets QA record a result on their in-progress task", () => {
    assert.equal(
      assertCanRecordQaResult({
        ...ctx,
        role: "QA",
        from: "IN_PROGRESS",
        result: "pass",
      }),
      "DONE",
    );
  });

  it("rejects a result when the task is not in QA or in progress", () => {
    assert.throws(
      () =>
        assertCanRecordQaResult({
          ...ctx,
          role: "QA",
          from: "TODO",
          result: "fail",
        }),
      QaLoopError,
    );
  });

  it("blocks results on an archived project or inactive sprint", () => {
    assert.throws(
      () =>
        assertCanRecordQaResult({
          ...ctx,
          role: "QA",
          from: "IN_QA",
          result: "pass",
          projectStatus: "ARCHIVED",
        }),
      QaLoopError,
    );
    assert.throws(
      () =>
        assertCanRecordQaResult({
          ...ctx,
          role: "QA",
          from: "IN_QA",
          result: "fail",
          sprintState: "CLOSED",
        }),
      QaLoopError,
    );
  });
});

describe("fail returns the task to IN_PROGRESS (PMS-QA-005, PMS-TSK-004)", () => {
  it("keeps the Phase 5 FAILED_QA → IN_PROGRESS re-pull on the same row", () => {
    assert.equal(canTransitionTask("FAILED_QA", "IN_PROGRESS"), true);
    assert.deepEqual(reopenAfterQaFail("task_fail"), {
      action: "reopen",
      taskId: "task_fail",
    });
    assert.deepEqual(
      resolvePullAction({ id: "task_fail", status: "FAILED_QA" }),
      { action: "reopen", taskId: "task_fail" },
    );
  });

  it("does not create a second task while FAILED_QA is still active", () => {
    assert.throws(
      () => resolvePullAction({ id: "task_fail", status: "IN_QA" }),
      PullTaskError,
    );
  });
});

describe("test-case work links (PMS-QA-003)", () => {
  it("keeps issueId, taskId, and backlogItemId independently", () => {
    assert.deepEqual(
      normalizeTestCaseWorkLinks({
        issueId: "iss_1",
        taskId: "task_1",
        backlogItemId: "bli_1",
      }),
      { issueId: "iss_1", taskId: "task_1", backlogItemId: "bli_1" },
    );
  });

  it("fills backlogItemId from the task when only taskId is set", () => {
    assert.deepEqual(
      normalizeTestCaseWorkLinks({ taskId: "task_1" }, "bli_from_task"),
      {
        issueId: undefined,
        taskId: "task_1",
        backlogItemId: "bli_from_task",
      },
    );
  });

  it("allows a backlog-only link without a task", () => {
    assert.deepEqual(
      normalizeTestCaseWorkLinks({
        issueId: null,
        taskId: null,
        backlogItemId: "bli_1",
      }),
      { issueId: null, taskId: null, backlogItemId: "bli_1" },
    );
  });

  it("maps a search pick onto backlogItemId (and issueId when migrated)", () => {
    assert.deepEqual(workLinksFromBacklogOption(null), {
      backlogItemId: null,
      issueId: null,
    });
    assert.deepEqual(
      workLinksFromBacklogOption({ id: "bli_new", issueId: null }),
      { backlogItemId: "bli_new", issueId: null },
    );
    assert.deepEqual(
      workLinksFromBacklogOption({ id: "bli_bug", issueId: "iss_1" }),
      { backlogItemId: "bli_bug", issueId: "iss_1" },
    );
  });
});

describe("Ready to SIT claim gate and EVALUATING lock", () => {
  it("blocks claiming a QA task before Ready to SIT (IN_QA)", () => {
    assert.doesNotThrow(() =>
      assertCanClaimQaTask({ taskStatus: "IN_QA", sourceTaskStatus: "IN_QA" }),
    );
    assert.doesNotThrow(() =>
      assertCanClaimQaTask({ taskStatus: "IN_QA", sourceTaskStatus: null }),
    );
    assert.throws(
      () => assertCanClaimQaTask({ taskStatus: "DEPLOY_UAT_PENDING" }),
      QaLoopError,
    );
    assert.throws(
      () =>
        assertCanClaimQaTask({
          taskStatus: "IN_QA",
          sourceTaskStatus: "DEPLOY_UAT_PENDING",
        }),
      QaLoopError,
    );
    assert.throws(
      () =>
        assertCanClaimQaTask({
          taskStatus: "IN_QA",
          sourceTaskStatus: "IN_PROGRESS",
        }),
      QaLoopError,
    );
  });

  it("locks developer edits while in EVALUATING unless admin override is allowed", () => {
    assert.equal(isTaskLockedForDev({ status: "EVALUATING" }), true);
    assert.equal(isTaskLockedForDev({ status: "IN_QA" }), false);
    assert.throws(
      () => assertTaskNotLockedForDev({ status: "EVALUATING" }),
      QaLoopError,
    );
    assert.doesNotThrow(() =>
      assertTaskNotLockedForDev({ status: "EVALUATING", allowOverride: true }),
    );
  });

  it("allows QA pass/fail directly from EVALUATING", () => {
    assert.equal(
      assertCanRecordQaResult({
        role: "QA",
        from: "EVALUATING",
        result: "pass",
        projectStatus: "ACTIVE",
        sprintState: "ACTIVE",
      }),
      "DONE",
    );
    assert.equal(
      assertCanRecordQaResult({
        role: "QA",
        from: "EVALUATING",
        result: "fail",
        projectStatus: "ACTIVE",
        sprintState: "ACTIVE",
      }),
      "FAILED_QA",
    );
  });
});

describe("batched QA check helpers", () => {
  it("allows batching only into unclaimed QA tasks in IN_QA", () => {
    assert.equal(
      isQaTaskBatchable({ kind: "QA", status: "IN_QA", ownerId: null }),
      true,
    );
    assert.equal(
      isQaTaskBatchable({ kind: "QA", status: "IN_QA", ownerId: "qa-1" }),
      false,
    );
    assert.equal(
      isQaTaskBatchable({ kind: "QA", status: "EVALUATING", ownerId: "qa-1" }),
      false,
    );
    assert.equal(
      isQaTaskBatchable({ kind: "QA", status: "EVALUATING", ownerId: null }),
      false,
    );
    assert.equal(
      isQaTaskBatchable({ kind: "DEV", status: "IN_QA", ownerId: null }),
      false,
    );
  });

  it("derives parent QA task status only after all check items are decided", () => {
    assert.equal(deriveQaTaskStatusFromChecks([]), null);
    assert.equal(deriveQaTaskStatusFromChecks(["PENDING"]), null);
    assert.equal(deriveQaTaskStatusFromChecks(["PASSED", "EVALUATING"]), null);
    assert.equal(deriveQaTaskStatusFromChecks(["FAILED", "PENDING"]), null);
    assert.equal(deriveQaTaskStatusFromChecks(["PASSED", "PASSED"]), "DONE");
    assert.equal(
      deriveQaTaskStatusFromChecks(["PASSED", "FAILED"]),
      "FAILED_QA",
    );
  });

  it("resolves target DEV task safely for single, multi, and legacy check lists", () => {
    assert.equal(
      resolveQaCheckTarget({
        checkItems: [],
        fallbackSourceTaskId: "dev-legacy",
      }),
      "dev-legacy",
    );
    assert.equal(
      resolveQaCheckTarget({
        checkItems: [{ devTaskId: "dev-1", status: "EVALUATING" }],
      }),
      "dev-1",
    );
    assert.equal(
      resolveQaCheckTarget({
        targetDevTaskId: "dev-2",
        checkItems: [
          { devTaskId: "dev-1", status: "EVALUATING" },
          { devTaskId: "dev-2", status: "EVALUATING" },
        ],
      }),
      "dev-2",
    );
    assert.throws(
      () =>
        resolveQaCheckTarget({
          checkItems: [
            { devTaskId: "dev-1", status: "EVALUATING" },
            { devTaskId: "dev-2", status: "EVALUATING" },
          ],
        }),
      /Select a specific task/,
    );
    assert.throws(
      () =>
        resolveQaCheckTarget({
          targetDevTaskId: "dev-1",
          checkItems: [
            { devTaskId: "dev-1", status: "PASSED" },
            { devTaskId: "dev-2", status: "EVALUATING" },
          ],
        }),
      /already been reviewed/,
    );
    assert.throws(
      () =>
        resolveQaCheckTarget({
          targetDevTaskId: "dev-unknown",
          checkItems: [{ devTaskId: "dev-1", status: "EVALUATING" }],
        }),
      /not part of this QA task/,
    );
  });

  it("blocks claiming a QA batch unless every check item dev task is in IN_QA", () => {
    assert.doesNotThrow(() =>
      assertCanClaimQaTask({
        taskStatus: "IN_QA",
        checkItemDevStatuses: ["IN_QA", "IN_QA"],
      }),
    );
    assert.throws(
      () =>
        assertCanClaimQaTask({
          taskStatus: "IN_QA",
          checkItemDevStatuses: ["IN_QA", "IN_PROGRESS"],
        }),
      /Related task must be in Ready to SIT/,
    );
  });
});
