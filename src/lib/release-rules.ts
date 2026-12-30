/** Release traceability rules (PMS-REL-*). */

import { isParentWorkDone } from "@/lib/backlog-progress";
import { ACTIVE_TASK_STATUSES } from "@/lib/pull-task";

export const RELEASE_STATUS_VALUES = [
  "PLANNED",
  "SHIPPED",
  "CANCELLED",
] as const;
export type ReleaseStatus = (typeof RELEASE_STATUS_VALUES)[number];

export const RELEASE_TRANSITIONS: Record<
  ReleaseStatus,
  readonly ReleaseStatus[]
> = {
  PLANNED: ["SHIPPED", "CANCELLED"],
  SHIPPED: ["CANCELLED"],
  CANCELLED: [],
};

export class ReleaseRuleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ReleaseRuleError";
  }
}

export function isReleaseStatus(value: string): value is ReleaseStatus {
  return (RELEASE_STATUS_VALUES as readonly string[]).includes(value);
}

export function nextReleaseStatuses(from: ReleaseStatus): ReleaseStatus[] {
  return [...(RELEASE_TRANSITIONS[from] ?? [])];
}

export function canTransitionRelease(
  from: ReleaseStatus,
  to: ReleaseStatus,
): boolean {
  return nextReleaseStatuses(from).includes(to);
}

export function assertReleaseTransition(
  from: ReleaseStatus,
  to: ReleaseStatus,
): void {
  if (!canTransitionRelease(from, to)) {
    throw new ReleaseRuleError(`Cannot move release from ${from} to ${to}`);
  }
}

export function isReleaseAssignable(status: ReleaseStatus): boolean {
  return status === "PLANNED" || status === "SHIPPED";
}

export function canAssignWorkToRelease(status: ReleaseStatus): boolean {
  return isReleaseAssignable(status);
}

export function isTaskReleaseEligible(status: string): boolean {
  return status === "DONE";
}

export function isBacklogItemReleaseEligible(input: {
  kind: "PBI" | "BUG";
  status: string;
  hasDoneTask: boolean;
}): boolean {
  return input.hasDoneTask;
}

export function hasSprintTraceability(
  sprintId: string | null,
  sprintCompletedId: string | null,
): boolean {
  return sprintId != null || sprintCompletedId != null;
}

export function isShippedItemTraceable(item: {
  sprintId: string | null;
  sprintCompletedId: string | null;
  releaseId: string | null;
}): boolean {
  return (
    hasSprintTraceability(item.sprintId, item.sprintCompletedId) &&
    item.releaseId != null
  );
}

/** Ready to ship when evaluated across ALL tasks on the backlog item (not scoped to one sprint). */
export function isBacklogItemReadyToShip(input: {
  sprintCompletedId?: string | null;
  taskStatuses: readonly string[];
}): boolean {
  const hasActive = input.taskStatuses.some((status) =>
    (ACTIVE_TASK_STATUSES as readonly string[]).includes(status),
  );
  if (hasActive) return false;
  return isParentWorkDone(input.taskStatuses) || input.sprintCompletedId != null;
}

export type ReleaseAssignmentTarget = {
  kind: "task" | "backlog_item";
  id: string;
  backlogItemId: string;
  projectId: string;
  status: string;
  sprintId: string | null;
  sprintCompletedId: string | null;
  itemKind: "PBI" | "BUG";
  itemStatus: string;
  hasDoneTask: boolean;
  currentReleaseStatus?: ReleaseStatus | null;
};

export function assertCanAssignRelease(input: {
  role: string;
  permissions?: readonly string[];
  projectStatus: string;
  release: { projectId: string; status: ReleaseStatus };
  target: ReleaseAssignmentTarget;
}): void {
  if (input.projectStatus !== "ACTIVE") {
    throw new ReleaseRuleError(
      "Archived project does not accept new tickets or task changes",
    );
  }
  const canManage = input.permissions
    ? input.permissions.includes("releases.manage")
    : input.role === "PM" || input.role === "ADMIN";
  if (!canManage) {
    throw new ReleaseRuleError(
      "Only PM and admin can assign work to a release",
    );
  }
  if (!isReleaseAssignable(input.release.status)) {
    throw new ReleaseRuleError("Cannot assign work to a cancelled release");
  }
  if (input.target.projectId !== input.release.projectId) {
    throw new ReleaseRuleError("Work must belong to the same project");
  }
  if (input.target.currentReleaseStatus === "SHIPPED") {
    throw new ReleaseRuleError(
      "Items in a shipped release cannot be moved or unassigned",
    );
  }
  // Simplified planning: PLANNED releases accept any backlog item in the project anytime.
  if (input.release.status === "PLANNED") {
    if (input.target.kind === "task" && input.target.status === "CANCELLED") {
      throw new ReleaseRuleError("Cancelled tasks cannot be assigned to a release");
    }
    return;
  }
  if (
    !hasSprintTraceability(
      input.target.sprintId,
      input.target.sprintCompletedId,
    )
  ) {
    throw new ReleaseRuleError(
      "Shipped work must be traceable to a sprint",
    );
  }
  if (input.target.kind === "task") {
    if (!isTaskReleaseEligible(input.target.status)) {
      throw new ReleaseRuleError("Only DONE tasks can be assigned to a release");
    }
    return;
  }
  if (
    !isBacklogItemReleaseEligible({
      kind: input.target.itemKind,
      status: input.target.itemStatus,
      hasDoneTask: input.target.hasDoneTask,
    })
  ) {
    throw new ReleaseRuleError(
      input.target.itemKind === "PBI"
        ? "PBI needs a DONE task (QA pass) before release assignment"
        : "Backlog item is not complete enough to assign to a release",
    );
  }
}

export type UnfinishedReleaseDisposition =
  | { kind: "unassign" }
  | { kind: "planned_release"; targetReleaseId: string };

export type ShipTargetRelease = {
  id: string;
  status: ReleaseStatus;
  projectId: string;
};

export type ShipReleaseItemPatch = {
  id: string;
  ready: boolean;
  releaseId: string | null;
};

export function assertShipDisposition(
  unfinished: UnfinishedReleaseDisposition,
  target: ShipTargetRelease | null,
  shippingProjectId: string,
  shippingReleaseId: string,
): void {
  if (unfinished.kind === "unassign") return;
  if (!unfinished.targetReleaseId) {
    throw new ReleaseRuleError("Choose a planned release for unfinished items");
  }
  if (!target || target.id !== unfinished.targetReleaseId) {
    throw new ReleaseRuleError("Target release not found");
  }
  if (target.projectId !== shippingProjectId) {
    throw new ReleaseRuleError("Target release must belong to the same project");
  }
  if (target.status !== "PLANNED") {
    throw new ReleaseRuleError(
      "Unfinished items can only move to a planned release",
    );
  }
  if (unfinished.targetReleaseId === shippingReleaseId) {
    throw new ReleaseRuleError(
      "Cannot move unfinished items onto the shipping release",
    );
  }
}

export function shipReleaseItemPatches(
  items: Array<{
    id: string;
    sprintCompletedId?: string | null;
    taskStatuses: readonly string[];
  }>,
  shippingReleaseId: string,
  unfinished: UnfinishedReleaseDisposition,
): ShipReleaseItemPatch[] {
  return items.map((item) => {
    if (isBacklogItemReadyToShip(item)) {
      return {
        id: item.id,
        ready: true,
        releaseId: shippingReleaseId,
      };
    }
    return {
      id: item.id,
      ready: false,
      releaseId:
        unfinished.kind === "planned_release"
          ? unfinished.targetReleaseId
          : null,
    };
  });
}

export function releaseAssignmentStamps(input: {
  kind: "task" | "backlog_item";
  taskId?: string;
  backlogItemId: string;
  doneTaskIds: string[];
}): { taskIds: string[]; backlogItemId: string } {
  if (input.kind === "task") {
    const taskId = input.taskId ?? input.doneTaskIds[0];
    return {
      taskIds: taskId ? [taskId] : [],
      backlogItemId: input.backlogItemId,
    };
  }
  return {
    taskIds: [...input.doneTaskIds],
    backlogItemId: input.backlogItemId,
  };
}
