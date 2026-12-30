import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildCloseSprintActivityEntries,
  sprintPlaceLabel,
} from "./sprint-activity";
import { closeSprintItemPatches } from "./sprint-rules";

const items = [
  {
    id: "done",
    code: "PRJ-1",
    tasks: [{ id: "t_done", code: "T-1", status: "DONE" }],
  },
  {
    id: "wip",
    code: "PRJ-2",
    tasks: [
      { id: "t_wip", code: "T-2", status: "IN_PROGRESS" },
      { id: "t_old", code: "T-3", status: "DONE" },
      { id: "t_cancel", code: "T-4", status: "CANCELLED" },
    ],
  },
  { id: "empty", code: "PRJ-3", tasks: [] },
];

function patchesFor(unfinished: Parameters<typeof closeSprintItemPatches>[2]) {
  return closeSprintItemPatches(
    items.map((item) => ({
      id: item.id,
      taskStatuses: item.tasks.map((task) => task.status),
    })),
    "spr_1",
    unfinished,
  );
}

describe("sprint activity log entries", () => {
  it("labels a missing sprint as backlog", () => {
    assert.equal(sprintPlaceLabel(null), "backlog");
    assert.equal(sprintPlaceLabel(""), "backlog");
    assert.equal(sprintPlaceLabel("Sprint 4"), "“Sprint 4”");
  });

  it("logs the sprint, every item, and only active tasks that move", () => {
    const entries = buildCloseSprintActivityEntries({
      actorId: "u_1",
      closingSprintId: "spr_1",
      closingSprintName: "Sprint 1",
      targetSprintName: "Sprint 2",
      items,
      patches: patchesFor({ kind: "planned_sprint", targetSprintId: "spr_2" }),
    });

    assert.deepEqual(
      entries.map((entry) => [entry.action, entry.targetType, entry.targetId]),
      [
        ["sprint.close", "sprint", "spr_1"],
        ["backlog_item.sprint_change", "backlog_item", "done"],
        ["backlog_item.sprint_change", "backlog_item", "wip"],
        ["task.sprint_change", "task", "t_wip"],
        ["backlog_item.sprint_change", "backlog_item", "empty"],
      ],
    );
    assert.equal(
      entries[0]?.summary,
      "Closed sprint “Sprint 1” (1 completed, 2 moved to “Sprint 2”)",
    );
    assert.equal(
      entries[1]?.summary,
      "Completed “PRJ-1” in “Sprint 1” (sprint closed)",
    );
    assert.equal(
      entries[2]?.summary,
      "Moved “PRJ-2” from “Sprint 1” to “Sprint 2” (sprint closed; 1 active task(s) moved)",
    );
    assert.equal(
      entries[3]?.summary,
      "Moved task “T-2” from “Sprint 1” to “Sprint 2” (sprint closed)",
    );
    assert.equal(
      entries[4]?.summary,
      "Moved “PRJ-3” from “Sprint 1” to “Sprint 2” (sprint closed)",
    );
    assert.ok(entries.every((entry) => entry.actorId === "u_1"));
  });

  it("names the backlog as the destination when unfinished work returns", () => {
    const entries = buildCloseSprintActivityEntries({
      actorId: "u_1",
      closingSprintId: "spr_1",
      closingSprintName: "Sprint 1",
      targetSprintName: null,
      items,
      patches: patchesFor({ kind: "backlog" }),
    });

    assert.equal(
      entries[0]?.summary,
      "Closed sprint “Sprint 1” (1 completed, 2 moved to backlog)",
    );
    assert.equal(
      entries.find((entry) => entry.targetId === "t_wip")?.summary,
      "Moved task “T-2” from “Sprint 1” to backlog (sprint closed)",
    );
  });

  it("still logs the sprint close when the sprint is empty", () => {
    const entries = buildCloseSprintActivityEntries({
      actorId: "u_1",
      closingSprintId: "spr_1",
      closingSprintName: "Sprint 1",
      targetSprintName: null,
      items: [],
      patches: [],
    });
    assert.equal(entries.length, 1);
    assert.equal(
      entries[0]?.summary,
      "Closed sprint “Sprint 1” (0 completed, 0 moved to backlog)",
    );
  });
});
