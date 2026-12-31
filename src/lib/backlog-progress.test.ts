import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  backlogPlanningState,
  countPlannedTasks,
  effectiveBacklogTaskStatuses,
  isParentWorkDone,
  isSprintPlanningCandidate,
  sprintScopedTaskStatuses,
} from "./backlog-progress";

describe("parent work done from child tasks", () => {
  it("is done when at least one task is DONE and none are active", () => {
    assert.equal(isParentWorkDone(["DONE"]), true);
    assert.equal(isParentWorkDone(["DONE", "CANCELLED"]), true);
    assert.equal(isParentWorkDone(["DONE", "DONE"]), true);
  });

  it("is unfinished with no tasks, only cancelled tasks, or any active task", () => {
    assert.equal(isParentWorkDone([]), false);
    assert.equal(isParentWorkDone(["CANCELLED"]), false);
    assert.equal(isParentWorkDone(["DONE", "IN_PROGRESS"]), false);
    assert.equal(isParentWorkDone(["IN_QA"]), false);
    assert.equal(isParentWorkDone(["FAILED_QA"]), false);
    assert.equal(isParentWorkDone(["TODO"]), false);
  });

  it("ignores FAILED_QA tasks superseded by a follow-up fix task", () => {
    const statuses = effectiveBacklogTaskStatuses([
      { id: "dev_1", status: "FAILED_QA" },
      { id: "qa_1", status: "FAILED_QA", sourceTaskId: "dev_1" },
      { id: "dev_2", status: "DONE", sourceTaskId: "qa_1" },
      { id: "qa_2", status: "DONE", sourceTaskId: "dev_2" },
    ]);
    assert.deepEqual(statuses, ["DONE", "DONE"]);
    assert.equal(isParentWorkDone(statuses), true);
  });

  it("ignores paired failed QA task when fix task links to the failed DEV task", () => {
    const statuses = effectiveBacklogTaskStatuses([
      { id: "dev_1", status: "FAILED_QA" },
      { id: "qa_1", status: "FAILED_QA", sourceTaskId: "dev_1" },
      { id: "dev_2", status: "DONE", sourceTaskId: "dev_1" },
      { id: "qa_2", status: "DONE", sourceTaskId: "dev_2" },
    ]);
    assert.deepEqual(statuses, ["DONE", "DONE"]);
    assert.equal(isParentWorkDone(statuses), true);
  });

  it("does not supersede a failed DEV task just because its paired QA task also failed", () => {
    const statuses = effectiveBacklogTaskStatuses([
      { id: "dev_1", status: "FAILED_QA" },
      { id: "qa_1", status: "FAILED_QA", sourceTaskId: "dev_1" },
      { id: "old_done", status: "DONE" },
    ]);
    assert.deepEqual(statuses, ["FAILED_QA", "FAILED_QA", "DONE"]);
    assert.equal(isParentWorkDone(statuses), false);
  });
});

describe("backlog planning state", () => {
  it("is unplanned when the item is not in a sprint", () => {
    assert.equal(
      backlogPlanningState({
        sprintId: null,
        sprintCompletedId: null,
        taskStatuses: [],
      }),
      "unplanned",
    );
  });

  it("is in sprint while child work is still active", () => {
    assert.equal(
      backlogPlanningState({
        sprintId: "spr_1",
        sprintCompletedId: null,
        taskStatuses: ["IN_PROGRESS"],
      }),
      "in_sprint",
    );
  });

  it("is done from child tasks even if the old issue status is unused", () => {
    assert.equal(
      backlogPlanningState({
        sprintId: "spr_1",
        sprintCompletedId: null,
        taskStatuses: ["DONE", "CANCELLED"],
      }),
      "done",
    );
  });

  it("treats sprint-completed items as done", () => {
    assert.equal(
      backlogPlanningState({
        sprintId: "spr_1",
        sprintCompletedId: "spr_1",
        taskStatuses: [],
      }),
      "done",
    );
  });

  it("treats legacy RESOLVED and CLOSED issues as done when no tasks are active", () => {
    assert.equal(
      backlogPlanningState({
        sprintId: null,
        sprintCompletedId: null,
        taskStatuses: [],
        status: "RESOLVED",
      }),
      "done",
    );
    assert.equal(
      backlogPlanningState({
        sprintId: null,
        sprintCompletedId: null,
        taskStatuses: [],
        status: "CLOSED",
      }),
      "done",
    );
    assert.equal(
      backlogPlanningState({
        sprintId: "spr_1",
        sprintCompletedId: null,
        taskStatuses: ["IN_PROGRESS"],
        status: "RESOLVED",
      }),
      "in_sprint",
    );
    assert.equal(
      backlogPlanningState({
        sprintId: null,
        sprintCompletedId: null,
        taskStatuses: [],
        status: "DEPLOY_PENDING",
      }),
      "unplanned",
    );
  });
  it("is ready when not in a sprint but has planned tasks", () => {
    assert.equal(
      backlogPlanningState({
        sprintId: null,
        sprintCompletedId: null,
        taskStatuses: [],
        totalTaskCount: 2,
      }),
      "ready",
    );
    assert.equal(
      backlogPlanningState({
        sprintId: null,
        sprintCompletedId: null,
        taskStatuses: [],
        totalTaskCount: 0,
      }),
      "unplanned",
    );
    assert.equal(
      backlogPlanningState({
        sprintId: "spr_1",
        sprintCompletedId: null,
        taskStatuses: [],
        totalTaskCount: 2,
      }),
      "in_sprint",
    );
    assert.equal(
      backlogPlanningState({
        sprintId: null,
        sprintCompletedId: null,
        taskStatuses: [],
        totalTaskCount: 2,
        status: "RESOLVED",
      }),
      "done",
    );
  });

  it("countPlannedTasks ignores CANCELLED tasks", () => {
    assert.equal(
      countPlannedTasks([
        { status: "TODO" },
        { status: "CANCELLED" },
        { status: "IN_PROGRESS" },
      ]),
      2,
    );
    assert.equal(countPlannedTasks([{ status: "CANCELLED" }]), 0);
  });
});

describe("sprintScopedTaskStatuses", () => {
  it("ignores historical tasks from other sprints", () => {
    const tasks = [
      { sprintId: "spr_1", status: "DONE" },
      { sprintId: "spr_2", status: "IN_PROGRESS" },
    ];
    assert.deepEqual(sprintScopedTaskStatuses("spr_2", null, tasks), [
      "IN_PROGRESS",
    ]);
    assert.deepEqual(sprintScopedTaskStatuses(null, null, tasks), []);
    assert.deepEqual(sprintScopedTaskStatuses(null, "spr_1", tasks), ["DONE"]);
  });
});

describe("isSprintPlanningCandidate", () => {
  it("includes open/active unplanned items not completed or cancelled", () => {
    assert.equal(
      isSprintPlanningCandidate({
        sprintId: null,
        sprintCompletedId: null,
        status: "OPEN",
        taskStatuses: [],
      }),
      true,
    );
    assert.equal(
      isSprintPlanningCandidate({
        sprintId: null,
        sprintCompletedId: null,
        status: "REOPENED",
        taskStatuses: ["TODO"],
      }),
      true,
    );
    assert.equal(
      isSprintPlanningCandidate({
        sprintId: null,
        sprintCompletedId: null,
        status: "IN_PROGRESS",
        taskStatuses: ["DONE", "IN_PROGRESS"],
      }),
      true,
    );
    assert.equal(
      isSprintPlanningCandidate({
        sprintId: null,
        sprintCompletedId: null,
        status: "OPEN",
        taskStatuses: ["CANCELLED"],
      }),
      true,
    );
  });

  it("excludes items already in a sprint, sprint-completed, resolved, closed, or done via tasks", () => {
    assert.equal(
      isSprintPlanningCandidate({
        sprintId: "spr_1",
        sprintCompletedId: null,
        status: "OPEN",
        taskStatuses: [],
      }),
      false,
    );
    assert.equal(
      isSprintPlanningCandidate({
        sprintId: null,
        sprintCompletedId: "spr_old",
        status: "OPEN",
        taskStatuses: [],
      }),
      false,
    );
    assert.equal(
      isSprintPlanningCandidate({
        sprintId: null,
        sprintCompletedId: null,
        status: "RESOLVED",
        taskStatuses: [],
      }),
      false,
    );
    assert.equal(
      isSprintPlanningCandidate({
        sprintId: null,
        sprintCompletedId: null,
        status: "CLOSED",
        taskStatuses: [],
      }),
      false,
    );
    assert.equal(
      isSprintPlanningCandidate({
        sprintId: null,
        sprintCompletedId: null,
        status: "OPEN",
        taskStatuses: ["DONE"],
      }),
      false,
    );
    assert.equal(
      isSprintPlanningCandidate({
        sprintId: null,
        sprintCompletedId: null,
        status: "OPEN",
        taskStatuses: ["DONE", "CANCELLED"],
      }),
      false,
    );
  });
});
