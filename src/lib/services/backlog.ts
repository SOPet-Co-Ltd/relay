import { recordActivity } from "@/lib/activity-log";
import { allocateIssueCode } from "@/lib/allocate-issue-code";
import {
  countPlannedTasks,
  sprintScopedTaskStatuses,
} from "@/lib/backlog-progress";
import {
  summarizeBacklogTaskEffort,
  taskEffortBreakdown,
} from "@/lib/backlog-effort";
import { formatCalendarDateString } from "@/lib/bangkok-calendar";
import {
  BacklogRankError,
  idsInRankOrder,
  isOnMasterBacklog,
  moveIdRelative,
  moveIdToRank,
  nextAppendRank,
  rankPatches,
} from "@/lib/backlog-rank";
import { prisma } from "@/lib/db";
import {
  BUG_BACKLOG_FIELD_ERROR_MESSAGES,
  createBugBacklogFieldError,
} from "@/lib/create-issue-validation";
import { createNotification, notifyUsers } from "@/lib/notifications";
import { revalidateIssueCaches } from "@/lib/revalidate-issues";
import { parseReportingEffortMinutes } from "@/lib/ticket-workflow";
import {
  BacklogNameValidationError,
  mergeBacklogNameParts,
  resolveBacklogNameForCreate,
  resolveBacklogNameForUpdate,
} from "@/lib/backlog-name";
import { hasAnyPermission, hasPermission } from "@/lib/iam";
import { type SessionUser } from "@/lib/permissions";
import {
  assignBacklogItems,
  unassignBacklogItems,
} from "@/lib/services/sprints";
import { setBacklogItemRelease } from "@/lib/services/releases";
import { ServiceError } from "@/lib/services/errors";
import {
  assertProjectAcceptsWrites,
  getProject,
  getProjectAccess,
  listProjectUserIdsWithAnyPermission,
  requireProjectPermission,
} from "@/lib/services/projects";
import { effortMinutesToHours } from "@/lib/ticket-workflow";
import {
  backlogListOrderBy,
  backlogListWhere,
  backlogSearchWhere,
  parseBacklogIdFilterParam,
  parseBacklogScopeFilterParam,
  parseBacklogSeverityFilterParam,
} from "@/lib/backlog-list-where";
import {
  compareBacklogItems,
  parseBacklogPlanningFilter,
  parseBacklogSort,
  type BacklogPlanningFilter,
  type BacklogSort,
} from "@/lib/backlog-views";
import {
  parseAssigneeFilterParam,
  parseStatusFilterParam,
} from "@/lib/issue-list-filters";
import { formatIssueStatusLabel } from "@/lib/types";
import { resolveBacklogItemId } from "@/lib/resolve-issue-id";
import { getCurrentWorkspace } from "@/lib/workspace";
import { revalidatePath } from "next/cache";
import type { z } from "zod";
import type {
  backlogItemCreateSchema,
  backlogItemUpdateSchema,
} from "@/lib/validators";

const PAGE_SIZE = 200;
const SEARCH_PAGE_SIZE = 50;

const userSelect = {
  id: true,
  name: true,
  username: true,
  role: true,
} as const;

const epicSelect = {
  id: true,
  title: true,
  status: true,
} as const;

const backlogInclude = {
  createdBy: { select: userSelect },
  assignee: { select: userSelect },
  project: { select: { id: true, key: true, name: true, status: true } },
  epic: { select: epicSelect },
  functionalRequirement: {
    select: {
      id: true,
      funcReqId: true,
      title: true,
      pageModule: true,
      phase: { select: { id: true, name: true } },
    },
  },
  ticket: { select: { id: true, title: true, status: true } },
  release: {
    select: { id: true, name: true, releaseDate: true, status: true },
  },
  sprintCompleted: {
    select: { id: true, name: true, number: true, state: true },
  },
} as const;

const backlogListInclude = {
  ...backlogInclude,
  sprint: { select: { id: true, name: true, number: true, state: true } },
  tasks: {
    select: {
      sprintId: true,
      status: true,
      effort: true,
      developerEffort: true,
      qaEffort: true,
    },
  },
} as const;

type BacklogCreateInput = z.infer<typeof backlogItemCreateSchema>;
type BacklogUpdateInput = z.infer<typeof backlogItemUpdateSchema>;

function revalidateBacklogCaches(projectId: string, itemId?: string) {
  revalidateIssueCaches();
  revalidatePath("/backlog");
  revalidatePath(`/projects/${projectId}/backlog`);
  revalidatePath(`/projects/${projectId}/requirements`);
  revalidatePath(`/projects/${projectId}/phases`);
  if (itemId) revalidatePath(`/backlog/${itemId}`);
}

function serializeBacklogItem<
  T extends {
    createdAt: Date;
    updatedAt: Date;
    effortEstimate: number | null;
    reportingEffort?: number | null;
    release?: {
      id: string;
      name: string;
      releaseDate: Date;
      status: string;
    } | null;
  },
>(item: T) {
  const { release, ...rest } = item;
  return {
    ...rest,
    release: release
      ? {
          ...release,
          releaseDate: formatCalendarDateString(release.releaseDate),
        }
      : (release ?? null),
    createdAt: item.createdAt.toISOString(),
    updatedAt: item.updatedAt.toISOString(),
    effortEstimateHours:
      item.effortEstimate != null
        ? effortMinutesToHours(item.effortEstimate)
        : null,
    reportingEffortHours:
      item.reportingEffort != null
        ? effortMinutesToHours(item.reportingEffort)
        : null,
  };
}

async function workspaceBacklogWhere(id?: string) {
  const workspace = await getCurrentWorkspace();
  return {
    ...(id ? { id } : {}),
    project: { workspaceId: workspace.id },
  };
}

async function getBacklogItemOrThrow(idOrCode: string) {
  const id = (await resolveBacklogItemId(idOrCode)) ?? idOrCode;
  const item = await prisma.backlogItem.findFirst({
    where: await workspaceBacklogWhere(id),
    include: backlogInclude,
  });
  if (!item) {
    throw new ServiceError("Backlog item not found", 404);
  }
  return item;
}

async function assertEpicInProject(epicId: string | null, projectId: string) {
  if (!epicId) return;
  const epic = await prisma.epic.findFirst({
    where: { id: epicId, projectId },
    select: { id: true },
  });
  if (!epic) {
    throw new ServiceError("Epic not found in this project", 400);
  }
}

async function assertFunctionalRequirementInProject(
  functionalRequirementId: string | null,
  projectId: string,
) {
  if (!functionalRequirementId) return;
  const fr = await prisma.functionalRequirement.findFirst({
    where: { id: functionalRequirementId, projectId },
    select: { id: true },
  });
  if (!fr) {
    throw new ServiceError(
      "Functional requirement not found in this project",
      400,
    );
  }
}

export async function listProjectBacklog(
  projectId: string,
  filters: {
    kind?: "PBI" | "BUG";
    planning?: BacklogPlanningFilter | string;
    epicId?: string;
    release?: string;
    fr?: string;
    phase?: string;
    page?: number;
    status?: string;
    severity?: string;
    assignee?: string;
    scope?: string;
    q?: string;
    sort?: BacklogSort | string;
  },
) {
  const project = await getProject(projectId);
  const page = Math.max(1, filters.page ?? 1);
  const skip = (page - 1) * PAGE_SIZE;
  const statuses = parseStatusFilterParam(filters.status);
  const severities = parseBacklogSeverityFilterParam(filters.severity);
  const assigneeIds = parseAssigneeFilterParam(filters.assignee);
  const scopes = parseBacklogScopeFilterParam(filters.scope);
  const epicIds = parseBacklogIdFilterParam(filters.epicId);
  const releaseIds = parseBacklogIdFilterParam(filters.release);
  const frIds = parseBacklogIdFilterParam(filters.fr);
  const phaseIds = parseBacklogIdFilterParam(filters.phase);
  const planning = parseBacklogPlanningFilter(filters.planning);
  const sort = parseBacklogSort(filters.sort);

  const where = backlogListWhere({
    projectId: project.id,
    kind: filters.kind,
    planning,
    epicIds,
    releaseIds,
    frIds,
    phaseIds,
    statuses,
    severities,
    assigneeIds,
    scopes,
    q: filters.q,
  });

  const needsJsSort =
    sort === "severity" ||
    sort === "points" ||
    sort === "points_asc" ||
    sort === "status" ||
    sort === "effort";
  const [pageIds, total, epics, releases, sprints, assignees, requirements, phases] =
    await Promise.all([
      needsJsSort
        ? prisma.backlogItem
            .findMany({
              where,
              select: {
                id: true,
                rank: true,
                code: true,
                title: true,
                status: true,
                severity: true,
                storyPoints: true,
                createdAt: true,
                updatedAt: true,
                ...(sort === "effort"
                  ? {
                      tasks: {
                        select: {
                          status: true,
                          effort: true,
                          developerEffort: true,
                          qaEffort: true,
                        },
                      },
                    }
                  : {}),
              },
            })
            .then((rows) =>
              rows
                .map((row) => ({
                  ...row,
                  effortMinutes:
                    "tasks" in row && Array.isArray(row.tasks)
                      ? summarizeBacklogTaskEffort(row.tasks).totalMinutes
                      : 0,
                }))
                .sort((a, b) => compareBacklogItems(a, b, sort))
                .slice(skip, skip + PAGE_SIZE)
                .map((row) => row.id),
            )
        : Promise.resolve(null),
      prisma.backlogItem.count({ where }),
      prisma.epic.findMany({
        where: { projectId: project.id },
        orderBy: [{ status: "asc" }, { title: "asc" }],
        select: epicSelect,
      }),
      prisma.release.findMany({
        where: { projectId: project.id },
        orderBy: [{ releaseDate: "asc" }, { name: "asc" }],
        select: { id: true, name: true, releaseDate: true, status: true },
      }),
      prisma.sprint.findMany({
        where: { projectId: project.id },
        orderBy: [{ state: "asc" }, { number: "desc" }],
        select: { id: true, name: true, number: true, state: true },
      }),
      prisma.user.findMany({
        where: { active: true },
        orderBy: { name: "asc" },
        select: userSelect,
      }),
      prisma.functionalRequirement.findMany({
        where: { projectId: project.id },
        orderBy: [{ seq: "asc" }],
        select: {
          id: true,
          funcReqId: true,
          title: true,
          pageModule: true,
          phaseId: true,
        },
      }),
      prisma.phase.findMany({
        where: { projectId: project.id },
        orderBy: [{ sortOrder: "asc" }, { startDate: "asc" }, { createdAt: "asc" }],
        select: { id: true, name: true },
      }),
    ]);

  const items = needsJsSort
    ? pageIds && pageIds.length > 0
      ? await prisma.backlogItem.findMany({
          where: { id: { in: pageIds } },
          include: backlogListInclude,
        })
      : []
    : await prisma.backlogItem.findMany({
        where,
        include: backlogListInclude,
        orderBy: backlogListOrderBy(sort),
        take: PAGE_SIZE,
        skip,
      });

  const serializedItems = items.map((item) => {
    const { tasks, ...rest } = item;
    return {
      ...serializeBacklogItem(rest),
      taskStatuses: sprintScopedTaskStatuses(
        item.sprintId,
        item.sprintCompletedId,
        tasks,
      ),
      taskCount: countPlannedTasks(tasks),
      effortSummary: summarizeBacklogTaskEffort(tasks),
    };
  });

  if (needsJsSort && pageIds) {
    const orderIndex = new Map(pageIds.map((id, index) => [id, index]));
    serializedItems.sort(
      (a, b) =>
        (orderIndex.get(a.id) ?? Number.MAX_SAFE_INTEGER) -
        (orderIndex.get(b.id) ?? Number.MAX_SAFE_INTEGER),
    );
  }

  return {
    project: {
      id: project.id,
      key: project.key,
      name: project.name,
      status: project.status,
    },
    items: serializedItems,
    epics,
    releases: releases.map((release) => ({
      ...release,
      releaseDate: formatCalendarDateString(release.releaseDate),
    })),
    sprints,
    assignees,
    requirements,
    phases,
    page,
    pageSize: PAGE_SIZE,
    total,
    totalPages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
  };
}

export async function searchWorkspaceBacklogItems(filters: {
  q?: string;
  page?: number;
  allowedProjectIds?: string[] | null;
}) {
  const workspace = await getCurrentWorkspace();
  const page = Math.max(1, filters.page ?? 1);
  const skip = (page - 1) * SEARCH_PAGE_SIZE;
  const where = {
    ...backlogSearchWhere(workspace.id, filters.q),
    ...(filters.allowedProjectIds != null
      ? { projectId: { in: filters.allowedProjectIds } }
      : {}),
  };

  const [items, total] = await Promise.all([
    prisma.backlogItem.findMany({
      where,
      select: {
        id: true,
        code: true,
        title: true,
        status: true,
        issueId: true,
      },
      orderBy: { updatedAt: "desc" },
      take: SEARCH_PAGE_SIZE,
      skip,
    }),
    prisma.backlogItem.count({ where }),
  ]);

  return {
    items,
    page,
    pageSize: SEARCH_PAGE_SIZE,
    total,
    totalPages: Math.max(1, Math.ceil(total / SEARCH_PAGE_SIZE)),
  };
}

export async function getBacklogNameParts(
  user: SessionUser,
  projectId: string,
  filters?: { feature?: string },
) {
  const access = await getProjectAccess(user, projectId);
  if (
    !hasAnyPermission(access, [
      "backlog.view",
      "backlog.create_pbi",
      "backlog.create_bug",
      "backlog.edit_pbi",
      "backlog.edit_bug",
      "tickets.triage",
    ])
  ) {
    throw new ServiceError("Forbidden", 403);
  }

  const backlogRows = await prisma.backlogItem.findMany({
    where: {
      projectId,
      OR: [{ feature: { not: null } }, { page: { not: null } }],
    },
    select: { feature: true, page: true },
    distinct: ["feature", "page"],
  });

  return mergeBacklogNameParts(backlogRows, filters?.feature);
}

export async function getBacklogItem(id: string) {
  const item = await getBacklogItemOrThrow(id);
  const [activity, tasks, sprint] = await Promise.all([
    prisma.activityLog.findMany({
      where: { targetType: "backlog_item", targetId: item.id },
      include: { actor: { select: userSelect } },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
    prisma.task.findMany({
      where: { backlogItemId: item.id },
      include: {
        owner: { select: userSelect },
        sourceTask: { select: { id: true, code: true, kind: true } },
        followUpTasks: {
          select: { id: true, code: true, kind: true, status: true },
          orderBy: { createdAt: "desc" },
        },
        sprint: { select: { id: true, name: true, number: true, state: true } },
      },
      orderBy: [{ createdAt: "desc" }],
    }),
    item.sprintId
      ? prisma.sprint.findFirst({
          where: { id: item.sprintId },
          select: { id: true, name: true, number: true, state: true },
        })
      : Promise.resolve(null),
  ]);
  return {
    ...serializeBacklogItem(item),
    sprint,
    taskStatuses: sprintScopedTaskStatuses(
      item.sprintId,
      item.sprintCompletedId,
      tasks,
    ),
    taskCount: countPlannedTasks(tasks),
    effortSummary: summarizeBacklogTaskEffort(tasks),
    tasks: tasks.map((task) => {
      const breakdown = taskEffortBreakdown(task);
      return {
        id: task.id,
        code: task.code,
        kind: task.kind,
        title: task.title,
        description: task.description,
        relatedLinks: task.relatedLinks,
        status: task.status,
        startDate: formatCalendarDateString(task.startDate),
        endDate: formatCalendarDateString(task.endDate),
        completedAt: task.completedAt?.toISOString() ?? null,
        effortMinutes: task.effort ?? task.developerEffort ?? task.qaEffort,
        totalEffortMinutes:
          breakdown.totalMinutes > 0 ? breakdown.totalMinutes : null,
        developerEffort: task.developerEffort,
        qaEffort: task.qaEffort,
        createdAt: task.createdAt.toISOString(),
        owner: task.owner,
        sourceTask: task.sourceTask,
        followUpTasks: task.followUpTasks,
        sprint: task.sprint,
      };
    }),
    activity: activity.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
    })),
  };
}

export async function createBacklogItem(
  user: SessionUser,
  projectId: string,
  input: BacklogCreateInput,
) {
  const requiredPerm =
    input.kind === "PBI" ? "backlog.create_pbi" : "backlog.create_bug";
  const access = await requireProjectPermission(
    user,
    projectId,
    requiredPerm,
    input.kind === "PBI"
      ? "You do not have permission to create PBIs in this project"
      : "You do not have permission to create bugs in this project",
  );
  const project = await getProject(projectId);
  assertProjectAcceptsWrites(project);
  await assertEpicInProject(input.epicId ?? null, project.id);
  if (input.kind === "PBI" && input.functionalRequirementId) {
    await assertFunctionalRequirementInProject(
      input.functionalRequirementId,
      project.id,
    );
  }

  let reportingEffort: number | null = null;
  if (input.kind === "BUG") {
    const requireReportingEffort = access.effectiveRole === "QA";
    const fieldError = createBugBacklogFieldError({
      scope: input.scope ?? "",
      description: input.description ?? "",
      reproductionSteps: input.reproductionSteps ?? "",
      expectedResult: input.expectedResult ?? "",
      actualResult: input.actualResult ?? "",
      severity: input.severity,
      mediaCount: input.mediaUrls?.length ?? 0,
      requireMedia: false,
      reportingEffortMinutes: input.reportingEffortMinutes,
      requireReportingEffort,
    });
    if (fieldError) {
      throw new ServiceError(BUG_BACKLOG_FIELD_ERROR_MESSAGES[fieldError], 400);
    }
    if (input.reportingEffortMinutes != null) {
      try {
        reportingEffort = parseReportingEffortMinutes(
          input.reportingEffortMinutes,
        );
      } catch (error) {
        throw new ServiceError(
          error instanceof Error ? error.message : "Invalid reporting effort",
          400,
        );
      }
    }
  }

  if (input.effortEstimateHours != null) {
    throw new ServiceError(
      "Effort is stored on tasks. Backlog items only summarize task effort.",
      400,
    );
  }

  let resolvedName: { feature: string | null; page: string | null; title: string };
  try {
    resolvedName = resolveBacklogNameForCreate({
      feature: input.feature,
      page: input.page,
      title: input.title,
    });
  } catch (error) {
    if (error instanceof BacklogNameValidationError) {
      throw new ServiceError(error.message, 400);
    }
    throw error;
  }

  const item = await prisma.$transaction(async (tx) => {
    const { seq, code } = await allocateIssueCode(tx);
    const maxRank = await tx.backlogItem.aggregate({
      where: { projectId: project.id },
      _max: { rank: true },
    });
    const created = await tx.backlogItem.create({
      data: {
        projectId: project.id,
        kind: input.kind,
        code,
        seq,
        feature: resolvedName.feature,
        page: resolvedName.page,
        title: resolvedName.title,
        description: input.description ?? "",
        rank: nextAppendRank(maxRank._max.rank),
        createdById: user.id,
        epicId: input.epicId ?? null,
        severity: input.severity ?? null,
        ...(input.kind === "PBI"
          ? {
              userStory: input.userStory ?? "",
              functionalRequirements: input.functionalRequirements ?? "",
              acceptanceCriteria: input.acceptanceCriteria ?? "",
              nonFunctionalRequirements: input.nonFunctionalRequirements ?? "",
              outOfScope: input.outOfScope ?? "",
              storyPoints: input.storyPoints ?? null,
              effortEstimate: null,
              scope: input.scope ?? null,
              mediaUrls: input.mediaUrls ?? [],
              functionalRequirementId: input.functionalRequirementId ?? null,
            }
          : {
              reproductionSteps: input.reproductionSteps ?? "",
              expectedResult: input.expectedResult ?? "",
              actualResult: input.actualResult ?? "",
              findings: input.findings ?? "",
              scope: input.scope ?? "OTHER",
              mediaUrls: input.mediaUrls ?? [],
              reportingEffort,
            }),
      },
      include: backlogInclude,
    });

    return created;
  });

  await recordActivity({
    actorId: user.id,
    action: "backlog_item.create",
    targetType: "backlog_item",
    targetId: item.id,
    summary:
      item.kind === "BUG" && item.reportingEffort != null
        ? `Created ${item.kind} ${item.code} “${item.title}” (${item.reportingEffort} min reporting)`
        : `Created ${item.kind} ${item.code} “${item.title}”`,
  });
  if (item.kind === "BUG") {
    const recipients = await listProjectUserIdsWithAnyPermission(
      project.id,
      ["tasks.create", "backlog.edit_bug", "backlog.edit_pbi"],
      user.id,
    );
    if (recipients.length > 0) {
      await notifyUsers(recipients, {
        backlogItemId: item.id,
        type: "ISSUE_CREATED",
        title: "New issue opened",
        body: `${user.name} created “${item.title}”`,
      });
    }
  }
  revalidateBacklogCaches(project.id, item.id);
  return serializeBacklogItem(item);
}

function definedKeys(input: object): string[] {
  return Object.entries(input)
    .filter(([, value]) => value !== undefined)
    .map(([key]) => key);
}

export async function updateBacklogItem(
  user: SessionUser,
  id: string,
  input: BacklogUpdateInput,
) {
  const existing = await getBacklogItemOrThrow(id);
  const access = await getProjectAccess(user, existing.projectId);
  assertProjectAcceptsWrites(existing.project);
  const keys = definedKeys(input);
  if (keys.length === 0) {
    throw new ServiceError("Nothing to update", 400);
  }

  const wantsReorder =
    input.rank !== undefined ||
    input.beforeId !== undefined ||
    input.afterId !== undefined;
  const wantsPbi =
    input.userStory !== undefined ||
    input.functionalRequirements !== undefined ||
    input.functionalRequirementId !== undefined ||
    input.acceptanceCriteria !== undefined ||
    input.nonFunctionalRequirements !== undefined ||
    input.outOfScope !== undefined ||
    input.storyPoints !== undefined;
  const wantsEffortEstimate = input.effortEstimateHours !== undefined;
  const wantsBug =
    input.reproductionSteps !== undefined ||
    input.expectedResult !== undefined ||
    input.actualResult !== undefined ||
    input.findings !== undefined;
  const wantsEpic = input.epicId !== undefined;
  const wantsStatus = input.status !== undefined;
  const wantsAssignee = input.assigneeId !== undefined;
  const wantsSprint = input.sprintId !== undefined;
  const wantsRelease = input.releaseId !== undefined;
  const wantsCommon =
    input.feature !== undefined ||
    input.page !== undefined ||
    input.title !== undefined ||
    input.description !== undefined ||
    input.severity !== undefined ||
    input.scope !== undefined ||
    input.mediaUrls !== undefined;

  if (wantsPbi) {
    if (existing.kind !== "PBI") {
      throw new ServiceError("PBI fields only apply to PBI items", 400);
    }
    if (!hasPermission(access, "backlog.edit_pbi")) {
      throw new ServiceError(
        "You do not have permission to edit PBI requirements",
        403,
      );
    }
  }
  if (wantsBug) {
    if (existing.kind !== "BUG") {
      throw new ServiceError("BUG fields only apply to BUG items", 400);
    }
    if (!hasPermission(access, "backlog.edit_bug")) {
      throw new ServiceError("You do not have permission to edit BUG fields", 403);
    }
  }
  if (wantsCommon) {
    const allowed =
      existing.kind === "PBI"
        ? hasPermission(access, "backlog.edit_pbi")
        : hasPermission(access, "backlog.edit_bug");
    if (!allowed) {
      throw new ServiceError("You cannot edit this backlog item", 403);
    }
  }
  if (wantsEpic && !hasPermission(access, "backlog.manage_epics")) {
    throw new ServiceError("You do not have permission to assign epics", 403);
  }
  if (wantsReorder && !hasPermission(access, "backlog.reorder")) {
    throw new ServiceError(
      "You do not have permission to reorder the backlog",
      403,
    );
  }
  if (wantsSprint && !hasPermission(access, "sprints.assign_items")) {
    throw new ServiceError(
      "You do not have permission to pick sprint items",
      403,
    );
  }
  if (wantsRelease && !hasPermission(access, "releases.manage")) {
    throw new ServiceError(
      "You do not have permission to manage releases",
      403,
    );
  }
  if (
    wantsRelease &&
    (input.releaseId ?? null) !== existing.releaseId &&
    existing.release?.status === "SHIPPED"
  ) {
    throw new ServiceError(
      "Items in a shipped release cannot be moved or unassigned",
      400,
    );
  }
  if (wantsStatus) {
    if (!hasPermission(access, "backlog.change_status")) {
      throw new ServiceError(
        "You do not have permission to change backlog status",
        403,
      );
    }
  }
  if (wantsAssignee) {
    throw new ServiceError(
      "Backlog items cannot be assigned. Assign a task instead.",
      400,
    );
  }
  if (wantsEffortEstimate) {
    throw new ServiceError(
      "Effort is stored on tasks. Backlog items only summarize task effort.",
      400,
    );
  }

  if (wantsEpic) {
    await assertEpicInProject(input.epicId ?? null, existing.projectId);
  }
  if (input.functionalRequirementId !== undefined) {
    await assertFunctionalRequirementInProject(
      input.functionalRequirementId ?? null,
      existing.projectId,
    );
  }

  let resolvedName: { feature: string | null; page: string | null; title: string } | null =
    null;
  if (
    input.title !== undefined ||
    input.feature !== undefined ||
    input.page !== undefined
  ) {
    try {
      resolvedName = resolveBacklogNameForUpdate(
        {
          feature: existing.feature,
          page: existing.page,
          title: existing.title,
        },
        {
          feature: input.feature,
          page: input.page,
          title: input.title,
        },
      );
    } catch (error) {
      if (error instanceof BacklogNameValidationError) {
        throw new ServiceError(error.message, 400);
      }
      throw error;
    }
  }

  const data = {
    ...(resolvedName
      ? {
          feature: resolvedName.feature,
          page: resolvedName.page,
          title: resolvedName.title,
        }
      : {}),
    ...(input.description !== undefined
      ? { description: input.description }
      : {}),
    ...(input.severity !== undefined ? { severity: input.severity } : {}),
    ...(input.epicId !== undefined ? { epicId: input.epicId } : {}),
    ...(input.functionalRequirementId !== undefined
      ? { functionalRequirementId: input.functionalRequirementId }
      : {}),
    ...(input.userStory !== undefined ? { userStory: input.userStory } : {}),
    ...(input.functionalRequirements !== undefined
      ? { functionalRequirements: input.functionalRequirements }
      : {}),
    ...(input.acceptanceCriteria !== undefined
      ? { acceptanceCriteria: input.acceptanceCriteria }
      : {}),
    ...(input.nonFunctionalRequirements !== undefined
      ? { nonFunctionalRequirements: input.nonFunctionalRequirements }
      : {}),
    ...(input.outOfScope !== undefined ? { outOfScope: input.outOfScope } : {}),
    ...(input.storyPoints !== undefined
      ? { storyPoints: input.storyPoints }
      : {}),
    ...(input.reproductionSteps !== undefined
      ? { reproductionSteps: input.reproductionSteps }
      : {}),
    ...(input.expectedResult !== undefined
      ? { expectedResult: input.expectedResult }
      : {}),
    ...(input.actualResult !== undefined
      ? { actualResult: input.actualResult }
      : {}),
    ...(input.findings !== undefined ? { findings: input.findings } : {}),
    ...(input.scope !== undefined ? { scope: input.scope } : {}),
    ...(input.mediaUrls !== undefined ? { mediaUrls: input.mediaUrls } : {}),
    ...(input.status !== undefined ? { status: input.status } : {}),
  };

  const contentKeys = Object.keys(data);
  const updated =
    contentKeys.length > 0
      ? await prisma.backlogItem.update({
          where: { id },
          data,
          include: backlogInclude,
        })
      : existing;

  if (wantsReorder) {
    if (!isOnMasterBacklog(existing)) {
      throw new ServiceError(
        "Only master backlog items (unplanned) can be reordered",
        400,
      );
    }
    const master = await prisma.backlogItem.findMany({
      where: { projectId: existing.projectId, sprintId: null },
      select: { id: true, rank: true },
    });
    const orderedIds = idsInRankOrder(master);
    let nextOrder: string[];
    try {
      if (input.beforeId) {
        nextOrder = moveIdRelative(orderedIds, id, "before", input.beforeId);
      } else if (input.afterId) {
        nextOrder = moveIdRelative(orderedIds, id, "after", input.afterId);
      } else {
        nextOrder = moveIdToRank(orderedIds, id, input.rank ?? 1);
      }
    } catch (error) {
      if (error instanceof BacklogRankError) {
        throw new ServiceError(error.message, 400);
      }
      throw error;
    }
    const patches = rankPatches(master, nextOrder);
    if (patches.length > 0) {
      await prisma.$transaction(
        patches.map((patch) =>
          prisma.backlogItem.update({
            where: { id: patch.id },
            data: { rank: patch.rank },
          }),
        ),
      );
    }
    await recordActivity({
      actorId: user.id,
      action: "backlog_item.reorder",
      targetType: "backlog_item",
      targetId: id,
      summary: `Reordered ${existing.kind} ${existing.code}`,
    });
  }

  if (contentKeys.length > 0) {
    await recordActivity({
      actorId: user.id,
      action: "backlog_item.update",
      targetType: "backlog_item",
      targetId: id,
      summary: `Updated ${existing.kind} ${existing.code}: ${contentKeys.join(", ")}`,
    });
  }

  if (
    wantsAssignee &&
    input.assigneeId &&
    input.assigneeId !== existing.assigneeId &&
    input.assigneeId !== user.id
  ) {
    await createNotification({
      userId: input.assigneeId,
      backlogItemId: id,
      type: "ISSUE_ASSIGNED",
      title: "Issue assigned to you",
      body: `You were assigned “${updated.title}”`,
    });
  }

  if (wantsStatus && input.status && input.status !== existing.status) {
    const statusLabelText = formatIssueStatusLabel(input.status);
    const recipients = new Set<string>();
    if (existing.createdById !== user.id) recipients.add(existing.createdById);
    const statusTitle =
      input.status === "REOPENED"
        ? "Issue re-opened"
        : input.status === "CLOSED"
          ? "Issue cancelled"
          : input.status === "IN_PROGRESS"
            ? "Issue in progress"
            : input.status === "SENT_BACK_TO_QA"
              ? "Sent back to QA"
              : "Issue status updated";
    if (recipients.size > 0) {
      await notifyUsers([...recipients], {
        backlogItemId: id,
        type:
          input.status === "REOPENED"
            ? "ISSUE_REOPENED"
            : "ISSUE_STATUS_CHANGED",
        title: statusTitle,
        body: `“${updated.title}” is now ${statusLabelText}`,
      });
    }
  }

  if (wantsSprint) {
    if (input.sprintId) {
      await assignBacklogItems(user, input.sprintId, [id]);
    } else if (existing.sprintId) {
      await unassignBacklogItems(user, existing.sprintId, [id]);
    }
  }
  if (wantsRelease) {
    await setBacklogItemRelease(user, id, input.releaseId ?? null);
  }

  revalidateBacklogCaches(existing.projectId, id);
  return serializeBacklogItem(
    wantsReorder || wantsSprint || wantsRelease
      ? await getBacklogItemOrThrow(id)
      : updated,
  );
}

export async function listProjectEpics(projectId: string) {
  const project = await getProject(projectId);
  const epics = await prisma.epic.findMany({
    where: { projectId: project.id },
    orderBy: [{ status: "asc" }, { title: "asc" }],
    include: { _count: { select: { backlogItems: true } } },
  });
  return {
    project: {
      id: project.id,
      key: project.key,
      name: project.name,
    },
    epics: epics.map((epic) => ({
      id: epic.id,
      title: epic.title,
      status: epic.status,
      itemCount: epic._count.backlogItems,
      createdAt: epic.createdAt.toISOString(),
      updatedAt: epic.updatedAt.toISOString(),
    })),
  };
}

export async function createEpic(
  user: SessionUser,
  projectId: string,
  input: { title: string; status?: "OPEN" | "CLOSED" },
) {
  await requireProjectPermission(
    user,
    projectId,
    "backlog.manage_epics",
    "You do not have permission to manage epics",
  );
  const project = await getProject(projectId);
  assertProjectAcceptsWrites(project);
  const epic = await prisma.epic.create({
    data: {
      projectId: project.id,
      title: input.title,
      status: input.status ?? "OPEN",
    },
  });
  await recordActivity({
    actorId: user.id,
    action: "epic.create",
    targetType: "epic",
    targetId: epic.id,
    summary: `Created epic “${epic.title}”`,
  });
  revalidateBacklogCaches(project.id);
  return {
    ...epic,
    createdAt: epic.createdAt.toISOString(),
    updatedAt: epic.updatedAt.toISOString(),
  };
}

export async function updateEpic(
  user: SessionUser,
  id: string,
  input: { title?: string; status?: "OPEN" | "CLOSED" },
) {
  const workspace = await getCurrentWorkspace();
  const existing = await prisma.epic.findFirst({
    where: { id, project: { workspaceId: workspace.id } },
    include: { project: { select: { status: true } } },
  });
  if (!existing) {
    throw new ServiceError("Epic not found", 404);
  }
  await requireProjectPermission(
    user,
    existing.projectId,
    "backlog.manage_epics",
    "You do not have permission to manage epics",
  );
  assertProjectAcceptsWrites(existing.project);
  if (input.title === undefined && input.status === undefined) {
    throw new ServiceError("Nothing to update", 400);
  }
  const epic = await prisma.epic.update({
    where: { id },
    data: {
      ...(input.title !== undefined ? { title: input.title } : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
    },
  });
  await recordActivity({
    actorId: user.id,
    action: "epic.update",
    targetType: "epic",
    targetId: epic.id,
    summary: `Updated epic “${epic.title}”`,
  });
  revalidateBacklogCaches(existing.projectId);
  return {
    ...epic,
    createdAt: epic.createdAt.toISOString(),
    updatedAt: epic.updatedAt.toISOString(),
  };
}
