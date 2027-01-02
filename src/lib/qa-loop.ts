/** QA handoff and result rules (PMS-QA-*, PMS-TSK-004–005). */

import { hasPermission, type IamPermission } from "@/lib/iam";
import {
  canHandoffToQa,
  canHandoffToQaWithIam,
  canTestTask,
} from "@/lib/permissions";
import {
  canTransitionTask,
  completedAtForStatus,
  resolvePullAction,
  type PullAction,
  type TaskStatus,
} from "@/lib/pull-task";
import type { AppRole } from "@/lib/types";

export const QA_RESULT_VALUES = ["pass", "fail"] as const;
export type QaResult = (typeof QA_RESULT_VALUES)[number];

export class QaLoopError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "QaLoopError";
  }
}

export function isQaResult(value: string): value is QaResult {
  return (QA_RESULT_VALUES as readonly string[]).includes(value);
}

/** Handoff is IN_PROGRESS / DEPLOY_UAT_PENDING → IN_QA (PMS-QA-002). */
export function qaHandoffStatus(from: TaskStatus): TaskStatus {
  if (from !== "IN_PROGRESS" && from !== "DEPLOY_UAT_PENDING") {
    throw new QaLoopError("Task must be in progress before handing off to QA");
  }
  if (!canTransitionTask(from, "IN_QA")) {
    throw new QaLoopError(`Cannot move task from ${from} to IN_QA`);
  }
  return "IN_QA";
}

/** Pass records DONE; fail records FAILED_QA (PMS-QA-004, PMS-TSK-004). */
export function qaResultStatus(result: QaResult): TaskStatus {
  return result === "pass" ? "DONE" : "FAILED_QA";
}

export function assertCanHandoffToQa(input: {
  role: AppRole;
  permissions?: readonly IamPermission[];
  ownerId: string | null;
  userId: string;
  from: TaskStatus;
  projectStatus: string;
  sprintState: string;
}): TaskStatus {
  if (input.projectStatus !== "ACTIVE") {
    throw new QaLoopError(
      "Archived project does not accept new tickets or task changes",
    );
  }
  if (input.sprintState !== "ACTIVE") {
    throw new QaLoopError("Task can only change while the sprint is active");
  }
  const allowed = input.permissions
    ? canHandoffToQaWithIam(input.permissions, input.ownerId, input.userId)
    : canHandoffToQa(input.role, input.ownerId, input.userId);
  if (!allowed) {
    throw new QaLoopError("You do not have permission to hand off to QA");
  }
  return qaHandoffStatus(input.from);
}

/**
 * Once a task enters EVALUATING (claimed by QA), developers cannot edit or
 * transition it until QA finishes evaluation.
 */
export function isTaskLockedForDev(input: { status: TaskStatus }): boolean {
  return input.status === "EVALUATING";
}

export function assertTaskNotLockedForDev(input: {
  status: TaskStatus;
  allowOverride?: boolean;
}): void {
  if (isTaskLockedForDev(input) && !input.allowOverride) {
    throw new QaLoopError(
      "Task is currently being evaluated by QA and cannot be edited",
    );
  }
}

/**
 * QA may only claim a QA task after it reaches Ready to SIT (IN_QA) —
 * never while the paired DEV task (or any batched DEV task) is still in
 * TODO, IN_PROGRESS, or DEPLOY_UAT_PENDING.
 */
export function assertCanClaimQaTask(input: {
  taskStatus: TaskStatus;
  sourceTaskStatus?: TaskStatus | null;
  checkItemDevStatuses?: readonly TaskStatus[];
}): void {
  if (input.taskStatus !== "IN_QA") {
    throw new QaLoopError(
      "Task must be in Ready to SIT before QA can claim it",
    );
  }
  if (
    input.checkItemDevStatuses != null &&
    input.checkItemDevStatuses.length > 0
  ) {
    if (input.checkItemDevStatuses.some((status) => status !== "IN_QA")) {
      throw new QaLoopError(
        "Related task must be in Ready to SIT before QA can claim it",
      );
    }
    return;
  }
  if (
    input.sourceTaskStatus != null &&
    input.sourceTaskStatus !== "IN_QA"
  ) {
    throw new QaLoopError(
      "Related task must be in Ready to SIT before QA can claim it",
    );
  }
}

export function assertCanRecordQaResult(input: {
  role: AppRole;
  permissions?: readonly IamPermission[];
  from: TaskStatus;
  result: QaResult;
  projectStatus: string;
  sprintState: string;
}): TaskStatus {
  if (input.projectStatus !== "ACTIVE") {
    throw new QaLoopError(
      "Archived project does not accept new tickets or task changes",
    );
  }
  if (input.sprintState !== "ACTIVE") {
    throw new QaLoopError("Task can only change while the sprint is active");
  }
  const allowed = input.permissions
    ? hasPermission(input.permissions, "tasks.qa_review")
    : canTestTask(input.role);
  if (!allowed) {
    throw new QaLoopError("You do not have permission to record a QA result");
  }
  if (
    input.from !== "IN_QA" &&
    input.from !== "EVALUATING" &&
    input.from !== "IN_PROGRESS"
  ) {
    throw new QaLoopError("Task must be in QA before recording a result");
  }
  const to = qaResultStatus(input.result);
  if (!canTransitionTask(input.from, to)) {
    throw new QaLoopError(`Cannot move task from ${input.from} to ${to}`);
  }
  return to;
}

/**
 * QA tasks require at least one linked TestCase before recording a pass/fail result.
 * DEV/PM handoff to QA does NOT require a test case.
 */
export function assertQaHasTestCases(
  taskKind: string,
  testCaseCount: number,
): void {
  if (taskKind === "QA" && testCaseCount < 1) {
    throw new QaLoopError(
      "Link at least one test case before recording a QA result",
    );
  }
}

/**
 * Passing a QA task requires every linked TestCase to have been executed
 * (no remaining `NOT_RUN` test cases). Failing / resending to dev is allowed
 * even when some test cases are still `NOT_RUN`.
 */
export function assertQaTestCasesExecuted(
  taskKind: string,
  statuses: ReadonlyArray<string>,
): void {
  if (taskKind !== "QA") return;
  if (statuses.some((status) => status === "NOT_RUN")) {
    throw new QaLoopError("Run all linked test cases before passing QA");
  }
}

/**
 * Pick the exact DEV task to reopen when QA resends a failure/bug back to development:
 * prefer the direct `sourceTaskId` link so other developers on the same PBI/BUG are untouched.
 */
export function resolveDevTaskTargetId(
  sourceTaskId: string | null | undefined,
  fallbackDevTaskId: string | null | undefined,
): string | null {
  return sourceTaskId ?? fallbackDevTaskId ?? null;
}

/**
 * Fail returns work to the developer via the Phase 5 same-row re-pull:
 * FAILED_QA → IN_PROGRESS (PMS-QA-005, PMS-TSK-004).
 */
export function reopenAfterQaFail(taskId: string): PullAction {
  return resolvePullAction({ id: taskId, status: "FAILED_QA" });
}

export function completedAtForQaResult(
  result: QaResult,
  now = new Date(),
): Date | null {
  return completedAtForStatus(qaResultStatus(result), now);
}

export type TestCaseWorkLinks = {
  issueId?: string | null;
  taskId?: string | null;
  backlogItemId?: string | null;
};

/**
 * Optional links: keep issueId for legacy cases; fill backlogItemId from the
 * task when only taskId is given (PMS-QA-003).
 */
export type BacklogWorkOption = {
  id: string;
  issueId?: string | null;
};

/** Selecting a backlog item links the test case to it (and its migrated Issue, if any). */
export function workLinksFromBacklogOption(
  option: BacklogWorkOption | null,
): { backlogItemId: string | null; issueId: string | null } {
  if (!option) return { backlogItemId: null, issueId: null };
  return {
    backlogItemId: option.id,
    issueId: option.issueId ?? null,
  };
}

export function normalizeTestCaseWorkLinks(
  input: TestCaseWorkLinks,
  taskBacklogItemId?: string | null,
): {
  issueId: string | null | undefined;
  taskId: string | null | undefined;
  backlogItemId: string | null | undefined;
} {
  const issueId = input.issueId;
  const taskId = input.taskId;
  let backlogItemId = input.backlogItemId;
  if (taskId && backlogItemId === undefined && taskBacklogItemId) {
    backlogItemId = taskBacklogItemId;
  }
  return { issueId, taskId, backlogItemId };
}

export type QaCheckStatus = "PENDING" | "EVALUATING" | "PASSED" | "FAILED";

/**
 * Only an unassigned QA task still waiting in Ready to SIT (IN_QA) accepts
 * additional DEV/PM tasks into its batch. Once claimed (ownerId != null or
 * status moves to EVALUATING/DONE/FAILED_QA), a new QA task is created instead.
 */
export function isQaTaskBatchable(input: {
  kind: string;
  status: string;
  ownerId: string | null;
}): boolean {
  return (
    input.kind === "QA" && input.status === "IN_QA" && input.ownerId === null
  );
}

/**
 * Derive the parent QA task's status from its individual checklist statuses.
 * Returns null when any item is still unresolved so the QA task stays EVALUATING.
 */
export function deriveQaTaskStatusFromChecks(
  statuses: readonly QaCheckStatus[],
): TaskStatus | null {
  if (statuses.length === 0) return null;
  if (statuses.some((s) => s === "PENDING" || s === "EVALUATING")) {
    return null;
  }
  if (statuses.some((s) => s === "FAILED")) {
    return "FAILED_QA";
  }
  return "DONE";
}

/**
 * Resolve which DEV task a QA pass/fail result applies to on a QA task.
 * - If `targetDevTaskId` is given, validate it belongs to the check list (or legacy sourceTaskId)
 *   and is not already decided.
 * - If omitted and only 1 unresolved item exists (or legacy sourceTaskId), select it automatically.
 * - If omitted and multiple unresolved items exist, require explicit selection.
 */
export function resolveQaCheckTarget(input: {
  targetDevTaskId?: string | null;
  checkItems: ReadonlyArray<{ devTaskId: string; status: QaCheckStatus }>;
  fallbackSourceTaskId?: string | null;
}): string | null {
  const { targetDevTaskId, checkItems, fallbackSourceTaskId } = input;
  if (checkItems.length === 0) {
    if (targetDevTaskId) {
      if (fallbackSourceTaskId && targetDevTaskId !== fallbackSourceTaskId) {
        throw new QaLoopError("Selected task is not part of this QA task");
      }
      return targetDevTaskId;
    }
    return fallbackSourceTaskId ?? null;
  }

  if (targetDevTaskId) {
    const match = checkItems.find((item) => item.devTaskId === targetDevTaskId);
    if (!match) {
      throw new QaLoopError("Selected task is not part of this QA task");
    }
    if (match.status === "PASSED" || match.status === "FAILED") {
      throw new QaLoopError("This task has already been reviewed");
    }
    return match.devTaskId;
  }

  const unresolved = checkItems.filter(
    (item) => item.status === "PENDING" || item.status === "EVALUATING",
  );
  if (unresolved.length === 1) {
    return unresolved[0].devTaskId;
  }
  if (unresolved.length > 1) {
    throw new QaLoopError("Select a specific task to record QA result");
  }
  throw new QaLoopError("All tasks in this QA batch have already been reviewed");
}
