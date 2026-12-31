/** Parent backlog planning state derived from sprint membership, child tasks, and legacy status. */

import { ACTIVE_TASK_STATUSES } from "@/lib/pull-task";

export const BACKLOG_PLANNING_VALUES = [
  "unplanned",
  "ready",
  "in_sprint",
  "done",
] as const;
export type BacklogPlanningState = (typeof BACKLOG_PLANNING_VALUES)[number];

export const LEGACY_DONE_ISSUE_STATUSES = ["RESOLVED", "CLOSED"] as const;

export function isLegacyIssueDone(status?: string | null): boolean {
  return (
    status != null &&
    (LEGACY_DONE_ISSUE_STATUSES as readonly string[]).includes(status)
  );
}

export function isIssueNeedsAction(status?: string | null): boolean {
  return !isLegacyIssueDone(status);
}

export function sprintScopedTaskStatuses(
  itemSprintId: string | null | undefined,
  sprintCompletedId: string | null | undefined,
  tasks: ReadonlyArray<{ sprintId: string | null; status: string }>,
): string[] {
  const targetSprintId = itemSprintId ?? sprintCompletedId ?? null;
  if (!targetSprintId) return [];
  return tasks
    .filter((task) => task.sprintId === targetSprintId)
    .map((task) => task.status);
}

/**
 * Drop FAILED_QA tasks that are superseded by a follow-up fix task linked via
 * `sourceTaskId` (whether linked to the failed QA task OR its paired failed DEV task),
 * so historical failures stay visible without blocking completion.
 */
export function effectiveBacklogTaskStatuses(
  tasks: ReadonlyArray<{
    id: string;
    status: string;
    sourceTaskId?: string | null;
    followUpCount?: number;
  }>,
): string[] {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const supersededIds = new Set<string>();

  for (const task of tasks) {
    if ((task.followUpCount ?? 0) > 0 && task.status === "FAILED_QA") {
      supersededIds.add(task.id);
    }
    if (!task.sourceTaskId) continue;
    const source = byId.get(task.sourceTaskId);
    // A newer task created after a failure supersedes that failed task
    // (don't let a FAILED_QA QA task supersede its own paired FAILED_QA DEV task).
    if (source && source.status === "FAILED_QA" && task.status !== "FAILED_QA") {
      supersededIds.add(source.id);
      if (source.sourceTaskId) {
        const paired = byId.get(source.sourceTaskId);
        if (paired && paired.status === "FAILED_QA") {
          supersededIds.add(paired.id);
        }
      }
    }
  }

  // Also supersede any FAILED_QA task whose paired source task was superseded.
  let changed = true;
  while (changed) {
    changed = false;
    for (const task of tasks) {
      if (
        task.status === "FAILED_QA" &&
        !supersededIds.has(task.id) &&
        task.sourceTaskId &&
        supersededIds.has(task.sourceTaskId)
      ) {
        supersededIds.add(task.id);
        changed = true;
      }
    }
  }

  return tasks
    .filter((task) => task.status !== "FAILED_QA" || !supersededIds.has(task.id))
    .map((task) => task.status);
}

export function isParentWorkDone(taskStatuses: readonly string[]): boolean {
  const hasDone = taskStatuses.includes("DONE");
  const hasActive = taskStatuses.some((status) =>
    (ACTIVE_TASK_STATUSES as readonly string[]).includes(status),
  );
  return hasDone && !hasActive;
}

export function countPlannedTasks(
  tasks: ReadonlyArray<{ status: string }>,
): number {
  return tasks.filter((task) => task.status !== "CANCELLED").length;
}

export function backlogPlanningState(input: {
  sprintId: string | null;
  sprintCompletedId?: string | null;
  taskStatuses: readonly string[];
  totalTaskCount?: number;
  status?: string | null;
}): BacklogPlanningState {
  const hasActiveTask = input.taskStatuses.some((status) =>
    (ACTIVE_TASK_STATUSES as readonly string[]).includes(status),
  );
  if (
    isParentWorkDone(input.taskStatuses) ||
    input.sprintCompletedId ||
    (isLegacyIssueDone(input.status) && !hasActiveTask)
  ) {
    return "done";
  }
  if (input.sprintId) return "in_sprint";
  if ((input.totalTaskCount ?? input.taskStatuses.length) > 0) return "ready";
  return "unplanned";
}

/**
 * True when a backlog item belongs in the sprint planning picker:
 * not already in a sprint, not completed in a closed sprint,
 * not resolved/cancelled, and not already done via child tasks.
 */
export function isSprintPlanningCandidate(input: {
  sprintId: string | null;
  sprintCompletedId?: string | null;
  status?: string | null;
  taskStatuses?: readonly string[];
}): boolean {
  if (input.sprintId != null) return false;
  if (input.sprintCompletedId != null) return false;
  if (isLegacyIssueDone(input.status)) return false;
  if (input.taskStatuses && isParentWorkDone(input.taskStatuses)) return false;
  return true;
}
