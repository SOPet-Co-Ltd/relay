import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  calendarDaysDiff,
  computePhaseRollup,
  computePhaseTimelineBounds,
  timelineBarGeometry,
} from "./phase-planning";

describe("calendarDaysDiff", () => {
  it("returns positive days when toDate is later than fromDate", () => {
    assert.equal(calendarDaysDiff("2026-12-31", "2027-02-05"), 36);
  });

  it("returns negative days when toDate is earlier", () => {
    assert.equal(calendarDaysDiff("2027-02-05", "2026-12-31"), -36);
  });
});

describe("computePhaseRollup", () => {
  it("rolls up FRs, unique PBIs, tasks, effort, and linked sprint overrun days", () => {
    const sprint41 = {
      id: "sp41",
      number: 41,
      name: "Sprint 41",
      startDate: "2026-12-15",
      endDate: "2026-12-28",
      state: "CLOSED",
    };
    const sprint42 = {
      id: "sp42",
      number: 42,
      name: "Sprint 42",
      startDate: "2027-01-23",
      endDate: "2027-02-05",
      state: "PLANNED",
    };

    const rollup = computePhaseRollup({
      startDate: "2026-12-01",
      endDate: "2026-12-31",
      requirements: [
        {
          id: "fr1",
          funcReqId: "FR-001",
          pageModule: "Home",
          title: "Phase 3 UX/UI Enhancement",
          workItemType: "Functional Requirement",
          backlogItems: [
            {
              id: "pbi1",
              code: "ISS-0114",
              title: "หมวดหมู่สินค้า",
              kind: "PBI",
              status: "IN_PROGRESS",
              storyPoints: 5,
              effortEstimate: 240,
              sprint: sprint41,
              sprintCompleted: null,
              tasks: [
                {
                  id: "t1",
                  code: "T-1",
                  title: "Dev UI",
                  status: "DONE",
                  kind: "DEV",
                  effort: null,
                  developerEffort: 120,
                  qaEffort: 30,
                  sprint: sprint41,
                },
                {
                  id: "t2",
                  code: "T-2",
                  title: "Cancelled task",
                  status: "CANCELLED",
                  kind: "DEV",
                  effort: 999,
                  developerEffort: null,
                  qaEffort: null,
                  sprint: sprint41,
                },
              ],
            },
            {
              id: "pbi2",
              code: "ISS-0115",
              title: "สินค้าขายดีประจำสัปดาห์",
              kind: "PBI",
              status: "OPEN",
              storyPoints: 3,
              effortEstimate: 120,
              sprint: sprint42,
              sprintCompleted: null,
              tasks: [
                {
                  id: "t3",
                  code: "T-3",
                  title: "Build carousel",
                  status: "TODO",
                  kind: "DEV",
                  effort: 60,
                  developerEffort: null,
                  qaEffort: null,
                  sprint: sprint42,
                },
              ],
            },
          ],
        },
      ],
    });

    assert.equal(rollup.frCount, 1);
    assert.equal(rollup.pbiCount, 2);
    assert.equal(rollup.taskCount, 2);
    assert.equal(rollup.doneTaskCount, 1);
    assert.equal(rollup.storyPoints, 8);
    assert.equal(rollup.estimatedMinutes, 360);
    assert.equal(rollup.devMinutes, 120);
    assert.equal(rollup.qaMinutes, 30);
    assert.equal(rollup.otherMinutes, 60);
    assert.equal(rollup.totalMinutes, 210);
    assert.equal(rollup.linkedSprints.length, 2);
    assert.equal(rollup.actualSprintStart, "2026-12-15");
    assert.equal(rollup.actualSprintEnd, "2027-02-05");
    assert.equal(rollup.endDateDiffDays, 36);
    assert.equal(rollup.linkedSprints[0].overrunDays, -3);
    assert.equal(rollup.linkedSprints[0].source, "derived");
    assert.equal(rollup.linkedSprints[1].overrunDays, 36);
    assert.equal(rollup.linkedSprints[1].source, "derived");
  });

  it("merges manually pinned sprints and derived sprints with source tracking", () => {
    const derivedSprint = {
      id: "sp1",
      number: 1,
      name: "Sprint 1",
      startDate: "2026-12-01",
      endDate: "2026-12-14",
      state: "ACTIVE",
    };
    const pinnedOnlySprint = {
      id: "sp2",
      number: 2,
      name: "Sprint 2",
      startDate: "2026-12-15",
      endDate: "2027-01-10",
      state: "PLANNED",
    };

    const rollup = computePhaseRollup({
      startDate: "2026-12-01",
      endDate: "2026-12-31",
      pinnedSprints: [derivedSprint, pinnedOnlySprint],
      requirements: [
        {
          id: "fr1",
          funcReqId: "FR-001",
          pageModule: "Home",
          title: "Landing refresh",
          workItemType: "Functional Requirement",
          backlogItems: [
            {
              id: "pbi1",
              code: "ISS-01",
              title: "Hero banner",
              kind: "PBI",
              status: "OPEN",
              storyPoints: 2,
              effortEstimate: null,
              sprint: derivedSprint,
              sprintCompleted: null,
              tasks: [],
            },
          ],
        },
      ],
    });

    assert.equal(rollup.linkedSprints.length, 2);
    assert.equal(rollup.linkedSprints[0].source, "both");
    assert.equal(rollup.linkedSprints[1].source, "pinned");
    assert.equal(rollup.linkedSprints[1].pbiCount, 0);
    assert.equal(rollup.endDateDiffDays, 10);
  });

  it("computes overrun from a pinned sprint when no PBIs exist yet", () => {
    const rollup = computePhaseRollup({
      startDate: "2026-12-01",
      endDate: "2026-12-31",
      pinnedSprints: [
        {
          id: "sp9",
          number: 9,
          name: "Sprint 9",
          startDate: "2026-12-20",
          endDate: "2027-01-05",
          state: "PLANNED",
        },
      ],
      requirements: [],
    });

    assert.equal(rollup.frCount, 0);
    assert.equal(rollup.linkedSprints.length, 1);
    assert.equal(rollup.linkedSprints[0].source, "pinned");
    assert.equal(rollup.endDateDiffDays, 5);
  });
});

describe("timeline helpers", () => {
  it("computes bounds across phase period and sprints", () => {
    const bounds = computePhaseTimelineBounds([
      {
        startDate: "2026-12-01",
        endDate: "2026-12-31",
        rollup: {
          linkedSprints: [
            {
              id: "sp42",
              number: 42,
              name: "Sprint 42",
              startDate: "2027-01-23",
              endDate: "2027-02-05",
              state: "PLANNED",
              pbiCount: 1,
              taskCount: 1,
              overrunDays: 36,
              source: "derived",
            },
          ],
        },
      },
    ]);
    assert.ok(bounds);
    assert.equal(bounds.minDate, "2026-12-01");
    assert.equal(bounds.maxDate, "2027-02-05");
    const geom = timelineBarGeometry("2026-12-01", "2026-12-31", bounds);
    assert.equal(geom.leftPct, 0);
    assert.ok(geom.widthPct > 40 && geom.widthPct < 50);
  });
});
