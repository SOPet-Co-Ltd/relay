import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_SPRINT_SORT,
  parseSprintSort,
  sortSprints,
  sprintListHref,
} from "./sprint-sort";

const sample = [
  {
    id: "sp_3",
    number: 3,
    name: "Sprint 3",
    startDate: "2026-02-01",
    endDate: "2026-02-14",
    state: "PLANNED",
    itemCount: 2,
  },
  {
    id: "sp_1",
    number: 1,
    name: "Sprint 1",
    startDate: "2026-01-01",
    endDate: "2026-01-14",
    state: "CLOSED",
    itemCount: 5,
  },
  {
    id: "sp_2",
    number: 2,
    name: "Sprint 2",
    startDate: "2026-01-15",
    endDate: "2026-01-28",
    state: "ACTIVE",
    itemCount: 8,
  },
  {
    id: "sp_null",
    number: 4,
    name: "Sprint 4",
    startDate: null,
    endDate: null,
    state: "PLANNED",
    itemCount: 0,
  },
];

describe("parseSprintSort", () => {
  it("defaults to start_asc for missing or invalid values", () => {
    assert.equal(parseSprintSort(undefined), DEFAULT_SPRINT_SORT);
    assert.equal(parseSprintSort(null), DEFAULT_SPRINT_SORT);
    assert.equal(parseSprintSort("unknown"), DEFAULT_SPRINT_SORT);
  });

  it("parses valid values and arrays", () => {
    assert.equal(parseSprintSort("start_desc"), "start_desc");
    assert.equal(parseSprintSort(["items_desc", "start_asc"]), "items_desc");
  });
});

describe("sortSprints", () => {
  it("sorts chronologically by startDate asc by default with nulls last", () => {
    assert.deepEqual(
      sortSprints(sample, "start_asc").map((s) => s.id),
      ["sp_1", "sp_2", "sp_3", "sp_null"],
    );
  });

  it("sorts startDate desc with nulls first", () => {
    assert.deepEqual(
      sortSprints(sample, "start_desc").map((s) => s.id),
      ["sp_null", "sp_3", "sp_2", "sp_1"],
    );
  });

  it("sorts by endDate asc and desc", () => {
    assert.deepEqual(
      sortSprints(sample, "end_asc").map((s) => s.id),
      ["sp_1", "sp_2", "sp_3", "sp_null"],
    );
    assert.deepEqual(
      sortSprints(sample, "end_desc").map((s) => s.id),
      ["sp_null", "sp_3", "sp_2", "sp_1"],
    );
  });

  it("sorts by number asc and desc", () => {
    assert.deepEqual(
      sortSprints(sample, "number_asc").map((s) => s.id),
      ["sp_1", "sp_2", "sp_3", "sp_null"],
    );
    assert.deepEqual(
      sortSprints(sample, "number_desc").map((s) => s.id),
      ["sp_null", "sp_3", "sp_2", "sp_1"],
    );
  });

  it("sorts by items_desc and state (ACTIVE -> PLANNED -> CLOSED)", () => {
    assert.deepEqual(
      sortSprints(sample, "items_desc").map((s) => s.id),
      ["sp_2", "sp_1", "sp_3", "sp_null"],
    );
    assert.deepEqual(
      sortSprints(sample, "state").map((s) => s.id),
      ["sp_2", "sp_3", "sp_null", "sp_1"],
    );
  });
});

describe("sprintListHref", () => {
  it("omits default state and sort params", () => {
    assert.equal(sprintListHref("prj_1"), "/projects/prj_1/sprints");
    assert.equal(
      sprintListHref("prj_1", { state: "all", sort: "start_asc" }),
      "/projects/prj_1/sprints",
    );
    assert.equal(
      sprintListHref("prj_1", { state: "ACTIVE", sort: "start_desc" }),
      "/projects/prj_1/sprints?state=ACTIVE&sort=start_desc",
    );
  });
});
