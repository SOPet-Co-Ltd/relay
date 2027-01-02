import { recordActivity } from "@/lib/activity-log";
import {
  effectiveBacklogTaskStatuses,
  isParentWorkDone,
} from "@/lib/backlog-progress";
import {
  bangkokTodayDate,
  formatCalendarDateString,
} from "@/lib/bangkok-calendar";
import {
  assertCanCreateTask,
  assertCanCreateTaskBase,
  defaultTaskDetails,
  defaultTaskStatus,
  defaultTaskTitle,
  isTaskKind,
  nextStatusAfterDevComplete,
  resolveCreateTaskStatus,
  taskKindForRole,
  type TaskKind,
} from "@/lib/create-task";
import { prisma } from "@/lib/db";
import { parseOptionalCalendarDate } from "@/lib/issue-dates";
import { createNotification, notifyUsers } from "@/lib/notifications";
import { hasPermission } from "@/lib/iam";
import {
  canAssignTaskWithIam,
  canClaimTaskWithIam,
  canDeleteTaskWithIam,
  canEditTaskEffortWithIam,
  canEditWorkLogEffortWithIam,
  canHandoffToQaWithIam,
  canReleaseTaskWithIam,
  type SessionUser,
} from "@/lib/permissions";
import { revalidateIssueCaches } from "@/lib/revalidate-issues";
import { Prisma } from "@/generated/prisma/client";
import { ServiceError } from "@/lib/services/errors";
import {
  assertProjectAcceptsWrites,
  getProject,
  getProjectAccess,
  listProjectUserIdsWithAnyPermission,
  requireProjectPermission,
} from "@/lib/services/projects";
import { formatBacklogTaskCode, formatTaskCode } from "@/lib/task-code";
import {
  computeTaskEffortFromWorkLogs,
  isQaWorkLogEntry,
  nextWorkLogRound,
  summarizeWorkLogs,
} from "@/lib/task-work-log";
import {
  ACTIVE_TASK_STATUSES,
  assertCanChangeTaskStatus,
  assertCanUpdateTaskFields,
  completedAtForStatus,
  isTaskStatus,
  PullTaskError,
  type TaskStatus,
} from "@/lib/pull-task";
import {
  assertCanClaimQaTask,
  assertQaHasTestCases,
  assertQaTestCasesExecuted,
  assertTaskNotLockedForDev,
  deriveQaTaskStatusFromChecks,
  QaLoopError,
  assertCanHandoffToQa,
  assertCanRecordQaResult,
  completedAtForQaResult,
  resolveDevTaskTargetId,
  resolveQaCheckTarget,
  type QaResult,
} from "@/lib/qa-loop";
import {
  effortHoursToMinutes,
  effortMinutesToHours,
  parseReportingEffortMinutes,
} from "@/lib/ticket-workflow";
import { getCurrentWorkspace } from "@/lib/workspace";
import { revalidatePath } from "next/cache";
import type { z } from "zod";
import type { taskCreateSchema, taskUpdateSchema } from "@/lib/validators";

type TaskUpdateInput = z.infer<typeof taskUpdateSchema>;
type TaskCreateInput = z.infer<typeof taskCreateSchema>;

const userSelect = {
  id: true,
  name: true,
  username: true,
  role: true,
} as const;

const backlogSelect = {
  id: true,
  projectId: true,
  kind: true,
  code: true,
  title: true,
  rank: true,
  severity: true,
  storyPoints: true,
  sprintId: true,
  releaseId: true,
  release: {
    select: {
      id: true,
      name: true,
      releaseDate: true,
      status: true,
    },
  },
} as const;

const backlogDetailSelect = {
  ...backlogSelect,
  description: true,
  userStory: true,
  functionalRequirements: true,
  acceptanceCriteria: true,
  effortEstimate: true,
  reproductionSteps: true,
  expectedResult: true,
  actualResult: true,
  findings: true,
  mediaUrls: true,
  scope: true,
  createdById: true,
  createdBy: { select: userSelect },
} as const;

const taskSourceTicketSelect = {
  id: true,
  title: true,
  description: true,
  analysisNotes: true,
  requestById: true,
  recordById: true,
  affectedAudience: true,
  affectedAudienceOther: true,
  affectedReach: true,
  affectedEmotion: true,
  screenshotUrls: true,
  wireframeUrls: true,
  videoUrls: true,
  issueNotes: true,
  requestBy: { select: userSelect },
  recordBy: { select: userSelect },
} as const;

const relatedTaskSelect = {
  id: true,
  code: true,
  kind: true,
  status: true,
  title: true,
  ownerId: true,
  owner: { select: userSelect },
} as const;

const taskInclude = {
  owner: { select: userSelect },
  sourceTask: { select: relatedTaskSelect },
  followUpTasks: {
    select: relatedTaskSelect,
    orderBy: { createdAt: "desc" as const },
  },
  qaCheckItems: {
    orderBy: { createdAt: "asc" as const },
    select: {
      id: true,
      devTaskId: true,
      status: true,
      note: true,
      reviewedAt: true,
      reviewedById: true,
      reviewedBy: { select: userSelect },
      devTask: { select: relatedTaskSelect },
    },
  },
  qaCheckTargets: {
    select: {
      qaTask: { select: relatedTaskSelect },
    },
  },
  backlogItem: { select: backlogSelect },
  sprint: {
    select: {
      id: true,
      name: true,
      number: true,
      state: true,
      startDate: true,
      endDate: true,
    },
  },
  project: { select: { id: true, key: true, name: true, status: true } },
  release: {
    select: {
      id: true,
      name: true,
      releaseDate: true,
      status: true,
    },
  },
  gitLinks: {
    orderBy: { createdAt: "desc" as const },
    select: {
      id: true,
      taskId: true,
      repositoryId: true,
      branchName: true,
      baseBranch: true,
      branchUrl: true,
      branchDeleted: true,
      prNumber: true,
      prTitle: true,
      prUrl: true,
      prState: true,
      reviewState: true,
      ciState: true,
      ciSummary: true,
      headSha: true,
      mergedAt: true,
      mergedBy: true,
      lastSyncedAt: true,
      createdAt: true,
      updatedAt: true,
      repository: {
        select: {
          id: true,
          owner: true,
          name: true,
          fullName: true,
          defaultBranch: true,
        },
      },
    },
  },
} as const;

function wrapPull(error: unknown): never {
  if (error instanceof PullTaskError || error instanceof QaLoopError) {
    const forbidden =
      /only developers and admins/i.test(error.message) ||
      /only qa, developers, pm, and admins/i.test(error.message) ||
      /cannot update this task/i.test(error.message) ||
      /owner or a developer/i.test(error.message) ||
      /only qa and admins/i.test(error.message);
    const conflict = /already hav(?:e|s) an active task/i.test(error.message);
    throw new ServiceError(
      error.message,
      forbidden ? 403 : conflict ? 409 : 400,
    );
  }
  throw error;
}

function revalidateTaskCaches(
  projectId: string,
  sprintId?: string | null,
  taskId?: string,
) {
  revalidateIssueCaches();
  revalidatePath("/board");
  revalidatePath(`/projects/${projectId}/board`);
  revalidatePath(`/projects/${projectId}/sprints`);
  revalidatePath("/sprints");
  revalidatePath("/progress");
  revalidatePath("/dashboard");
  revalidatePath("/report");
  revalidatePath("/work-log");
  if (sprintId) revalidatePath(`/sprints/${sprintId}`);
  if (taskId) revalidatePath(`/tasks/${taskId}`);
}

function serializeTask<
  T extends {
    startDate: Date | null;
    endDate: Date | null;
    completedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
    developerEffort: number | null;
    qaEffort: number | null;
    effort?: number | null;
  },
>(task: T) {
  const effortMinutes =
    task.effort ?? task.developerEffort ?? task.qaEffort ?? null;
  const totalEffortMinutes =
    task.developerEffort != null || task.qaEffort != null
      ? (task.developerEffort ?? 0) + (task.qaEffort ?? 0)
      : (task.effort ?? null);
  const withDates = {
    ...task,
    startDate: formatCalendarDateString(task.startDate),
    endDate: formatCalendarDateString(task.endDate),
    completedAt: task.completedAt?.toISOString() ?? null,
    createdAt: task.createdAt.toISOString(),
    updatedAt: task.updatedAt.toISOString(),
    effortMinutes,
    totalEffortMinutes,
    developerEffortHours:
      task.developerEffort != null
        ? effortMinutesToHours(task.developerEffort)
        : null,
    qaEffortHours:
      task.qaEffort != null ? effortMinutesToHours(task.qaEffort) : null,
  };
  if ("qaCheckItems" in withDates && Array.isArray(withDates.qaCheckItems)) {
    Object.assign(withDates, {
      qaCheckItems: withDates.qaCheckItems.map((item) => ({
        ...item,
        reviewedAt:
          item.reviewedAt instanceof Date
            ? item.reviewedAt.toISOString()
            : (item.reviewedAt ?? null),
      })),
    });
  }
  if ("gitLinks" in withDates && Array.isArray(withDates.gitLinks)) {
    Object.assign(withDates, {
      gitLinks: withDates.gitLinks.map((link) => ({
        ...link,
        mergedAt:
          link.mergedAt instanceof Date
            ? link.mergedAt.toISOString()
            : (link.mergedAt ?? null),
        lastSyncedAt:
          link.lastSyncedAt instanceof Date
            ? link.lastSyncedAt.toISOString()
            : (link.lastSyncedAt ?? null),
        createdAt:
          link.createdAt instanceof Date
            ? link.createdAt.toISOString()
            : link.createdAt,
        updatedAt:
          link.updatedAt instanceof Date
            ? link.updatedAt.toISOString()
            : link.updatedAt,
      })),
    });
  }
  if (
    "backlogItem" in withDates &&
    withDates.backlogItem &&
    typeof withDates.backlogItem === "object" &&
    "release" in withDates.backlogItem &&
    withDates.backlogItem.release &&
    typeof withDates.backlogItem.release === "object" &&
    "releaseDate" in withDates.backlogItem.release
  ) {
    const itemRelease = withDates.backlogItem.release as {
      releaseDate: Date | string;
    };
    Object.assign(withDates, {
      backlogItem: {
        ...withDates.backlogItem,
        release: {
          ...itemRelease,
          releaseDate:
            itemRelease.releaseDate instanceof Date
              ? formatCalendarDateString(itemRelease.releaseDate)
              : itemRelease.releaseDate,
        },
      },
    });
  }
  if (
    "release" in withDates &&
    withDates.release &&
    typeof withDates.release === "object" &&
    "releaseDate" in withDates.release
  ) {
    const release = withDates.release as { releaseDate: Date };
    Object.assign(withDates, {
      release: {
        ...release,
        releaseDate: formatCalendarDateString(release.releaseDate),
      },
    });
  }
  if (
    "sprint" in withDates &&
    withDates.sprint &&
    typeof withDates.sprint === "object" &&
    "startDate" in withDates.sprint
  ) {
    const sprint = withDates.sprint as { startDate: Date; endDate: Date };
    return {
      ...withDates,
      sprint: {
        ...sprint,
        startDate: formatCalendarDateString(sprint.startDate),
        endDate: formatCalendarDateString(sprint.endDate),
      },
    };
  }
  return withDates;
}

async function workspaceTaskWhere(id?: string) {
  const workspace = await getCurrentWorkspace();
  return {
    ...(id ? { id } : {}),
    project: { workspaceId: workspace.id },
  };
}

async function getTaskRow(id: string) {
  const task = await prisma.task.findFirst({
    where: await workspaceTaskWhere(id),
    include: taskInclude,
  });
  if (!task) {
    throw new ServiceError("Task not found", 404);
  }
  return task;
}

function parseEffortHours(hours: number): number {
  try {
    return effortHoursToMinutes(hours);
  } catch (error) {
    throw new ServiceError(
      error instanceof Error ? error.message : "Invalid effort",
      400,
    );
  }
}

export async function findActiveTaskForItem(backlogItemId: string) {
  return prisma.task.findFirst({
    where: {
      backlogItemId,
      status: { in: [...ACTIVE_TASK_STATUSES] },
    },
    orderBy: { createdAt: "desc" },
  });
}

export async function findActiveTaskForActor(
  backlogItemId: string,
  ownerId: string,
  sprintId?: string,
) {
  return prisma.task.findFirst({
    where: {
      backlogItemId,
      ownerId,
      ...(sprintId ? { sprintId } : {}),
      status: { in: [...ACTIVE_TASK_STATUSES] },
    },
    orderBy: { createdAt: "desc" },
  });
}

async function allocateTaskCode(
  tx: Pick<typeof prisma, "sprint" | "project">,
  sprintId: string | null,
  projectId?: string,
): Promise<string> {
  if (!sprintId) {
    if (!projectId) {
      throw new Error("projectId is required to allocate a backlog task code");
    }
    const project = await tx.project.update({
      where: { id: projectId },
      data: { nextTaskSeq: { increment: 1 } },
      select: { nextTaskSeq: true },
    });
    return formatBacklogTaskCode(project.nextTaskSeq);
  }
  const sprint = await tx.sprint.update({
    where: { id: sprintId },
    data: { nextTaskSeq: { increment: 1 } },
    select: { number: true, nextTaskSeq: true },
  });
  return formatTaskCode(sprint.number, sprint.nextTaskSeq);
}

function parseTaskEffortMinutes(minutes: number): number {
  try {
    return parseReportingEffortMinutes(minutes);
  } catch (error) {
    throw new ServiceError(
      error instanceof Error ? error.message : "Invalid effort",
      400,
    );
  }
}

function effortFieldsForKind(kind: TaskKind, minutes: number) {
  return {
    effort: minutes,
    ...(kind === "QA" ? { qaEffort: minutes } : { developerEffort: minutes }),
  };
}

const testCaseSelect = {
  id: true,
  code: true,
  title: true,
  suite: true,
  feature: true,
  page: true,
  steps: true,
  expectedResult: true,
  actualResult: true,
  status: true,
  taskId: true,
  backlogItemId: true,
  issueId: true,
} as const;

function parseQaFailNoteFromActivity(summary: string): string | null {
  const marker = "Failed QA on ";
  if (!summary.startsWith(marker)) return null;
  const colon = summary.indexOf(": ");
  if (colon < 0) return null;
  const note = summary.slice(colon + 2).trim();
  return note.length > 0 ? note : null;
}

async function appendTaskWorkLog(
  tx: Pick<typeof prisma, "taskWorkLog">,
  input: {
    taskId: string;
    backlogItemId: string;
    sprintId: string | null;
    projectId: string;
    actorId: string;
    role: SessionUser["role"];
    action:
      | "DEV_HANDOFF"
      | "DEV_COMPLETE"
      | "QA_PASS"
      | "QA_FAIL"
      | "QA_RESEND_TO_DEV"
      | "LOG_EFFORT";
    effortMinutes: number;
    note?: string;
  },
) {
  const existingCount = await tx.taskWorkLog.count({
    where: { taskId: input.taskId },
  });
  return tx.taskWorkLog.create({
    data: {
      taskId: input.taskId,
      backlogItemId: input.backlogItemId,
      sprintId: input.sprintId,
      projectId: input.projectId,
      actorId: input.actorId,
      role: input.role,
      action: input.action,
      effortMinutes: input.effortMinutes,
      note: input.note?.trim() ?? "",
      round: nextWorkLogRound(existingCount),
    },
  });
}

export async function getTask(id: string) {
  const task = await getTaskRow(id);
  const [backlogItem, testCases, sourceTicket, latestQaFailActivity, workLogs] =
    await Promise.all([
      prisma.backlogItem.findFirst({
        where: { id: task.backlogItemId },
        select: backlogDetailSelect,
      }),
      prisma.testCase.findMany({
        where: {
          OR: [{ taskId: task.id }, { backlogItemId: task.backlogItemId }],
        },
        select: testCaseSelect,
        orderBy: [{ suite: "asc" }, { sortOrder: "asc" }, { code: "asc" }],
      }),
      prisma.ticket.findFirst({
        where: { backlogItemId: task.backlogItemId },
        select: taskSourceTicketSelect,
      }),
      task.status === "FAILED_QA"
        ? prisma.activityLog.findFirst({
            where: {
              targetType: "task",
              targetId: task.id,
              action: "task.qa_result",
            },
            orderBy: { createdAt: "desc" },
            select: { summary: true },
          })
        : Promise.resolve(null),
      prisma.taskWorkLog.findMany({
        where: {
          taskId: {
            in: [
              task.id,
              ...(task.sourceTaskId ? [task.sourceTaskId] : []),
            ],
          },
        },
        include: { actor: { select: userSelect } },
        orderBy: { createdAt: "asc" },
      }),
    ]);
  const latestQaFailNote =
    latestQaFailActivity?.summary != null
      ? parseQaFailNoteFromActivity(latestQaFailActivity.summary)
      : null;
  const serializedLogs = workLogs.map((row) => ({
    id: row.id,
    taskId: row.taskId,
    role: row.role,
    action: row.action,
    effortMinutes: row.effortMinutes,
    note: row.note,
    round: row.round,
    createdAt: row.createdAt.toISOString(),
    actor: row.actor,
  }));
  return {
    ...serializeTask(task),
    backlogItem: backlogItem ?? task.backlogItem,
    sourceTicket,
    latestQaFailNote,
    testCases,
    workLogs: serializedLogs,
    workLogSummary: summarizeWorkLogs(serializedLogs),
  };
}

export async function listTasks(filters: {
  projectId?: string;
  sprintId?: string;
  status?: string;
  kind?: "PBI" | "BUG";
  ownerId?: string;
  allowedProjectIds?: string[] | null;
}) {
  if (!filters.projectId && !filters.sprintId) {
    throw new ServiceError("project or sprint is required", 400);
  }
  const workspace = await getCurrentWorkspace();
  if (filters.status && !isTaskStatus(filters.status)) {
    throw new ServiceError("Invalid task status", 400);
  }
  const tasks = await prisma.task.findMany({
    where: {
      project: { workspaceId: workspace.id },
      ...(filters.projectId
        ? { projectId: filters.projectId }
        : filters.allowedProjectIds != null
          ? { projectId: { in: filters.allowedProjectIds } }
          : {}),
      ...(filters.sprintId ? { sprintId: filters.sprintId } : {}),
      ...(filters.status && isTaskStatus(filters.status)
        ? { status: filters.status }
        : {}),
      ...(filters.ownerId ? { ownerId: filters.ownerId } : {}),
      ...(filters.kind ? { backlogItem: { kind: filters.kind } } : {}),
    },
    include: taskInclude,
    orderBy: [{ updatedAt: "desc" }],
    take: 500,
  });
  return { tasks: tasks.map(serializeTask) };
}

export async function getProjectBoard(
  projectId: string,
  filters: {
    sprintId?: string;
    kind?: "PBI" | "BUG";
    status?: string;
    ownerId?: string;
    q?: string;
  },
) {
  const project = await getProject(projectId);
  if (filters.status && !isTaskStatus(filters.status)) {
    throw new ServiceError("Invalid task status", 400);
  }
  const sprints = await prisma.sprint.findMany({
    where: { projectId: project.id },
    orderBy: [{ startDate: "desc" }, { createdAt: "desc" }],
    select: {
      id: true,
      name: true,
      state: true,
      startDate: true,
      endDate: true,
    },
  });
  const requested = filters.sprintId
    ? sprints.find((row) => row.id === filters.sprintId)
    : (sprints.find((row) => row.state === "ACTIVE") ?? sprints[0]);
  if (filters.sprintId && !requested) {
    throw new ServiceError("Sprint not found", 404);
  }
  if (!requested) {
    return {
      project: {
        id: project.id,
        key: project.key,
        name: project.name,
        status: project.status,
      },
      sprint: null,
      sprints: [],
      tasks: [],
      unpulled: [],
      owners: [] as Array<{ id: string; name: string }>,
    };
  }

  const kindWhere = filters.kind ? { kind: filters.kind } : {};
  const [sprintTasks, items] = await Promise.all([
    prisma.task.findMany({
      where: {
        sprintId: requested.id,
        ...(filters.kind ? { backlogItem: { kind: filters.kind } } : {}),
      },
      include: taskInclude,
      orderBy: [{ updatedAt: "desc" }],
    }),
    prisma.backlogItem.findMany({
      where: { sprintId: requested.id, ...kindWhere },
      select: backlogSelect,
      orderBy: [{ rank: "asc" }, { code: "asc" }],
    }),
  ]);

  const ownerMap = new Map<string, string>();
  for (const task of sprintTasks) {
    if (task.owner && !ownerMap.has(task.owner.id)) {
      ownerMap.set(task.owner.id, task.owner.name);
    }
  }
  const owners = [...ownerMap.entries()]
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
    );

  const activeByItem = new Set(
    sprintTasks
      .filter(
        (task) =>
          task.kind === "DEV" &&
          (ACTIVE_TASK_STATUSES as readonly string[]).includes(task.status),
      )
      .map((task) => task.backlogItemId),
  );
  const trimmedQ = filters.q?.trim().toLowerCase() ?? "";
  const unpulled = items
    .filter((item) => !activeByItem.has(item.id))
    .filter((item) => {
      if (!trimmedQ) return true;
      return (
        item.code.toLowerCase().includes(trimmedQ) ||
        item.title.toLowerCase().includes(trimmedQ)
      );
    });

  let tasks =
    filters.status && isTaskStatus(filters.status)
      ? sprintTasks.filter((task) => task.status === filters.status)
      : sprintTasks;
  if (filters.ownerId) {
    tasks = tasks.filter((task) => task.ownerId === filters.ownerId);
  }
  if (trimmedQ) {
    tasks = tasks.filter(
      (task) =>
        task.code.toLowerCase().includes(trimmedQ) ||
        task.title.toLowerCase().includes(trimmedQ) ||
        task.backlogItem.code.toLowerCase().includes(trimmedQ) ||
        task.backlogItem.title.toLowerCase().includes(trimmedQ),
    );
  }

  return {
    project: {
      id: project.id,
      key: project.key,
      name: project.name,
      status: project.status,
    },
    sprint: {
      ...requested,
      startDate: formatCalendarDateString(requested.startDate),
      endDate: formatCalendarDateString(requested.endDate),
    },
    sprints: sprints.map((row) => ({
      ...row,
      startDate: formatCalendarDateString(row.startDate),
      endDate: formatCalendarDateString(row.endDate),
    })),
    tasks: tasks.map(serializeTask),
    unpulled,
    owners,
  };
}

async function resolveValidOwnerIds(
  requestedIds: ReadonlyArray<string>,
): Promise<Set<string>> {
  const uniqueIds = [...new Set(requestedIds)];
  if (uniqueIds.length === 0) return new Set();
  const rows = await prisma.user.findMany({
    where: { id: { in: uniqueIds }, active: true },
    select: { id: true },
  });
  return new Set(rows.map((row) => row.id));
}

function resolveTaskStartAndStatus(
  kind: TaskKind,
  ownerId: string | null,
  input: TaskCreateInput,
): { startDate: Date; status: TaskStatus } {
  let startDate = bangkokTodayDate();
  if (input.startDate) {
    try {
      startDate = parseOptionalCalendarDate(input.startDate) ?? startDate;
    } catch {
      throw new ServiceError("Invalid calendar date; use YYYY-MM-DD", 400);
    }
  }
  const requestedStatus =
    input.status ?? (ownerId === null ? "TODO" : undefined);
  let status: TaskStatus;
  try {
    status = resolveCreateTaskStatus(kind, requestedStatus);
  } catch (error) {
    wrapPull(error);
  }
  if (status === "DONE" || status === "FAILED_QA") {
    throw new ServiceError(
      "New tasks cannot start in DONE or FAILED_QA",
      400,
    );
  }
  return { startDate, status };
}

async function syncBacklogItemStatusAfterQa(
  tx: Prisma.TransactionClient,
  backlogItemId: string,
  result: QaResult,
): Promise<void> {
  if (result === "pass") {
    const siblings = await tx.task.findMany({
      where: { backlogItemId },
      select: { id: true, status: true, sourceTaskId: true },
    });
    const effective = effectiveBacklogTaskStatuses(siblings);
    if (isParentWorkDone(effective)) {
      await tx.backlogItem.update({
        where: { id: backlogItemId },
        data: { status: "RESOLVED" },
      });
    }
    return;
  }
  await tx.backlogItem.updateMany({
    where: {
      id: backlogItemId,
      status: { in: ["RESOLVED", "CLOSED"] },
    },
    data: { status: "REOPENED" },
  });
}

export async function createBacklogTask(
  user: SessionUser,
  backlogItemId: string,
  input: TaskCreateInput = {},
) {
  const workspace = await getCurrentWorkspace();
  const item = await prisma.backlogItem.findFirst({
    where: { id: backlogItemId, project: { workspaceId: workspace.id } },
    include: {
      project: { select: { id: true, status: true } },
      sprint: { select: { id: true, state: true, name: true, number: true } },
      release: { select: { id: true, status: true } },
    },
  });
  if (!item) {
    throw new ServiceError("Backlog item not found", 404);
  }
  const access = await requireProjectPermission(
    user,
    item.projectId,
    "tasks.create",
    "You do not have permission to create tasks in this project",
  );
  assertProjectAcceptsWrites(item.project);

  const ownerId =
    input.ownerId === undefined ? user.id : input.ownerId;
  if (ownerId !== null && ownerId !== user.id) {
    const valid = await resolveValidOwnerIds([ownerId]);
    if (!valid.has(ownerId)) {
      throw new ServiceError("Assignee not found or inactive", 400);
    }
  }

  const sourceTask = input.sourceTaskId
    ? await prisma.task.findFirst({
        where: { id: input.sourceTaskId, backlogItemId: item.id },
        select: {
          id: true,
          code: true,
          kind: true,
          status: true,
          ownerId: true,
          description: true,
        },
      })
    : null;
  if (input.sourceTaskId && !sourceTask) {
    throw new ServiceError("Source task not found on this backlog item", 404);
  }
  const isFixTask = sourceTask?.status === "FAILED_QA";

  const bypassActorLimit =
    isFixTask ||
    input.allowMultiple === true ||
    ownerId === null ||
    ownerId !== user.id;

  const actorTask = bypassActorLimit
    ? null
    : await findActiveTaskForActor(
        item.id,
        user.id,
        item.sprintId ?? undefined,
      );
  let decision: { action: "create" } | { action: "reopen"; taskId: string };
  try {
    if (bypassActorLimit) {
      assertCanCreateTaskBase({
        role: access.effectiveRole,
        permissions: access.permissions,
        projectStatus: item.project.status,
        sprintState: item.sprint?.state ?? null,
      });
      decision = { action: "create" };
    } else {
      decision = assertCanCreateTask({
        role: access.effectiveRole,
        permissions: access.permissions,
        projectStatus: item.project.status,
        itemSprintId: item.sprintId,
        sprintState: item.sprint?.state ?? null,
        actorTask: actorTask
          ? { id: actorTask.id, status: actorTask.status }
          : null,
        isFixTask,
      });
    }
  } catch (error) {
    wrapPull(error);
  }

  const kind: TaskKind =
    input.kind && isTaskKind(input.kind) && access.isAdmin
      ? input.kind
      : isFixTask
        ? "DEV"
        : taskKindForRole(access.effectiveRole);

  const shouldLockRelatedDev =
    kind === "QA" &&
    ownerId === user.id &&
    sourceTask != null &&
    sourceTask.kind !== "QA";
  if (shouldLockRelatedDev) {
    try {
      assertCanClaimQaTask({
        taskStatus: "IN_QA",
        sourceTaskStatus: sourceTask.status,
      });
    } catch (error) {
      wrapPull(error);
    }
  }

  try {
    if (decision.action === "reopen") {
      const today = bangkokTodayDate();
      const reopenKind: TaskKind =
        actorTask?.kind === "QA" ||
        actorTask?.kind === "DEV" ||
        actorTask?.kind === "PM"
          ? actorTask.kind
          : kind;
      const task = await prisma.task.update({
        where: { id: decision.taskId },
        data: {
          status: defaultTaskStatus(reopenKind),
          ownerId: user.id,
          completedAt: null,
          endDate: null,
          startDate: today,
        },
        include: taskInclude,
      });
      await recordActivity({
        actorId: user.id,
        action: "task.pull",
        targetType: "task",
        targetId: task.id,
        summary: `Reopened ${task.code} after failed QA`,
      });
      revalidateTaskCaches(item.projectId, item.sprintId ?? undefined, task.id);
      revalidatePath(`/backlog/${item.id}`);
      return serializeTask(task);
    }

    const { startDate, status: resolvedStatus } = resolveTaskStartAndStatus(
      kind,
      ownerId,
      input,
    );
    const status: TaskStatus = shouldLockRelatedDev
      ? "EVALUATING"
      : resolvedStatus;
    const now = new Date();
    const inheritedReleaseId =
      item.release?.status === "PLANNED" ? item.release.id : null;

    const latestFailNote =
      isFixTask && !input.description?.trim() && sourceTask
        ? (
            await prisma.taskWorkLog.findFirst({
              where: {
                taskId: sourceTask.id,
                action: { in: ["QA_FAIL", "QA_RESEND_TO_DEV"] },
                note: { not: "" },
              },
              orderBy: { createdAt: "desc" },
              select: { note: true },
            })
          )?.note
        : null;

    const task = await prisma.$transaction(async (tx) => {
      const code = await allocateTaskCode(tx, item.sprintId, item.projectId);
      const created = await tx.task.create({
        data: {
          code,
          backlogItemId: item.id,
          sprintId: item.sprintId,
          projectId: item.projectId,
          releaseId: inheritedReleaseId,
          ownerId,
          sourceTaskId: sourceTask?.id ?? null,
          kind,
          title:
            input.title?.trim() ||
            (isFixTask && sourceTask
              ? `Fix ${item.code} (${sourceTask.code})`
              : defaultTaskTitle(kind, access.effectiveRole)),
          description:
            input.description?.trim() ||
            (latestFailNote
              ? `QA failed (${sourceTask?.code}): ${latestFailNote}`
              : defaultTaskDetails(item)),
          relatedLinks: input.relatedLinks ?? [],
          status,
          startDate,
          endDate: null,
          completedAt: completedAtForStatus(status, now),
        },
        include: taskInclude,
      });
      if (shouldLockRelatedDev && sourceTask) {
        await tx.task.update({
          where: { id: sourceTask.id },
          data: { status: "EVALUATING" },
        });
      }
      return created;
    });
    if (sourceTask) {
      revalidatePath(`/tasks/${sourceTask.id}`);
    }
    await recordActivity({
      actorId: user.id,
      action: "task.pull",
      targetType: "task",
      targetId: task.id,
      summary: `Created ${task.code} for ${item.code}`,
    });
    if (ownerId && ownerId !== user.id) {
      await createNotification({
        userId: ownerId,
        taskId: task.id,
        type: "ISSUE_ASSIGNED",
        title: "Task assigned to you",
        body: `${user.name} assigned ${task.code} (“${item.code}”) to you`,
      });
    }
    revalidateTaskCaches(item.projectId, item.sprintId ?? undefined, task.id);
    revalidatePath(`/backlog/${item.id}`);
    return serializeTask(task);
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      throw new ServiceError(
        "You already have an active task on this backlog item",
        409,
      );
    }
    throw error;
  }
}

export async function createBacklogTasks(
  user: SessionUser,
  backlogItemId: string,
  inputs: TaskCreateInput[],
) {
  if (inputs.length === 0) {
    throw new ServiceError("At least one task is required", 400);
  }
  const workspace = await getCurrentWorkspace();
  const item = await prisma.backlogItem.findFirst({
    where: { id: backlogItemId, project: { workspaceId: workspace.id } },
    include: {
      project: { select: { id: true, status: true } },
      sprint: { select: { id: true, state: true, name: true, number: true } },
      release: { select: { id: true, status: true } },
    },
  });
  if (!item) {
    throw new ServiceError("Backlog item not found", 404);
  }
  const access = await requireProjectPermission(
    user,
    item.projectId,
    "tasks.create",
    "You do not have permission to create tasks in this project",
  );
  assertProjectAcceptsWrites(item.project);
  try {
    assertCanCreateTaskBase({
      role: access.effectiveRole,
      permissions: access.permissions,
      projectStatus: item.project.status,
      sprintState: item.sprint?.state ?? null,
    });
  } catch (error) {
    wrapPull(error);
  }

  const externalOwnerIds = inputs
    .map((input) => (input.ownerId === undefined ? user.id : input.ownerId))
    .filter((id): id is string => id !== null && id !== user.id);
  const validExternalOwners = await resolveValidOwnerIds(externalOwnerIds);
  for (const id of externalOwnerIds) {
    if (!validExternalOwners.has(id)) {
      throw new ServiceError("Assignee not found or inactive", 400);
    }
  }

  const prepared = inputs.map((input) => {
    const ownerId = input.ownerId === undefined ? user.id : input.ownerId;
    const kind: TaskKind =
      input.kind && isTaskKind(input.kind) && access.isAdmin
        ? input.kind
        : taskKindForRole(access.effectiveRole);
    const { startDate, status } = resolveTaskStartAndStatus(
      kind,
      ownerId,
      input,
    );
    return {
      ownerId,
      kind,
      title: input.title?.trim() || defaultTaskTitle(kind, access.effectiveRole),
      description: input.description?.trim() || defaultTaskDetails(item),
      relatedLinks: input.relatedLinks ?? [],
      status,
      startDate,
    };
  });

  const now = new Date();
  const inheritedReleaseId =
    item.release?.status === "PLANNED" ? item.release.id : null;
  const created = await prisma.$transaction(async (tx) => {
    const rows = [];
    for (const draft of prepared) {
      const code = await allocateTaskCode(tx, item.sprintId, item.projectId);
      const task = await tx.task.create({
        data: {
          code,
          backlogItemId: item.id,
          sprintId: item.sprintId,
          projectId: item.projectId,
          releaseId: inheritedReleaseId,
          ownerId: draft.ownerId,
          kind: draft.kind,
          title: draft.title,
          description: draft.description,
          relatedLinks: draft.relatedLinks,
          status: draft.status,
          startDate: draft.startDate,
          endDate: null,
          completedAt: completedAtForStatus(draft.status, now),
        },
        include: taskInclude,
      });
      rows.push(task);
    }
    return rows;
  });

  const first = created[0];
  await recordActivity({
    actorId: user.id,
    action: "task.pull",
    targetType: "task",
    targetId: first.id,
    summary:
      created.length === 1
        ? `Created ${first.code} for ${item.code}`
        : `Created ${created.length} tasks (${created.map((t) => t.code).join(", ")}) for ${item.code}`,
  });
  for (const task of created) {
    if (task.ownerId && task.ownerId !== user.id) {
      await createNotification({
        userId: task.ownerId,
        taskId: task.id,
        type: "ISSUE_ASSIGNED",
        title: "Task assigned to you",
        body: `${user.name} assigned ${task.code} (“${item.code}”) to you`,
      });
    }
    revalidateTaskCaches(item.projectId, item.sprintId ?? undefined, task.id);
  }
  revalidatePath(`/backlog/${item.id}`);
  return created.map(serializeTask);
}

export async function pullBacklogItem(
  user: SessionUser,
  backlogItemId: string,
) {
  return createBacklogTask(user, backlogItemId);
}

export async function updateTaskWorkLogEffort(
  user: SessionUser,
  taskId: string,
  workLogId: string,
  input: { effortMinutes: number },
) {
  const existing = await getTaskRow(taskId);
  const access = await getProjectAccess(user, existing.projectId);
  assertProjectAcceptsWrites(existing.project);

  const workLog = await prisma.taskWorkLog.findFirst({
    where: { id: workLogId, taskId: existing.id },
    include: { actor: { select: userSelect } },
  });
  if (!workLog) {
    throw new ServiceError("Work log entry not found", 404);
  }
  if (!canEditWorkLogEffortWithIam(access, workLog.actorId, user.id)) {
    throw new ServiceError("You do not have permission to edit this effort", 403);
  }

  const effortMinutes = parseTaskEffortMinutes(input.effortMinutes);
  const { updatedLog, updatedTask } = await prisma.$transaction(async (tx) => {
    const log = await tx.taskWorkLog.update({
      where: { id: workLog.id },
      data: { effortMinutes },
      include: { actor: { select: userSelect } },
    });
    const allLogs = await tx.taskWorkLog.findMany({
      where: { taskId: existing.id },
      select: { action: true, role: true, effortMinutes: true },
    });
    const computed = computeTaskEffortFromWorkLogs(existing.kind, allLogs);
    const task = await tx.task.update({
      where: { id: existing.id },
      data: {
        ...(computed.developerEffort !== undefined
          ? { developerEffort: computed.developerEffort }
          : {}),
        ...(computed.qaEffort !== undefined
          ? { qaEffort: computed.qaEffort }
          : {}),
        ...(computed.effort !== undefined ? { effort: computed.effort } : {}),
      },
      include: taskInclude,
    });
    return { updatedLog: log, updatedTask: task };
  });

  await recordActivity({
    actorId: user.id,
    action: "task.effort_update",
    targetType: "task",
    targetId: existing.id,
    summary: `Updated effort on ${existing.code} (round #${workLog.round}): ${workLog.effortMinutes}m → ${effortMinutes}m`,
  });
  revalidateTaskCaches(existing.projectId, existing.sprintId, existing.id);
  for (const ft of existing.followUpTasks) {
    revalidatePath(`/tasks/${ft.id}`);
  }
  if (existing.sourceTaskId) {
    revalidatePath(`/tasks/${existing.sourceTaskId}`);
  }
  revalidatePath(`/backlog/${existing.backlogItemId}`);
  return {
    workLog: {
      id: updatedLog.id,
      taskId: updatedLog.taskId,
      role: updatedLog.role,
      action: updatedLog.action,
      effortMinutes: updatedLog.effortMinutes,
      note: updatedLog.note,
      round: updatedLog.round,
      createdAt: updatedLog.createdAt.toISOString(),
      actor: updatedLog.actor,
    },
    task: serializeTask(updatedTask),
  };
}

export async function updateTask(
  user: SessionUser,
  id: string,
  input: TaskUpdateInput,
) {
  const existing = await getTaskRow(id);
  const access = await getProjectAccess(user, existing.projectId);
  const keys = Object.entries(input).filter(([, value]) => value !== undefined);
  if (keys.length === 0) {
    throw new ServiceError("Nothing to update", 400);
  }
  const wantsOwnerChange = input.ownerId !== undefined;
  const wantsEffortChange =
    input.effortMinutes !== undefined ||
    input.developerEffortHours !== undefined;
  const hasOtherFieldUpdates = keys.some(
    ([key]) =>
      key !== "ownerId" &&
      key !== "effortMinutes" &&
      key !== "developerEffortHours",
  );
  if (hasOtherFieldUpdates) {
    try {
      assertTaskNotLockedForDev({
        status: existing.status,
        allowOverride: access.isAdmin,
      });
      assertCanUpdateTaskFields(
        user,
        existing.ownerId,
        existing.project.status,
        access.permissions,
      );
    } catch (error) {
      wrapPull(error);
    }
  } else {
    assertProjectAcceptsWrites(existing.project);
    try {
      assertTaskNotLockedForDev({
        status: existing.status,
        allowOverride: access.isAdmin,
      });
    } catch (error) {
      wrapPull(error);
    }
  }

  const targetQaBucket =
    input.developerEffortHours !== undefined
      ? false
      : existing.kind === "QA";

  let nextEffortMinutes: number | undefined;
  if (wantsEffortChange) {
    if (!canEditTaskEffortWithIam(access, existing.ownerId, user.id)) {
      throw new ServiceError("You do not have permission to edit this effort", 403);
    }
    const hasSubmittedEffortForBucket = targetQaBucket
      ? existing.qaEffort != null ||
        (existing.kind === "QA" && existing.effort != null)
      : existing.developerEffort != null ||
        (existing.kind !== "QA" && existing.effort != null);
    if (!hasSubmittedEffortForBucket) {
      throw new ServiceError(
        "Effort can only be edited after it has been submitted",
        400,
      );
    }
    nextEffortMinutes =
      input.effortMinutes !== undefined
        ? parseTaskEffortMinutes(input.effortMinutes)
        : parseEffortHours(input.developerEffortHours!);
  }

  let nextOwnerId = existing.ownerId;
  const requestedOwnerId = input.ownerId;
  if (requestedOwnerId !== undefined) {
    if (requestedOwnerId === null) {
      if (!canReleaseTaskWithIam(access, existing.ownerId, user.id)) {
        throw new ServiceError("You cannot release this task", 403);
      }
      nextOwnerId = null;
    } else {
      if (!canAssignTaskWithIam(access, existing.ownerId, user.id)) {
        throw new ServiceError("You cannot assign this task", 403);
      }
      const valid = await resolveValidOwnerIds([requestedOwnerId]);
      if (!valid.has(requestedOwnerId)) {
        throw new ServiceError("Assignee not found or inactive", 400);
      }
      nextOwnerId = requestedOwnerId;
    }
  }

  let startDate = existing.startDate;
  let endDate = existing.endDate;
  const wantsDates =
    input.startDate !== undefined || input.endDate !== undefined;
  if (wantsDates) {
    try {
      if (input.startDate !== undefined) {
        startDate = parseOptionalCalendarDate(input.startDate) ?? null;
      }
      if (input.endDate !== undefined) {
        endDate = parseOptionalCalendarDate(input.endDate) ?? null;
      }
    } catch {
      throw new ServiceError("Invalid calendar date; use YYYY-MM-DD", 400);
    }
  }

  const isReleasingEvaluatingQa =
    wantsOwnerChange &&
    nextOwnerId === null &&
    existing.kind === "QA" &&
    existing.status === "EVALUATING";
  const releasedDevTaskIds = isReleasingEvaluatingQa
    ? existing.qaCheckItems.length > 0
      ? existing.qaCheckItems
          .filter((item) => item.status === "EVALUATING")
          .map((item) => item.devTaskId)
      : existing.sourceTaskId
        ? [existing.sourceTaskId]
        : []
    : [];

  const baseData = {
    ...(input.title !== undefined ? { title: input.title } : {}),
    ...(input.description !== undefined
      ? { description: input.description }
      : {}),
    ...(input.relatedLinks !== undefined
      ? { relatedLinks: input.relatedLinks }
      : {}),
    ...(wantsDates ? { startDate, endDate } : {}),
    ...(wantsOwnerChange ? { ownerId: nextOwnerId } : {}),
    ...(isReleasingEvaluatingQa ? { status: "IN_QA" as TaskStatus } : {}),
  };

  const task =
    wantsEffortChange && nextEffortMinutes !== undefined
      ? await prisma.$transaction(async (tx) => {
          const allLogs = await tx.taskWorkLog.findMany({
            where: { taskId: existing.id },
            orderBy: { createdAt: "desc" },
            select: {
              id: true,
              actorId: true,
              action: true,
              role: true,
              effortMinutes: true,
            },
          });
          const bucketLogs = allLogs.filter(
            (log) => isQaWorkLogEntry(log, existing.kind) === targetQaBucket,
          );
          const ownMatch = bucketLogs.find((log) => log.actorId === user.id);
          const targetLog =
            ownMatch ??
            (hasPermission(access, "tasks.edit_any") ? bucketLogs[0] : undefined);

          if (bucketLogs.length > 0 && !targetLog) {
            throw new ServiceError(
              "You do not have permission to edit this effort",
              403,
            );
          }

          if (isReleasingEvaluatingQa) {
            await tx.qaCheckItem.updateMany({
              where: { qaTaskId: existing.id, status: "EVALUATING" },
              data: { status: "PENDING" },
            });
            if (releasedDevTaskIds.length > 0) {
              await tx.task.updateMany({
                where: {
                  id: { in: releasedDevTaskIds },
                  status: "EVALUATING",
                },
                data: { status: "IN_QA" },
              });
            }
          }

          if (targetLog) {
            await tx.taskWorkLog.update({
              where: { id: targetLog.id },
              data: { effortMinutes: nextEffortMinutes },
            });
            const updatedLogs = allLogs.map((log) =>
              log.id === targetLog.id
                ? { ...log, effortMinutes: nextEffortMinutes }
                : log,
            );
            const computed = computeTaskEffortFromWorkLogs(
              existing.kind,
              updatedLogs,
            );
            return tx.task.update({
              where: { id },
              data: {
                ...baseData,
                ...(computed.developerEffort !== undefined
                  ? { developerEffort: computed.developerEffort }
                  : {}),
                ...(computed.qaEffort !== undefined
                  ? { qaEffort: computed.qaEffort }
                  : {}),
                ...(computed.effort !== undefined
                  ? { effort: computed.effort }
                  : {}),
              },
              include: taskInclude,
            });
          }

          return tx.task.update({
            where: { id },
            data: {
              ...baseData,
              ...(input.effortMinutes !== undefined
                ? effortFieldsForKind(existing.kind, nextEffortMinutes)
                : {
                    developerEffort: nextEffortMinutes,
                    effort: nextEffortMinutes,
                  }),
            },
            include: taskInclude,
          });
        })
      : isReleasingEvaluatingQa
        ? await prisma.$transaction(async (tx) => {
            await tx.qaCheckItem.updateMany({
              where: { qaTaskId: existing.id, status: "EVALUATING" },
              data: { status: "PENDING" },
            });
            if (releasedDevTaskIds.length > 0) {
              await tx.task.updateMany({
                where: {
                  id: { in: releasedDevTaskIds },
                  status: "EVALUATING",
                },
                data: { status: "IN_QA" },
              });
            }
            return tx.task.update({
              where: { id },
              data: baseData,
              include: taskInclude,
            });
          })
        : await prisma.task.update({
            where: { id },
            data: baseData,
            include: taskInclude,
          });

  for (const devId of releasedDevTaskIds) {
    revalidatePath(`/tasks/${devId}`);
  }

  let summary = `Updated task for ${task.backlogItem.code}`;
  if (wantsOwnerChange && !hasOtherFieldUpdates && !wantsEffortChange) {
    summary =
      nextOwnerId === null
        ? `Released ${task.code}`
        : `Assigned ${task.code} to ${task.owner?.name ?? nextOwnerId}`;
  } else if (wantsEffortChange && !hasOtherFieldUpdates && !wantsOwnerChange) {
    summary = `Updated effort on ${task.code} (${nextEffortMinutes}m)`;
  }
  await recordActivity({
    actorId: user.id,
    action: "task.update",
    targetType: "task",
    targetId: task.id,
    summary,
  });
  if (
    wantsOwnerChange &&
    nextOwnerId &&
    nextOwnerId !== existing.ownerId &&
    nextOwnerId !== user.id
  ) {
    await createNotification({
      userId: nextOwnerId,
      taskId: task.id,
      type: "ISSUE_ASSIGNED",
      title: "Task assigned to you",
      body: `${user.name} assigned ${task.code} (“${task.backlogItem.code}”) to you`,
    });
  }
  revalidateTaskCaches(existing.projectId, existing.sprintId, task.id);
  revalidatePath(`/backlog/${existing.backlogItemId}`);
  return serializeTask(task);
}

export async function deleteTask(user: SessionUser, id: string) {
  const existing = await getTaskRow(id);
  const access = await getProjectAccess(user, existing.projectId);
  assertProjectAcceptsWrites(existing.project);
  if (!canDeleteTaskWithIam(access, existing.ownerId, user.id)) {
    throw new ServiceError("You cannot delete this task", 403);
  }
  try {
    assertTaskNotLockedForDev({
      status: existing.status,
      allowOverride: access.isAdmin,
    });
  } catch (error) {
    wrapPull(error);
  }
  await prisma.task.delete({ where: { id } });
  await recordActivity({
    actorId: user.id,
    action: "task.delete",
    targetType: "task",
    targetId: id,
    summary: `Deleted task ${existing.code} for ${existing.backlogItem.code}`,
  });
  revalidateTaskCaches(existing.projectId, existing.sprintId, id);
  revalidatePath(`/backlog/${existing.backlogItemId}`);
  return {
    deleted: true,
    id,
    backlogItemId: existing.backlogItemId,
    sprintId: existing.sprintId,
  };
}

export async function changeTaskStatus(
  user: SessionUser,
  id: string,
  status: TaskStatus,
  input?: {
    effortMinutes?: number;
    developerEffortHours?: number;
    qaEffortMinutes?: number;
    qaEffortHours?: number;
    note?: string;
  },
) {
  const existing = await getTaskRow(id);
  const access = await getProjectAccess(user, existing.projectId);
  try {
    assertCanChangeTaskStatus({
      role: access.effectiveRole,
      permissions: access.permissions,
      ownerId: existing.ownerId,
      userId: user.id,
      from: existing.status,
      to: status,
      projectStatus: existing.project.status,
      sprintState: existing.sprint?.state ?? "",
    });
  } catch (error) {
    wrapPull(error);
  }

  let devEffortUpdate: number | undefined;
  if (status === "IN_QA" && existing.kind === "DEV") {
    const resolvedDevEffort =
      input?.effortMinutes != null
        ? parseTaskEffortMinutes(input.effortMinutes)
        : input?.developerEffortHours != null
          ? parseEffortHours(input.developerEffortHours)
          : existing.developerEffort;
    if (resolvedDevEffort == null) {
      throw new ServiceError(
        "Developer effort is required before handing off to QA",
        400,
      );
    }
    if (
      input?.effortMinutes != null ||
      input?.developerEffortHours != null
    ) {
      devEffortUpdate = resolvedDevEffort;
    }
  }

  let qaEffortUpdate: number | undefined;
  if (status === "DONE" || status === "FAILED_QA") {
    if (!hasPermission(access, "tasks.qa_review")) {
      throw new ServiceError("You do not have permission to record a QA result", 403);
    }
    if (existing.kind === "QA") {
      const linkedTestCases = await prisma.testCase.findMany({
        where: {
          OR: [{ taskId: existing.id }, { backlogItemId: existing.backlogItemId }],
        },
        select: { status: true },
      });
      try {
        assertQaHasTestCases(existing.kind, linkedTestCases.length);
        if (status === "DONE") {
          assertQaTestCasesExecuted(
            existing.kind,
            linkedTestCases.map((tc) => tc.status),
          );
        }
      } catch (error) {
        wrapPull(error);
      }
    }
    const resolvedQaEffort =
      input?.qaEffortMinutes != null
        ? parseTaskEffortMinutes(input.qaEffortMinutes)
        : input?.qaEffortHours != null
          ? parseEffortHours(input.qaEffortHours)
          : input?.effortMinutes != null
            ? parseTaskEffortMinutes(input.effortMinutes)
            : existing.qaEffort;
    if (resolvedQaEffort == null) {
      throw new ServiceError(
        "QA effort is required to record QA result",
        400,
      );
    }
    if (
      input?.qaEffortMinutes != null ||
      input?.qaEffortHours != null ||
      input?.effortMinutes != null
    ) {
      qaEffortUpdate = resolvedQaEffort;
    }
  }

  const now = new Date();
  const today = bangkokTodayDate(now);
  const task = await prisma.$transaction(async (tx) => {
    const updated = await tx.task.update({
      where: { id },
      data: {
        status,
        completedAt: completedAtForStatus(status, now),
        ...(status === "DONE" ? { endDate: today } : {}),
        ...(devEffortUpdate !== undefined
          ? { developerEffort: devEffortUpdate, effort: devEffortUpdate }
          : {}),
        ...(qaEffortUpdate !== undefined
          ? { qaEffort: qaEffortUpdate, effort: qaEffortUpdate }
          : {}),
      },
      include: taskInclude,
    });
    if (
      existing.kind === "QA" &&
      (status === "DONE" || status === "FAILED_QA")
    ) {
      if (existing.sourceTaskId) {
        await tx.task.update({
          where: { id: existing.sourceTaskId },
          data: {
            status,
            completedAt: completedAtForStatus(status, now),
            ...(status === "DONE" ? { endDate: today } : {}),
          },
        });
      }
      await syncBacklogItemStatusAfterQa(
        tx,
        existing.backlogItemId,
        status === "DONE" ? "pass" : "fail",
      );
    }
    return updated;
  });
  if (
    existing.kind === "QA" &&
    existing.sourceTaskId &&
    (status === "DONE" || status === "FAILED_QA")
  ) {
    revalidatePath(`/tasks/${existing.sourceTaskId}`);
  }

  if (status === "DONE" || status === "FAILED_QA") {
    const noteSuffix = input?.note?.trim() ? `: ${input.note.trim()}` : "";
    const notifyIds = new Set<string>();
    if (existing.ownerId && existing.ownerId !== user.id) {
      notifyIds.add(existing.ownerId);
    }
    if (status === "FAILED_QA") {
      if (existing.sourceTask?.ownerId && existing.sourceTask.ownerId !== user.id) {
        notifyIds.add(existing.sourceTask.ownerId);
      } else {
        const developerTasks = await prisma.task.findMany({
          where: {
            backlogItemId: existing.backlogItemId,
            kind: "DEV",
            ownerId: { not: null },
          },
          select: { ownerId: true },
        });
        for (const row of developerTasks) {
          if (row.ownerId && row.ownerId !== user.id) notifyIds.add(row.ownerId);
        }
      }
    }
    if (notifyIds.size > 0) {
      await notifyUsers([...notifyIds], {
        taskId: task.id,
        type: status === "DONE" ? "TASK_QA_PASSED" : "TASK_QA_FAILED",
        title: status === "DONE" ? "QA passed" : "QA failed",
        body:
          status === "DONE"
            ? `QA passed “${task.backlogItem.code}”${noteSuffix}`
            : `QA failed “${task.backlogItem.code}” — return to development${noteSuffix}`,
      });
    }
  }

  if (devEffortUpdate !== undefined) {
    await appendTaskWorkLog(prisma, {
      taskId: task.id,
      backlogItemId: existing.backlogItemId,
      sprintId: existing.sprintId,
      projectId: existing.projectId,
      actorId: user.id,
      role: access.effectiveRole,
      action: "DEV_HANDOFF",
      effortMinutes: devEffortUpdate,
      note: input?.note,
    });
  } else if (qaEffortUpdate !== undefined) {
    await appendTaskWorkLog(prisma, {
      taskId: task.id,
      backlogItemId: existing.backlogItemId,
      sprintId: existing.sprintId,
      projectId: existing.projectId,
      actorId: user.id,
      role: access.effectiveRole,
      action: status === "DONE" ? "QA_PASS" : "QA_FAIL",
      effortMinutes: qaEffortUpdate,
      note: input?.note,
    });
  }

  await recordActivity({
    actorId: user.id,
    action: "task.status",
    targetType: "task",
    targetId: task.id,
    summary: `Moved ${task.backlogItem.code} to ${status}`,
  });
  revalidateTaskCaches(existing.projectId, existing.sprintId, task.id);
  return serializeTask(task);
}

export async function handoffTaskToQa(
  user: SessionUser,
  id: string,
  input: { developerEffortHours?: number },
) {
  const existing = await getTaskRow(id);
  const access = await getProjectAccess(user, existing.projectId);
  let nextStatus: TaskStatus;
  try {
    nextStatus = assertCanHandoffToQa({
      role: access.effectiveRole,
      permissions: access.permissions,
      ownerId: existing.ownerId,
      userId: user.id,
      from: existing.status,
      projectStatus: existing.project.status,
      sprintState: existing.sprint?.state ?? "",
    });
  } catch (error) {
    wrapPull(error);
  }

  const developerEffort =
    input.developerEffortHours !== undefined
      ? parseEffortHours(input.developerEffortHours)
      : undefined;

  const task = await prisma.task.update({
    where: { id },
    data: {
      status: nextStatus,
      ...(developerEffort !== undefined ? { developerEffort } : {}),
    },
    include: taskInclude,
  });
  await recordActivity({
    actorId: user.id,
    action: "task.qa_handoff",
    targetType: "task",
    targetId: task.id,
    summary: `Handed ${task.backlogItem.code} to QA`,
  });
  const qaRecipients = await listProjectUserIdsWithAnyPermission(
    existing.projectId,
    ["tasks.qa_review"],
    user.id,
  );
  if (qaRecipients.length > 0) {
    await notifyUsers(qaRecipients, {
      taskId: task.id,
      type: "ISSUE_STATUS_CHANGED",
      title: "Task ready for QA",
      body: `${user.name} sent ${task.code} (“${task.backlogItem.code}”) to QA`,
    });
  }
  revalidateTaskCaches(existing.projectId, existing.sprintId, task.id);
  return serializeTask(task);
}

export async function recordTaskQaResult(
  user: SessionUser,
  id: string,
  input: {
    result: QaResult;
    qaEffortHours?: number;
    qaEffortMinutes?: number;
    note?: string;
    targetDevTaskId?: string;
  },
) {
  const existing = await getTaskRow(id);
  const access = await getProjectAccess(user, existing.projectId);
  let nextStatus: TaskStatus;
  try {
    nextStatus = assertCanRecordQaResult({
      role: access.effectiveRole,
      permissions: access.permissions,
      from: existing.status,
      result: input.result,
      projectStatus: existing.project.status,
      sprintState: existing.sprint?.state ?? "",
    });
  } catch (error) {
    wrapPull(error);
  }

  const qaEffort =
    input.qaEffortMinutes != null
      ? parseTaskEffortMinutes(input.qaEffortMinutes)
      : parseEffortHours(input.qaEffortHours!);
  if (existing.kind === "QA") {
    const linkedTestCases = await prisma.testCase.findMany({
      where: {
        OR: [{ taskId: existing.id }, { backlogItemId: existing.backlogItemId }],
      },
      select: { status: true },
    });
    try {
      assertQaHasTestCases(existing.kind, linkedTestCases.length);
      if (input.result === "pass") {
        assertQaTestCasesExecuted(
          existing.kind,
          linkedTestCases.map((tc) => tc.status),
        );
      }
    } catch (error) {
      wrapPull(error);
    }
  }
  const hasCheckItems =
    existing.kind === "QA" && existing.qaCheckItems.length > 0;
  let targetDevTaskId: string | null = existing.sourceTaskId;
  let targetDevCode: string | null = existing.sourceTask?.code ?? null;
  let targetDevOwnerId: string | null = existing.sourceTask?.ownerId ?? null;
  if (existing.kind === "QA") {
    try {
      targetDevTaskId = resolveQaCheckTarget({
        targetDevTaskId: input.targetDevTaskId,
        checkItems: existing.qaCheckItems.map((item) => ({
          devTaskId: item.devTaskId,
          status: item.status,
        })),
        fallbackSourceTaskId: existing.sourceTaskId,
      });
    } catch (error) {
      wrapPull(error);
    }
    if (hasCheckItems && targetDevTaskId) {
      const matched = existing.qaCheckItems.find(
        (item) => item.devTaskId === targetDevTaskId,
      );
      targetDevCode = matched?.devTask.code ?? targetDevCode;
      targetDevOwnerId = matched?.devTask.ownerId ?? targetDevOwnerId;
    }
  }

  const now = new Date();
  const today = bangkokTodayDate(now);
  const lockedDevTaskIds: string[] = [];
  const task = await prisma.$transaction(async (tx) => {
    let qaNextStatus: TaskStatus = nextStatus;
    let nextQaEffort = qaEffort;
    if (hasCheckItems && targetDevTaskId) {
      await tx.qaCheckItem.update({
        where: {
          qaTaskId_devTaskId: {
            qaTaskId: existing.id,
            devTaskId: targetDevTaskId,
          },
        },
        data: {
          status: input.result === "pass" ? "PASSED" : "FAILED",
          note: input.note?.trim() ?? "",
          reviewedAt: now,
          reviewedById: user.id,
        },
      });
      const updatedStatuses = existing.qaCheckItems.map((item) =>
        item.devTaskId === targetDevTaskId
          ? input.result === "pass"
            ? "PASSED"
            : "FAILED"
          : item.status,
      );
      const derived = deriveQaTaskStatusFromChecks(updatedStatuses);
      qaNextStatus = derived ?? "EVALUATING";
      nextQaEffort = (existing.qaEffort ?? 0) + qaEffort;
      if (qaNextStatus === "EVALUATING") {
        const remainingPendingIds = existing.qaCheckItems
          .filter(
            (item) =>
              item.devTaskId !== targetDevTaskId && item.status === "PENDING",
          )
          .map((item) => item.devTaskId);
        if (remainingPendingIds.length > 0) {
          await tx.qaCheckItem.updateMany({
            where: {
              qaTaskId: existing.id,
              devTaskId: { in: remainingPendingIds },
              status: "PENDING",
            },
            data: { status: "EVALUATING" },
          });
          await tx.task.updateMany({
            where: {
              id: { in: remainingPendingIds },
              status: "IN_QA",
            },
            data: { status: "EVALUATING" },
          });
          lockedDevTaskIds.push(...remainingPendingIds);
        }
      }
    }
    const updated = await tx.task.update({
      where: { id },
      data: {
        status: qaNextStatus,
        qaEffort: nextQaEffort,
        effort: nextQaEffort,
        ...(existing.ownerId == null ? { ownerId: user.id } : {}),
        endDate: qaNextStatus === "DONE" ? today : existing.endDate,
        completedAt:
          qaNextStatus === "DONE" || qaNextStatus === "FAILED_QA"
            ? completedAtForStatus(qaNextStatus, now)
            : null,
      },
      include: taskInclude,
    });
    if (existing.kind === "QA") {
      if (targetDevTaskId) {
        await tx.task.update({
          where: { id: targetDevTaskId },
          data: {
            status: nextStatus,
            ...(input.result === "pass" ? { endDate: today } : {}),
            completedAt: completedAtForQaResult(input.result, now),
          },
        });
      }
      await syncBacklogItemStatusAfterQa(
        tx,
        existing.backlogItemId,
        input.result,
      );
    }
    return updated;
  });
  if (existing.kind === "QA" && targetDevTaskId) {
    revalidatePath(`/tasks/${targetDevTaskId}`);
  }
  for (const devId of lockedDevTaskIds) {
    revalidatePath(`/tasks/${devId}`);
  }

  const noteSuffix = input.note?.trim() ? `: ${input.note.trim()}` : "";
  const targetPrefix =
    hasCheckItems && existing.qaCheckItems.length > 1 && targetDevCode
      ? `[${targetDevCode}] `
      : "";
  const notifyIds = new Set<string>();
  if (existing.ownerId && existing.ownerId !== user.id) {
    notifyIds.add(existing.ownerId);
  }
  if (input.result === "fail") {
    if (targetDevOwnerId && targetDevOwnerId !== user.id) {
      notifyIds.add(targetDevOwnerId);
    } else if (!hasCheckItems) {
      const developerTasks = await prisma.task.findMany({
        where: {
          backlogItemId: existing.backlogItemId,
          kind: "DEV",
          ownerId: { not: null },
        },
        select: { ownerId: true },
      });
      for (const row of developerTasks) {
        if (row.ownerId && row.ownerId !== user.id) notifyIds.add(row.ownerId);
      }
    }
  }
  if (notifyIds.size > 0) {
    await notifyUsers([...notifyIds], {
      taskId: task.id,
      type: input.result === "pass" ? "TASK_QA_PASSED" : "TASK_QA_FAILED",
      title: input.result === "pass" ? "QA passed" : "QA failed",
      body:
        input.result === "pass"
          ? `QA passed “${task.backlogItem.code}” ${targetPrefix}${noteSuffix}`.trim()
          : `QA failed “${task.backlogItem.code}” ${targetPrefix}— return to development${noteSuffix}`,
    });
  }

  await appendTaskWorkLog(prisma, {
    taskId: task.id,
    backlogItemId: existing.backlogItemId,
    sprintId: existing.sprintId,
    projectId: existing.projectId,
    actorId: user.id,
    role: access.effectiveRole,
    action: input.result === "pass" ? "QA_PASS" : "QA_FAIL",
    effortMinutes: qaEffort,
    note: `${targetPrefix}${input.note?.trim() ?? ""}`.trim() || undefined,
  });

  await recordActivity({
    actorId: user.id,
    action: "task.qa_result",
    targetType: "task",
    targetId: task.id,
    summary:
      input.result === "pass"
        ? `Passed QA on ${task.backlogItem.code} ${targetPrefix}(${qaEffort} min)`
        : `Failed QA on ${task.backlogItem.code} ${targetPrefix}(${qaEffort} min)${noteSuffix}`,
  });
  revalidateTaskCaches(existing.projectId, existing.sprintId, task.id);
  revalidatePath(`/backlog/${existing.backlogItemId}`);
  return serializeTask(task);
}
export async function completeDevTask(
  user: SessionUser,
  id: string,
  input: { effortMinutes: number },
) {
  const existing = await getTaskRow(id);
  const access = await getProjectAccess(user, existing.projectId);
  try {
    assertCanUpdateTaskFields(
      user,
      existing.ownerId,
      existing.project.status,
      access.permissions,
    );
  } catch (error) {
    wrapPull(error);
  }
  if (existing.kind === "QA") {
    throw new ServiceError("Record a QA result on a QA task", 400);
  }
  try {
    assertTaskNotLockedForDev({
      status: existing.status,
      allowOverride: access.isAdmin,
    });
  } catch (error) {
    wrapPull(error);
  }
  let nextStatus: TaskStatus;
  try {
    nextStatus = nextStatusAfterDevComplete(existing.status);
  } catch (error) {
    wrapPull(error);
  }
  if (existing.sprint?.state !== "ACTIVE") {
    throw new ServiceError(
      "Task can only change while the sprint is active",
      400,
    );
  }
  const effort = parseTaskEffortMinutes(input.effortMinutes);
  const task = await prisma.task.update({
    where: { id },
    data: {
      status: nextStatus,
      ...effortFieldsForKind("DEV", effort),
    },
    include: taskInclude,
  });
  await appendTaskWorkLog(prisma, {
    taskId: task.id,
    backlogItemId: existing.backlogItemId,
    sprintId: existing.sprintId,
    projectId: existing.projectId,
    actorId: user.id,
    role: access.effectiveRole,
    action: "DEV_COMPLETE",
    effortMinutes: effort,
  });

  await recordActivity({
    actorId: user.id,
    action: "task.complete_dev",
    targetType: "task",
    targetId: task.id,
    summary: `Completed ${task.code} and moved to Deploy UAT pending (${effort} min)`,
  });
  revalidateTaskCaches(existing.projectId, existing.sprintId, task.id);
  revalidatePath(`/backlog/${existing.backlogItemId}`);
  return serializeTask(task);
}

/**
 * Hand a DEV/PM task to QA without requiring any TestCase:
 * - PBI → creates an unassigned QA task linked via `sourceTaskId`.
 * - BUG created by QA → creates a QA task assigned to the bug creator linked via `sourceTaskId`.
 */
export async function sendTaskToQa(
  user: SessionUser,
  id: string,
  input: { effortMinutes: number; note?: string; title?: string },
) {
  const existing = await getTaskRow(id);
  const access = await getProjectAccess(user, existing.projectId);
  if (!canHandoffToQaWithIam(access, existing.ownerId, user.id)) {
    throw new ServiceError("You do not have permission to hand off to QA", 403);
  }
  assertProjectAcceptsWrites(existing.project);
  if (existing.kind === "QA") {
    throw new ServiceError("QA tasks cannot be sent to QA again", 400);
  }
  try {
    assertTaskNotLockedForDev({
      status: existing.status,
      allowOverride: access.isAdmin,
    });
  } catch (error) {
    wrapPull(error);
  }
  if (existing.sprint?.state !== "ACTIVE") {
    throw new ServiceError(
      "Task can only change while the sprint is active",
      400,
    );
  }
  if (
    existing.status !== "DEPLOY_UAT_PENDING" &&
    existing.status !== "IN_PROGRESS" &&
    existing.status !== "TODO"
  ) {
    throw new ServiceError(
      "Task must be in progress or awaiting UAT deploy before sending to QA",
      400,
    );
  }
  const nextDevStatus: TaskStatus = "IN_QA";
  const effort = parseTaskEffortMinutes(input.effortMinutes);
  const backlogMeta = await prisma.backlogItem.findFirst({
    where: { id: existing.backlogItemId },
    select: {
      id: true,
      code: true,
      title: true,
      kind: true,
      description: true,
      createdById: true,
      createdBy: { select: { id: true, name: true, role: true } },
      releaseId: true,
      release: { select: { id: true, status: true } },
    },
  });
  if (!backlogMeta) {
    throw new ServiceError("Backlog item not found", 404);
  }

  const isBugFromQa =
    backlogMeta.kind === "BUG" && backlogMeta.createdBy?.role === "QA";
  const qaOwnerId = isBugFromQa ? backlogMeta.createdById : null;
  const today = bangkokTodayDate();

  const alreadyLoggedDevEffort =
    existing.status === "DEPLOY_UAT_PENDING" &&
    existing.effort != null &&
    existing.effort > 0;
  const result = await prisma.$transaction(async (tx) => {
    const updatedDev = await tx.task.update({
      where: { id: existing.id },
      data: {
        status: nextDevStatus,
        ...(alreadyLoggedDevEffort ? {} : effortFieldsForKind("DEV", effort)),
      },
      include: taskInclude,
    });
    if (!isBugFromQa) {
      const waitingQa = await tx.task.findFirst({
        where: {
          backlogItemId: existing.backlogItemId,
          sprintId: existing.sprintId,
          kind: "QA",
          status: "IN_QA",
          ownerId: null,
        },
        orderBy: { createdAt: "desc" },
        select: { id: true, code: true },
      });
      if (waitingQa) {
        const stillOpen = await tx.task.updateMany({
          where: {
            id: waitingQa.id,
            status: "IN_QA",
            ownerId: null,
          },
          data: { updatedAt: new Date() },
        });
        if (stillOpen.count === 1) {
          await tx.qaCheckItem.upsert({
            where: {
              qaTaskId_devTaskId: {
                qaTaskId: waitingQa.id,
                devTaskId: existing.id,
              },
            },
            create: {
              qaTaskId: waitingQa.id,
              devTaskId: existing.id,
              status: "PENDING",
              note: input.note?.trim() ?? "",
            },
            update: {
              status: "PENDING",
              note: input.note?.trim() ?? "",
              reviewedAt: null,
              reviewedById: null,
            },
          });
          const qaTask = await tx.task.findUniqueOrThrow({
            where: { id: waitingQa.id },
            include: taskInclude,
          });
          return { updatedDev, qaTask, reusedQaTask: true };
        }
      }
    }
    const qaCode = await allocateTaskCode(
      tx,
      existing.sprintId,
      existing.projectId,
    );
    const defaultTitle = isBugFromQa
      ? `Retest ${backlogMeta.code} (${existing.code})`
      : `QA ${backlogMeta.code} (${existing.code})`;
    const inheritedReleaseId =
      backlogMeta.release?.status === "PLANNED" ? backlogMeta.release.id : null;
    const createdQa = await tx.task.create({
      data: {
        code: qaCode,
        backlogItemId: existing.backlogItemId,
        sprintId: existing.sprintId,
        projectId: existing.projectId,
        releaseId: inheritedReleaseId,
        ownerId: qaOwnerId,
        sourceTaskId: existing.id,
        kind: "QA",
        title: input.title?.trim() || defaultTitle,
        description: input.note?.trim() || existing.description || backlogMeta.description || backlogMeta.title,
        relatedLinks: existing.relatedLinks,
        status: "IN_QA",
        startDate: today,
        endDate: null,
        completedAt: null,
      },
      select: { id: true },
    });
    await tx.qaCheckItem.create({
      data: {
        qaTaskId: createdQa.id,
        devTaskId: existing.id,
        status: "PENDING",
        note: input.note?.trim() ?? "",
      },
    });
    const qaTask = await tx.task.findUniqueOrThrow({
      where: { id: createdQa.id },
      include: taskInclude,
    });
    return { updatedDev, qaTask, reusedQaTask: false };
  });

  if (qaOwnerId && qaOwnerId !== user.id) {
    await createNotification({
      userId: qaOwnerId,
      taskId: result.qaTask.id,
      type: "ISSUE_ASSIGNED",
      title: "Bug ready for retest",
      body: `${existing.code} on “${backlogMeta.code}” was sent back to you for QA`,
    });
  } else if (!qaOwnerId) {
    const qaRecipients = await listProjectUserIdsWithAnyPermission(
      existing.projectId,
      ["tasks.qa_review"],
      user.id,
    );
    if (qaRecipients.length > 0) {
      await notifyUsers(qaRecipients, {
        taskId: result.qaTask.id,
        type: "ISSUE_STATUS_CHANGED",
        title: "Task ready for QA",
        body: result.reusedQaTask
          ? `${user.name} added ${existing.code} to waiting QA task ${result.qaTask.code} (“${backlogMeta.code}”)`
          : `${user.name} sent ${existing.code} (“${backlogMeta.code}”) to QA`,
      });
    }
  }

  if (!alreadyLoggedDevEffort) {
    await appendTaskWorkLog(prisma, {
      taskId: existing.id,
      backlogItemId: existing.backlogItemId,
      sprintId: existing.sprintId,
      projectId: existing.projectId,
      actorId: user.id,
      role: access.effectiveRole,
      action: "DEV_HANDOFF",
      effortMinutes: effort,
      note: input.note,
    });
  }

  await recordActivity({
    actorId: user.id,
    action: "task.qa_handoff",
    targetType: "task",
    targetId: existing.id,
    summary: isBugFromQa
      ? `Sent ${existing.code} back to bug owner ${backlogMeta.createdBy?.name ?? ""} as ${result.qaTask.code}`
      : result.reusedQaTask
        ? `Added ${existing.code} to waiting QA task ${result.qaTask.code}`
        : `Created unassigned QA task ${result.qaTask.code} from ${existing.code}`,
  });

  revalidateTaskCaches(existing.projectId, existing.sprintId, existing.id);
  revalidatePath(`/tasks/${result.qaTask.id}`);
  revalidatePath(`/backlog/${existing.backlogItemId}`);

  return {
    task: serializeTask(result.updatedDev),
    qaTask: serializeTask(result.qaTask),
    reusedQaTask: result.reusedQaTask,
  };
}

/** Claim an unassigned task so it is owned by the current user. */
export async function claimTask(user: SessionUser, id: string) {
  const existing = await getTaskRow(id);
  const access = await getProjectAccess(user, existing.projectId);
  assertProjectAcceptsWrites(existing.project);
  if (existing.ownerId !== null) {
    throw new ServiceError("This task is already assigned", 409);
  }
  if (!canClaimTaskWithIam(access, existing.ownerId)) {
    throw new ServiceError("You cannot claim this task", 403);
  }
  if (existing.kind === "QA") {
    try {
      assertCanClaimQaTask({
        taskStatus: existing.status,
        sourceTaskStatus: existing.sourceTask?.status ?? null,
        checkItemDevStatuses:
          existing.qaCheckItems.length > 0
            ? existing.qaCheckItems.map((item) => item.devTask.status)
            : undefined,
      });
    } catch (error) {
      wrapPull(error);
    }
  }
  const shouldMoveToEvaluating = existing.kind === "QA";
  const hasCheckItems =
    shouldMoveToEvaluating && existing.qaCheckItems.length > 0;
  const linkedDevTasks = hasCheckItems
    ? existing.qaCheckItems.map((item) => item.devTask)
    : existing.sourceTask
      ? [existing.sourceTask]
      : [];
  const linkedDevTaskIds = linkedDevTasks.map((t) => t.id);

  const task = await prisma.$transaction(async (tx) => {
    const claimed = await tx.task.updateMany({
      where: {
        id: existing.id,
        ownerId: null,
        ...(shouldMoveToEvaluating ? { status: "IN_QA" } : {}),
      },
      data: {
        ownerId: user.id,
        ...(shouldMoveToEvaluating ? { status: "EVALUATING" } : {}),
      },
    });
    if (claimed.count === 0) {
      throw new ServiceError(
        shouldMoveToEvaluating
          ? "Task is already assigned or no longer in Ready to SIT"
          : "This task is already assigned",
        409,
      );
    }
    if (shouldMoveToEvaluating && linkedDevTaskIds.length > 0) {
      if (hasCheckItems) {
        await tx.qaCheckItem.updateMany({
          where: { qaTaskId: existing.id, status: "PENDING" },
          data: { status: "EVALUATING" },
        });
        await tx.task.updateMany({
          where: {
            id: { in: linkedDevTaskIds },
            status: "IN_QA",
          },
          data: { status: "EVALUATING" },
        });
      } else {
        const locked = await tx.task.updateMany({
          where: {
            id: linkedDevTaskIds[0],
            status: "IN_QA",
          },
          data: { status: "EVALUATING" },
        });
        if (locked.count === 0) {
          throw new ServiceError(
            "Related task must be in Ready to SIT before QA can claim it",
            409,
          );
        }
      }
    }
    return tx.task.findUniqueOrThrow({
      where: { id: existing.id },
      include: taskInclude,
    });
  });
  if (shouldMoveToEvaluating && linkedDevTasks.length > 0) {
    const notifiedOwners = new Set<string>();
    for (const dev of linkedDevTasks) {
      if (dev.ownerId && dev.ownerId !== user.id && !notifiedOwners.has(dev.ownerId)) {
        notifiedOwners.add(dev.ownerId);
        await createNotification({
          userId: dev.ownerId,
          taskId: dev.id,
          type: "ISSUE_STATUS_CHANGED",
          title: "QA started evaluating",
          body: `${user.name} claimed ${task.code} — ${dev.code} is now evaluating and locked`,
        });
      }
    }
  }
  await recordActivity({
    actorId: user.id,
    action: "task.update",
    targetType: "task",
    targetId: task.id,
    summary: shouldMoveToEvaluating
      ? `Claimed ${task.code} and moved to Evaluating`
      : `Claimed ${task.code}`,
  });
  revalidateTaskCaches(existing.projectId, existing.sprintId, task.id);
  for (const devId of linkedDevTaskIds) {
    revalidatePath(`/tasks/${devId}`);
  }
  revalidatePath(`/backlog/${existing.backlogItemId}`);
  return serializeTask(task);
}

/**
 * QA fails a QA task (requiring at least one linked TestCase) and resends it
 * back to the exact paired developer task (`sourceTaskId`), leaving other devs untouched.
 */
export async function resendTaskToDeveloper(
  user: SessionUser,
  id: string,
  input: { qaEffortMinutes: number; note: string; targetDevTaskId?: string },
) {
  const existing = await getTaskRow(id);
  const access = await getProjectAccess(user, existing.projectId);
  let nextQaStatus: TaskStatus;
  try {
    nextQaStatus = assertCanRecordQaResult({
      role: access.effectiveRole,
      permissions: access.permissions,
      from: existing.status,
      result: "fail",
      projectStatus: existing.project.status,
      sprintState: existing.sprint?.state ?? "",
    });
  } catch (error) {
    wrapPull(error);
  }
  const tcCount = await prisma.testCase.count({
    where: {
      OR: [{ taskId: existing.id }, { backlogItemId: existing.backlogItemId }],
    },
  });
  try {
    assertQaHasTestCases(existing.kind, tcCount);
  } catch (error) {
    wrapPull(error);
  }
  const qaEffort = parseTaskEffortMinutes(input.qaEffortMinutes);
  const note = input.note.trim();
  if (!note) {
    throw new ServiceError("Add a note explaining what failed", 400);
  }

  const hasCheckItems = existing.qaCheckItems.length > 0;
  let resolvedTargetId: string | null = existing.sourceTaskId;
  try {
    resolvedTargetId = resolveQaCheckTarget({
      targetDevTaskId: input.targetDevTaskId,
      checkItems: existing.qaCheckItems.map((item) => ({
        devTaskId: item.devTaskId,
        status: item.status,
      })),
      fallbackSourceTaskId: existing.sourceTaskId,
    });
  } catch (error) {
    wrapPull(error);
  }

  const fallbackDev = resolvedTargetId
    ? null
    : await prisma.task.findFirst({
        where: {
          backlogItemId: existing.backlogItemId,
          kind: "DEV",
        },
        orderBy: { updatedAt: "desc" },
        select: { id: true, ownerId: true, code: true },
      });
  const targetDevTaskId = resolveDevTaskTargetId(
    resolvedTargetId,
    fallbackDev?.id,
  );

  const now = new Date();
  const lockedDevTaskIds: string[] = [];
  const { qaTask, devTask } = await prisma.$transaction(async (tx) => {
    let qaFinalStatus: TaskStatus = nextQaStatus;
    let nextQaEffort = qaEffort;
    if (hasCheckItems && targetDevTaskId) {
      await tx.qaCheckItem.update({
        where: {
          qaTaskId_devTaskId: {
            qaTaskId: existing.id,
            devTaskId: targetDevTaskId,
          },
        },
        data: {
          status: "FAILED",
          note,
          reviewedAt: now,
          reviewedById: user.id,
        },
      });
      const updatedStatuses = existing.qaCheckItems.map((item) =>
        item.devTaskId === targetDevTaskId ? "FAILED" : item.status,
      );
      const derived = deriveQaTaskStatusFromChecks(updatedStatuses);
      qaFinalStatus = derived ?? "EVALUATING";
      nextQaEffort = (existing.qaEffort ?? 0) + qaEffort;
      if (qaFinalStatus === "EVALUATING") {
        const remainingPendingIds = existing.qaCheckItems
          .filter(
            (item) =>
              item.devTaskId !== targetDevTaskId && item.status === "PENDING",
          )
          .map((item) => item.devTaskId);
        if (remainingPendingIds.length > 0) {
          await tx.qaCheckItem.updateMany({
            where: {
              qaTaskId: existing.id,
              devTaskId: { in: remainingPendingIds },
              status: "PENDING",
            },
            data: { status: "EVALUATING" },
          });
          await tx.task.updateMany({
            where: {
              id: { in: remainingPendingIds },
              status: "IN_QA",
            },
            data: { status: "EVALUATING" },
          });
          lockedDevTaskIds.push(...remainingPendingIds);
        }
      }
    }
    const updatedQa = await tx.task.update({
      where: { id: existing.id },
      data: {
        status: qaFinalStatus,
        qaEffort: nextQaEffort,
        effort: nextQaEffort,
        ...(existing.ownerId == null ? { ownerId: user.id } : {}),
        completedAt:
          qaFinalStatus === "FAILED_QA" || qaFinalStatus === "DONE"
            ? completedAtForStatus(qaFinalStatus, now)
            : null,
      },
      include: taskInclude,
    });
    const failedDev = targetDevTaskId
      ? await tx.task.update({
          where: { id: targetDevTaskId },
          data: {
            status: "FAILED_QA",
            completedAt: null,
          },
          include: taskInclude,
        })
      : null;
    await syncBacklogItemStatusAfterQa(tx, existing.backlogItemId, "fail");
    return { qaTask: updatedQa, devTask: failedDev };
  });
  for (const devId of lockedDevTaskIds) {
    revalidatePath(`/tasks/${devId}`);
  }

  const targetPrefix =
    hasCheckItems && existing.qaCheckItems.length > 1 && devTask?.code
      ? `[${devTask.code}] `
      : "";

  if (devTask?.ownerId && devTask.ownerId !== user.id) {
    await createNotification({
      userId: devTask.ownerId,
      taskId: devTask.id,
      type: "TASK_QA_FAILED",
      title: "QA failed — sent back to you",
      body: `${existing.backlogItem.code} (${devTask.code}): ${note}`,
    });
  }

  await appendTaskWorkLog(prisma, {
    taskId: existing.id,
    backlogItemId: existing.backlogItemId,
    sprintId: existing.sprintId,
    projectId: existing.projectId,
    actorId: user.id,
    role: access.effectiveRole,
    action: "QA_RESEND_TO_DEV",
    effortMinutes: qaEffort,
    note: `${targetPrefix}${note}`,
  });

  await recordActivity({
    actorId: user.id,
    action: "task.qa_result",
    targetType: "task",
    targetId: existing.id,
    summary: `Failed QA on ${existing.backlogItem.code} ${targetPrefix}(${qaEffort} min): ${note}`,
  });

  revalidateTaskCaches(existing.projectId, existing.sprintId, existing.id);
  if (devTask) revalidatePath(`/tasks/${devTask.id}`);
  revalidatePath(`/backlog/${existing.backlogItemId}`);

  return {
    task: serializeTask(qaTask),
    devTask: devTask ? serializeTask(devTask) : null,
  };
}
