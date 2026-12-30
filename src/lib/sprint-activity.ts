/** Audit-log entries for sprint membership changes (backlog items and tasks). */

import type { RecordActivityInput } from "@/lib/activity-log";
import { ACTIVE_TASK_STATUSES } from "@/lib/pull-task";
import type { CloseSprintItemPatch } from "@/lib/sprint-rules";

/** Quoted sprint name, or "backlog" when the work has no sprint. */
export function sprintPlaceLabel(name: string | null | undefined): string {
  return name ? `“${name}”` : "backlog";
}

export type CloseSprintActivityItem = {
  id: string;
  code: string;
  /** Tasks currently linked to the closing sprint. */
  tasks: Array<{ id: string; code: string; status: string }>;
};

/**
 * One sprint-level entry, one entry per backlog item (completed or moved),
 * and one entry per active task that leaves the closing sprint.
 * Mirrors what `closeSprintInTx` writes.
 */
export function buildCloseSprintActivityEntries(input: {
  actorId: string;
  closingSprintId: string;
  closingSprintName: string;
  /** null when unfinished work goes back to the backlog. */
  targetSprintName: string | null;
  items: CloseSprintActivityItem[];
  patches: CloseSprintItemPatch[];
}): RecordActivityInput[] {
  const byId = new Map(input.items.map((item) => [item.id, item]));
  const activeStatuses = new Set<string>(ACTIVE_TASK_STATUSES);
  const fromLabel = sprintPlaceLabel(input.closingSprintName);
  const toLabel = sprintPlaceLabel(input.targetSprintName);
  let completedCount = 0;
  let movedCount = 0;
  const entries: RecordActivityInput[] = [];

  for (const patch of input.patches) {
    const item = byId.get(patch.id);
    if (!item) continue;
    if (patch.sprintCompletedId != null) {
      completedCount += 1;
      entries.push({
        actorId: input.actorId,
        action: "backlog_item.sprint_change",
        targetType: "backlog_item",
        targetId: item.id,
        summary: `Completed “${item.code}” in ${fromLabel} (sprint closed)`,
      });
      continue;
    }
    movedCount += 1;
    const movedTasks = item.tasks.filter((task) =>
      activeStatuses.has(task.status),
    );
    const taskSuffix =
      movedTasks.length > 0
        ? `; ${movedTasks.length} active task(s) moved`
        : "";
    entries.push({
      actorId: input.actorId,
      action: "backlog_item.sprint_change",
      targetType: "backlog_item",
      targetId: item.id,
      summary: `Moved “${item.code}” from ${fromLabel} to ${toLabel} (sprint closed${taskSuffix})`,
    });
    for (const task of movedTasks) {
      entries.push({
        actorId: input.actorId,
        action: "task.sprint_change",
        targetType: "task",
        targetId: task.id,
        summary: `Moved task “${task.code}” from ${fromLabel} to ${toLabel} (sprint closed)`,
      });
    }
  }

  entries.unshift({
    actorId: input.actorId,
    action: "sprint.close",
    targetType: "sprint",
    targetId: input.closingSprintId,
    summary: `Closed sprint ${fromLabel} (${completedCount} completed, ${movedCount} moved to ${toLabel})`,
  });
  return entries;
}
