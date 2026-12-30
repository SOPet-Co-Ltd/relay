import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  BACKLOG_SEARCH_API,
  backlogListPath,
  backlogListSearchString,
  backlogListWhere,
  backlogSearchWhere,
  backlogStatusHref,
} from "./backlog-list-where";

describe("backlog list filters", () => {
  it("links dashboard status tiles to a status query on /backlog", () => {
    assert.equal(backlogStatusHref("READY_TO_SHIP"), "/backlog?status=READY_TO_SHIP");
  });

  it("preserves status (and kind) across the /backlog index redirect", () => {
    assert.equal(
      backlogListSearchString({ status: "OPEN,FAKE", kind: "BUG" }),
      "?status=OPEN&kind=BUG",
    );
    assert.equal(backlogListSearchString({}), "");
  });

  it("keeps master-backlog sprintId=null unless a status filter is set", () => {
    assert.deepEqual(backlogListWhere({ projectId: "prj_1" }), {
      projectId: "prj_1",
      sprintId: null,
    });
    assert.deepEqual(
      backlogListWhere({
        projectId: "prj_1",
        kind: "BUG",
        statuses: ["IN_PROGRESS"],
      }),
      {
        projectId: "prj_1",
        kind: "BUG",
        status: { in: ["IN_PROGRESS"] },
      },
    );
  });

  it("searches workspace backlog items by title or code", () => {
    assert.deepEqual(backlogSearchWhere("ws_a"), {
      project: { workspaceId: "ws_a" },
    });
    assert.deepEqual(backlogSearchWhere("ws_a", "  login  "), {
      AND: [
        { project: { workspaceId: "ws_a" } },
        {
          OR: [
            { title: { contains: "login", mode: "insensitive" } },
            { code: { contains: "login", mode: "insensitive" } },
          ],
        },
      ],
    });
    assert.equal(BACKLOG_SEARCH_API, "/api/backlog-items");
    assert.equal(
      backlogListPath("prj_1", { status: "OPEN", kind: "PBI" }),
      "/projects/prj_1/backlog?status=OPEN&kind=PBI",
    );
    assert.equal(
      backlogListSearchString({ status: "OPEN", q: " checkout " }),
      "?status=OPEN&q=checkout",
    );
    assert.deepEqual(
      backlogListWhere({ projectId: "prj_1", q: "  iss-001 " }),
      {
        projectId: "prj_1",
        sprintId: null,
        OR: [
          { title: { contains: "iss-001", mode: "insensitive" } },
          { code: { contains: "iss-001", mode: "insensitive" } },
          { description: { contains: "iss-001", mode: "insensitive" } },
          {
            functionalRequirement: {
              funcReqId: { contains: "iss-001", mode: "insensitive" },
            },
          },
          {
            functionalRequirement: {
              title: { contains: "iss-001", mode: "insensitive" },
            },
          },
        ],
      },
    );
  });

  it("supports planning filter, multi-select facets, and combined OR clauses", () => {
    assert.deepEqual(
      backlogListWhere({ projectId: "prj_1", planning: "all" }),
      { projectId: "prj_1" },
    );
    assert.deepEqual(
      backlogListWhere({ projectId: "prj_1", planning: "in_sprint" }),
      { projectId: "prj_1", sprintId: { not: null } },
    );
    assert.deepEqual(
      backlogListWhere({
        projectId: "prj_1",
        planning: "all",
        severities: ["unset", "HIGH"],
        assigneeIds: ["unassigned", "usr_1"],
        epicIds: ["none", "ep_1"],
        releaseIds: ["none"],
        scopes: ["none", "BACKEND"],
        q: "pay",
      }),
      {
        projectId: "prj_1",
        releaseId: null,
        AND: [
          { OR: [{ severity: null }, { severity: { in: ["HIGH"] } }] },
          { OR: [{ assigneeId: null }, { assigneeId: { in: ["usr_1"] } }] },
          { OR: [{ scope: null }, { scope: { in: ["BACKEND"] } }] },
          { OR: [{ epicId: null }, { epicId: { in: ["ep_1"] } }] },
          {
            OR: [
              { title: { contains: "pay", mode: "insensitive" } },
              { code: { contains: "pay", mode: "insensitive" } },
              { description: { contains: "pay", mode: "insensitive" } },
              {
                functionalRequirement: {
                  funcReqId: { contains: "pay", mode: "insensitive" },
                },
              },
              {
                functionalRequirement: {
                  title: { contains: "pay", mode: "insensitive" },
                },
              },
            ],
          },
        ],
      },
    );
  });

  it("supports fr and phase filters in search strings and where clauses", () => {
    assert.equal(
      backlogListSearchString({ fr: "fr_1,none", phase: "ph_1" }),
      "?fr=fr_1%2Cnone&phase=ph_1",
    );
    assert.deepEqual(
      backlogListWhere({
        projectId: "prj_1",
        planning: "all",
        frIds: ["fr_1"],
        phaseIds: ["ph_1"],
      }),
      {
        projectId: "prj_1",
        functionalRequirementId: "fr_1",
        functionalRequirement: { phaseId: "ph_1" },
      },
    );
    assert.deepEqual(
      backlogListWhere({
        projectId: "prj_1",
        planning: "all",
        phaseIds: ["none"],
      }),
      {
        projectId: "prj_1",
        OR: [
          { functionalRequirementId: null },
          { functionalRequirement: { phaseId: null } },
        ],
      },
    );
  });

  it("omits default view/sort/groupBy/laneBy from serialized search strings", () => {
    assert.equal(
      backlogListSearchString({
        view: "table",
        sort: "rank",
        groupBy: "status",
        laneBy: "sprint",
      }),
      "",
    );
    assert.equal(
      backlogListSearchString({ groupBy: "none" }),
      "?groupBy=none",
    );
    assert.equal(backlogListSearchString({ groupBy: "" }), "");
    assert.equal(backlogListSearchString({ groupBy: "invalid" }), "");
    assert.equal(
      backlogListSearchString({
        view: "board",
        groupBy: "severity",
        sort: "points",
        planning: "all",
        severity: "BLOCKER,unset",
      }),
      "?planning=all&severity=BLOCKER%2Cunset&sort=points&groupBy=severity&view=board",
    );
  });
});
