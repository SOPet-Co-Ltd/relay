import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  personalEffortCreateSchema,
  personalEffortUpdateSchema,
} from "./validators";

describe("personal effort validators", () => {
  it("accepts a valid create payload with defaults", () => {
    const parsed = personalEffortCreateSchema.parse({
      title: "  Deploy staging release  ",
      effortMinutes: 45,
    });
    assert.equal(parsed.title, "Deploy staging release");
    assert.equal(parsed.category, "OTHER");
    assert.equal(parsed.effortMinutes, 45);
    assert.equal(parsed.note, "");
    assert.equal(parsed.workedOn, undefined);
  });

  it("accepts full create payload with project and date", () => {
    const parsed = personalEffortCreateSchema.parse({
      title: "Research Auth.js v5",
      category: "RESEARCH",
      effortMinutes: 120,
      workedOn: "2027-01-01",
      projectId: "proj_1",
      note: "Compared session strategies",
    });
    assert.equal(parsed.category, "RESEARCH");
    assert.equal(parsed.workedOn, "2027-01-01");
    assert.equal(parsed.projectId, "proj_1");
  });

  it("rejects empty title, non-positive minutes, invalid date, or bad category", () => {
    assert.equal(
      personalEffortCreateSchema.safeParse({ title: "   ", effortMinutes: 30 })
        .success,
      false,
    );
    assert.equal(
      personalEffortCreateSchema.safeParse({ title: "Work", effortMinutes: 0 })
        .success,
      false,
    );
    assert.equal(
      personalEffortCreateSchema.safeParse({
        title: "Work",
        effortMinutes: 15.5,
      }).success,
      false,
    );
    assert.equal(
      personalEffortCreateSchema.safeParse({
        title: "Work",
        effortMinutes: 10_081,
      }).success,
      false,
    );
    assert.equal(
      personalEffortCreateSchema.safeParse({
        title: "Work",
        effortMinutes: 30,
        workedOn: "01-01-2027",
      }).success,
      false,
    );
    assert.equal(
      personalEffortCreateSchema.safeParse({
        title: "Work",
        effortMinutes: 30,
        category: "INVALID",
      }).success,
      false,
    );
  });

  it("requires at least one field for update and allows clearing projectId or taskId", () => {
    assert.equal(personalEffortUpdateSchema.safeParse({}).success, false);
    const parsed = personalEffortUpdateSchema.parse({
      projectId: null,
      taskId: null,
    });
    assert.equal(parsed.projectId, null);
    assert.equal(parsed.taskId, null);
  });

  it("accepts optional taskId on create", () => {
    const parsed = personalEffortCreateSchema.parse({
      title: "Debug task issue",
      effortMinutes: 30,
      taskId: "task_1",
    });
    assert.equal(parsed.taskId, "task_1");
    const unlinked = personalEffortCreateSchema.parse({
      title: "Team sync",
      effortMinutes: 15,
      taskId: null,
    });
    assert.equal(unlinked.taskId, null);
  });
});
