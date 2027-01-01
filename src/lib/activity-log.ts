import { prisma } from "@/lib/db";

export const ACTIVITY_RETENTION_DAYS = 30;

export const ACTIVITY_ACTIONS = [
  "login",
  "issue.create",
  "issue.update",
  "issue.status",
  "issue.delete",
  "issue.message",
  "test_case.create",
  "test_case.update",
  "test_case.delete",
  "user.create",
  "user.update",
  "user.delete",
  "user.access_update",
  "iam_role.create",
  "iam_role.update",
  "iam_role.reset",
  "iam_role.delete",
  "password.change",
  "api_key.create",
  "api_key.revoke",
  "settings.update",
  "workspace.wipe",
  "ticket.create",
  "ticket.update",
  "ticket.request_info",
  "ticket.respond_info",
  "ticket.begin_acknowledging",
  "ticket.release_acknowledging",
  "ticket.acknowledge",
  "ticket.triage",
  "ticket.cancel",
  "backlog_item.create",
  "backlog_item.update",
  "backlog_item.reorder",
  "backlog_item.sprint_change",
  "epic.create",
  "epic.update",
  "sprint.create",
  "sprint.update",
  "sprint.cadence",
  "sprint.start",
  "sprint.close",
  "sprint.assign",
  "sprint.unassign",
  "task.pull",
  "task.update",
  "task.effort_update",
  "task.delete",
  "task.status",
  "task.sprint_change",
  "task.complete_dev",
  "task.qa_handoff",
  "task.qa_result",
  "task.git.branch_create",
  "task.git.branch_created",
  "task.git.pr_opened",
  "task.git.pr_merged",
  "integration.github.upsert",
  "integration.github.delete",
  "project.repo.attach",
  "project.repo.detach",
  "backlog_item.message",
  "task.message",
  "release.create",
  "release.update",
  "release.assign",
  "project.create",
  "project.update",
  "project.archive",
  "functional_requirement.create",
  "functional_requirement.update",
  "functional_requirement.delete",
  "phase.create",
  "phase.update",
  "phase.delete",
  "personal_effort.create",
  "personal_effort.update",
  "personal_effort.delete",
] as const;

export type ActivityAction = (typeof ACTIVITY_ACTIONS)[number];

export type RecordActivityInput = {
  actorId: string;
  action: ActivityAction;
  summary: string;
  targetType?: string | null;
  targetId?: string | null;
};

export function activityRetentionCutoff(now = new Date()): Date {
  return new Date(
    now.getTime() - ACTIVITY_RETENTION_DAYS * 24 * 60 * 60 * 1000,
  );
}

const PRUNE_INTERVAL_MS = 60 * 60 * 1000;
let lastPrunedAt = 0;

/** Deletes rows older than the retention window. Best-effort; never throws. */
export async function pruneExpiredActivity(): Promise<void> {
  try {
    await prisma.activityLog.deleteMany({
      where: { createdAt: { lt: activityRetentionCutoff() } },
    });
  } catch (err) {
    console.error("[activity-log] prune", err);
  }
}

/** Best-effort write; never throws to the caller. */
export async function recordActivity(
  input: RecordActivityInput,
): Promise<void> {
  try {
    await prisma.activityLog.create({
      data: {
        actorId: input.actorId,
        action: input.action,
        summary: input.summary.slice(0, 500),
        targetType: input.targetType ?? null,
        targetId: input.targetId ?? null,
      },
    });
    const now = Date.now();
    if (now - lastPrunedAt >= PRUNE_INTERVAL_MS) {
      lastPrunedAt = now;
      void pruneExpiredActivity();
    }
  } catch (err) {
    console.error("[activity-log]", err);
  }
}

/** Best-effort batch write; never throws to the caller. */
export async function recordActivities(
  inputs: readonly RecordActivityInput[],
): Promise<void> {
  if (inputs.length === 0) return;
  try {
    await prisma.activityLog.createMany({
      data: inputs.map((input) => ({
        actorId: input.actorId,
        action: input.action,
        summary: input.summary.slice(0, 500),
        targetType: input.targetType ?? null,
        targetId: input.targetId ?? null,
      })),
    });
    const now = Date.now();
    if (now - lastPrunedAt >= PRUNE_INTERVAL_MS) {
      lastPrunedAt = now;
      void pruneExpiredActivity();
    }
  } catch (err) {
    console.error("[activity-log]", err);
  }
}
