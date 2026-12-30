import { recordActivity } from "@/lib/activity-log";
import { sprintScopedTaskStatuses } from "@/lib/backlog-progress";
import {
  bangkokTodayDate,
  formatCalendarDateString,
  parseCalendarDateString,
} from "@/lib/bangkok-calendar";
import { prisma } from "@/lib/db";
import { type SessionUser } from "@/lib/permissions";
import { revalidateIssueCaches } from "@/lib/revalidate-issues";
import {
  ReleaseRuleError,
  assertCanAssignRelease,
  assertReleaseTransition,
  assertShipDisposition,
  isBacklogItemReadyToShip,
  isReleaseStatus,
  releaseAssignmentStamps,
  shipReleaseItemPatches,
  type ReleaseAssignmentTarget,
  type ReleaseStatus,
  type UnfinishedReleaseDisposition,
} from "@/lib/release-rules";
import { Prisma } from "@/generated/prisma/client";
import { ServiceError } from "@/lib/services/errors";
import {
  assertProjectAcceptsWrites,
  getProject,
  requireAnyProjectPermission,
  requireProjectPermission,
} from "@/lib/services/projects";
import { getCurrentWorkspace } from "@/lib/workspace";
import { revalidatePath } from "next/cache";
import type { z } from "zod";
import type {
  releaseAssignSchema,
  releaseCreateSchema,
  releaseUpdateSchema,
} from "@/lib/validators";

type ReleaseCreateInput = z.infer<typeof releaseCreateSchema>;
type ReleaseUpdateInput = z.infer<typeof releaseUpdateSchema>;
type ReleaseAssignInput = z.infer<typeof releaseAssignSchema>;

const taskSelect = {
  id: true,
  code: true,
  title: true,
  backlogItemId: true,
  sprintId: true,
  projectId: true,
  ownerId: true,
  status: true,
  completedAt: true,
  releaseId: true,
  owner: { select: { id: true, name: true } },
  backlogItem: {
    select: {
      id: true,
      kind: true,
      code: true,
      title: true,
      status: true,
      sprintId: true,
      sprintCompletedId: true,
      releaseId: true,
      release: { select: { id: true, name: true, status: true } },
    },
  },
  sprint: { select: { id: true, name: true, state: true } },
} as const;

const itemDetailSelect = {
  id: true,
  projectId: true,
  kind: true,
  code: true,
  title: true,
  status: true,
  severity: true,
  storyPoints: true,
  rank: true,
  sprintId: true,
  sprintCompletedId: true,
  releaseId: true,
  sprint: { select: { id: true, name: true, state: true } },
  sprintCompleted: { select: { id: true, name: true } },
  release: { select: { id: true, name: true, status: true } },
  tasks: {
    orderBy: { createdAt: "asc" as const },
    select: {
      id: true,
      code: true,
      kind: true,
      title: true,
      status: true,
      sprintId: true,
      completedAt: true,
      owner: { select: { id: true, name: true } },
      sprint: { select: { id: true, name: true, state: true } },
    },
  },
} as const;

function wrapRule(error: unknown): never {
  if (error instanceof ReleaseRuleError) {
    const forbidden = /only pm and admin/i.test(error.message);
    throw new ServiceError(error.message, forbidden ? 403 : 400);
  }
  throw error;
}

async function requireManager(user: SessionUser, projectId: string) {
  return requireProjectPermission(
    user,
    projectId,
    "releases.manage",
    "You do not have permission to manage releases",
  );
}

async function requireReleaseDatePlanner(user: SessionUser, projectId: string) {
  await requireAnyProjectPermission(
    user,
    projectId,
    ["releases.plan", "releases.manage"],
    "You do not have permission to plan release dates",
  );
}

function revalidateReleaseCaches(projectId: string, releaseId?: string) {
  revalidateIssueCaches();
  revalidatePath("/releases");
  revalidatePath(`/projects/${projectId}/releases`);
  revalidatePath(`/projects/${projectId}/board`);
  revalidatePath(`/projects/${projectId}/backlog`);
  if (releaseId) revalidatePath(`/releases/${releaseId}`);
}

function serializeRelease<
  T extends {
    releaseDate: Date;
    createdAt: Date;
    updatedAt: Date;
  },
>(release: T) {
  return {
    ...release,
    releaseDate: formatCalendarDateString(release.releaseDate),
    createdAt: release.createdAt.toISOString(),
    updatedAt: release.updatedAt.toISOString(),
  };
}

function parseRequiredDate(value: string, label: string): Date {
  const parsed = parseCalendarDateString(value);
  if (!parsed) {
    throw new ServiceError(`${label} must be YYYY-MM-DD`, 400);
  }
  return parsed;
}

function defaultReleaseName(releaseDate: Date): string {
  return `Release ${formatCalendarDateString(releaseDate)}`;
}

async function workspaceReleaseWhere(id?: string) {
  const workspace = await getCurrentWorkspace();
  return {
    ...(id ? { id } : {}),
    project: { workspaceId: workspace.id },
  };
}

async function getReleaseRow(id: string) {
  const release = await prisma.release.findFirst({
    where: await workspaceReleaseWhere(id),
    include: {
      project: { select: { id: true, key: true, name: true, status: true } },
    },
  });
  if (!release) {
    throw new ServiceError("Release not found", 404);
  }
  return release;
}

function toTaskTarget(task: {
  id: string;
  backlogItemId: string;
  projectId: string;
  status: string;
  sprintId: string | null;
  backlogItem: {
    kind: "PBI" | "BUG";
    status: string;
    sprintId: string | null;
    sprintCompletedId: string | null;
    release?: { status: ReleaseStatus } | null;
  };
}): ReleaseAssignmentTarget {
  return {
    kind: "task",
    id: task.id,
    backlogItemId: task.backlogItemId,
    projectId: task.projectId,
    status: task.status,
    sprintId: task.sprintId ?? task.backlogItem.sprintId,
    sprintCompletedId: task.backlogItem.sprintCompletedId,
    itemKind: task.backlogItem.kind,
    itemStatus: task.backlogItem.status,
    hasDoneTask: task.status === "DONE",
    currentReleaseStatus: task.backlogItem.release?.status ?? null,
  };
}

function toItemTarget(
  item: {
    id: string;
    projectId: string;
    kind: "PBI" | "BUG";
    status: string;
    sprintId: string | null;
    sprintCompletedId: string | null;
    release?: { status: ReleaseStatus } | null;
  },
  hasDoneTask: boolean,
): ReleaseAssignmentTarget {
  return {
    kind: "backlog_item",
    id: item.id,
    backlogItemId: item.id,
    projectId: item.projectId,
    status: item.status,
    sprintId: item.sprintId,
    sprintCompletedId: item.sprintCompletedId,
    itemKind: item.kind,
    itemStatus: item.status,
    hasDoneTask,
    currentReleaseStatus: item.release?.status ?? null,
  };
}

async function syncBacklogItemsToReleaseTx(
  tx: Prisma.TransactionClient,
  backlogItemIds: string[],
  targetReleaseId: string | null,
  fromReleaseId?: string | null,
) {
  if (backlogItemIds.length === 0) return;
  await tx.backlogItem.updateMany({
    where: { id: { in: backlogItemIds } },
    data: { releaseId: targetReleaseId },
  });
  if (targetReleaseId) {
    await tx.task.updateMany({
      where: {
        backlogItemId: { in: backlogItemIds },
        status: { not: "CANCELLED" },
        OR: [
          { releaseId: null },
          { release: { status: { not: "SHIPPED" } } },
        ],
      },
      data: { releaseId: targetReleaseId },
    });
  } else {
    await tx.task.updateMany({
      where: {
        backlogItemId: { in: backlogItemIds },
        ...(fromReleaseId
          ? { releaseId: fromReleaseId }
          : { release: { status: { not: "SHIPPED" } } }),
      },
      data: { releaseId: null },
    });
  }
}

export async function listAssignableReleasesForProject(projectId: string) {
  const releases = await prisma.release.findMany({
    where: { projectId, status: "PLANNED" },
    orderBy: [{ releaseDate: "asc" }, { createdAt: "asc" }],
    select: {
      id: true,
      name: true,
      releaseDate: true,
      status: true,
    },
  });
  return releases.map((release) => ({
    ...release,
    releaseDate: formatCalendarDateString(release.releaseDate),
  }));
}

export async function listProjectReleases(
  projectId: string,
  filters: { status?: ReleaseStatus },
) {
  const project = await getProject(projectId);
  const releases = await prisma.release.findMany({
    where: {
      projectId: project.id,
      ...(filters.status ? { status: filters.status } : {}),
    },
    orderBy: [{ releaseDate: "desc" }, { createdAt: "desc" }],
    include: {
      _count: { select: { backlogItems: true, tasks: true } },
      backlogItems: {
        select: {
          id: true,
          sprintCompletedId: true,
          tasks: { select: { status: true } },
        },
      },
    },
  });
  const today = bangkokTodayDate();
  return {
    project: {
      id: project.id,
      key: project.key,
      name: project.name,
      status: project.status,
    },
    defaults: {
      name: defaultReleaseName(today),
      releaseDate: formatCalendarDateString(today),
    },
    releases: releases.map(({ _count, backlogItems, ...release }) => ({
      ...serializeRelease(release),
      itemCount: _count.backlogItems,
      taskCount: _count.tasks,
      readyCount: backlogItems.filter((item) =>
        isBacklogItemReadyToShip({
          sprintCompletedId: item.sprintCompletedId,
          taskStatuses: item.tasks.map((task) => task.status),
        }),
      ).length,
    })),
  };
}

export async function getRelease(id: string) {
  const release = await getReleaseRow(id);
  const candidateItemsWhere: Prisma.BacklogItemWhereInput | null =
    release.status === "CANCELLED"
      ? null
      : release.status === "PLANNED"
        ? {
            projectId: release.projectId,
            status: { not: "CLOSED" },
            OR: [
              { releaseId: null },
              {
                AND: [
                  { releaseId: { not: release.id } },
                  { release: { status: { not: "SHIPPED" } } },
                ],
              },
            ],
          }
        : {
            projectId: release.projectId,
            OR: [
              { releaseId: null },
              {
                AND: [
                  { releaseId: { not: release.id } },
                  { release: { status: { not: "SHIPPED" } } },
                ],
              },
            ],
            AND: [
              { tasks: { some: { status: "DONE" } } },
              {
                OR: [
                  { sprintId: { not: null } },
                  { sprintCompletedId: { not: null } },
                ],
              },
            ],
          };

  const [tasks, items, candidateTasks, candidateItems, plannedReleases] =
    await Promise.all([
      prisma.task.findMany({
        where: { releaseId: release.id },
        select: taskSelect,
        orderBy: [{ completedAt: "desc" }, { updatedAt: "desc" }],
      }),
      prisma.backlogItem.findMany({
        where: { releaseId: release.id },
        select: itemDetailSelect,
        orderBy: [{ rank: "asc" }, { code: "asc" }],
      }),
      release.status === "CANCELLED"
        ? Promise.resolve([])
        : prisma.task.findMany({
            where: {
              projectId: release.projectId,
              status: "DONE",
              OR: [{ releaseId: null }, { releaseId: { not: release.id } }],
            },
            select: taskSelect,
            orderBy: [{ completedAt: "desc" }, { updatedAt: "desc" }],
            take: 200,
          }),
      candidateItemsWhere
        ? prisma.backlogItem.findMany({
            where: candidateItemsWhere,
            select: itemDetailSelect,
            orderBy: [{ rank: "asc" }, { code: "asc" }],
            take: 300,
          })
        : Promise.resolve([]),
      prisma.release.findMany({
        where: {
          projectId: release.projectId,
          status: "PLANNED",
          id: { not: release.id },
        },
        orderBy: [{ releaseDate: "asc" }, { createdAt: "asc" }],
        select: { id: true, name: true, releaseDate: true },
      }),
    ]);

  const serializedItems = items.map(({ tasks: itemTasks, ...item }) => {
    const allTaskStatuses = itemTasks.map((task) => task.status);
    const plannedTasks = itemTasks.filter(
      (task) => task.status !== "CANCELLED",
    );
    const doneTaskCount = plannedTasks.filter(
      (task) => task.status === "DONE",
    ).length;
    const readyToShip = isBacklogItemReadyToShip({
      sprintCompletedId: item.sprintCompletedId,
      taskStatuses: allTaskStatuses,
    });
    return {
      ...item,
      taskStatuses: sprintScopedTaskStatuses(
        item.sprintId,
        item.sprintCompletedId,
        itemTasks,
      ),
      readyToShip,
      doneTaskCount,
      totalTaskCount: plannedTasks.length,
      tasks: plannedTasks.map((task) => ({
        id: task.id,
        code: task.code,
        kind: task.kind,
        title: task.title,
        status: task.status,
        completedAt: task.completedAt?.toISOString() ?? null,
        owner: task.owner,
        sprint: task.sprint,
      })),
    };
  });

  const serializedCandidateItems = candidateItems
    .map(({ tasks: itemTasks, ...item }) => {
      const allTaskStatuses = itemTasks.map((task) => task.status);
      const plannedTasks = itemTasks.filter(
        (task) => task.status !== "CANCELLED",
      );
      const doneTaskCount = plannedTasks.filter(
        (task) => task.status === "DONE",
      ).length;
      const readyToShip = isBacklogItemReadyToShip({
        sprintCompletedId: item.sprintCompletedId,
        taskStatuses: allTaskStatuses,
      });
      return {
        ...item,
        taskStatuses: sprintScopedTaskStatuses(
          item.sprintId,
          item.sprintCompletedId,
          itemTasks,
        ),
        readyToShip,
        hasDoneTask: doneTaskCount > 0,
        doneTaskCount,
        totalTaskCount: plannedTasks.length,
      };
    })
    .sort((a, b) => {
      const bucket = (row: {
        readyToShip: boolean;
        sprintId: string | null;
      }) => (row.readyToShip ? 0 : row.sprintId ? 1 : 2);
      const diff = bucket(a) - bucket(b);
      if (diff !== 0) return diff;
      if (a.rank !== b.rank) return a.rank - b.rank;
      return a.code.localeCompare(b.code);
    });

  return {
    release: serializeRelease(release),
    tasks: tasks.map((task) => ({
      ...task,
      completedAt: task.completedAt?.toISOString() ?? null,
    })),
    items: serializedItems,
    candidates: {
      tasks: candidateTasks.map((task) => ({
        ...task,
        completedAt: task.completedAt?.toISOString() ?? null,
      })),
      items: serializedCandidateItems,
    },
    plannedReleases: plannedReleases.map((row) => ({
      id: row.id,
      name: row.name,
      releaseDate: formatCalendarDateString(row.releaseDate),
    })),
  };
}

export async function createRelease(
  user: SessionUser,
  projectId: string,
  input: ReleaseCreateInput,
) {
  if (input.status && input.status !== "PLANNED") {
    await requireManager(user, projectId);
  } else {
    await requireReleaseDatePlanner(user, projectId);
  }
  const project = await getProject(projectId);
  assertProjectAcceptsWrites(project);
  const releaseDate = input.releaseDate
    ? parseRequiredDate(input.releaseDate, "Release date")
    : bangkokTodayDate();
  const name = input.name?.trim() || defaultReleaseName(releaseDate);
  const status = input.status ?? "PLANNED";
  const release = await prisma.release.create({
    data: {
      projectId: project.id,
      name,
      releaseDate,
      status,
    },
    include: {
      project: { select: { id: true, key: true, name: true, status: true } },
    },
  });
  await recordActivity({
    actorId: user.id,
    action: "release.create",
    targetType: "release",
    targetId: release.id,
    summary: `Created release “${release.name}”`,
  });
  revalidateReleaseCaches(project.id, release.id);
  return serializeRelease(release);
}

export async function updateRelease(
  user: SessionUser,
  id: string,
  input: ReleaseUpdateInput,
) {
  const existing = await getReleaseRow(id);
  const changingStatus =
    input.status !== undefined && input.status !== existing.status;
  if (changingStatus) {
    await requireManager(user, existing.projectId);
  } else {
    await requireReleaseDatePlanner(user, existing.projectId);
  }
  assertProjectAcceptsWrites(existing.project);
  const keys = Object.entries(input).filter(([, value]) => value !== undefined);
  if (keys.length === 0) {
    throw new ServiceError("Nothing to update", 400);
  }
  if (input.status && input.status !== existing.status) {
    try {
      assertReleaseTransition(existing.status, input.status);
    } catch (error) {
      wrapRule(error);
    }
  }

  const releaseDate = input.releaseDate
    ? parseRequiredDate(input.releaseDate, "Release date")
    : undefined;
  const isShipping = input.status === "SHIPPED" && existing.status !== "SHIPPED";

  if (!isShipping) {
    const release = await prisma.release.update({
      where: { id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(releaseDate !== undefined ? { releaseDate } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
      },
      include: {
        project: { select: { id: true, key: true, name: true, status: true } },
      },
    });
    await recordActivity({
      actorId: user.id,
      action: "release.update",
      targetType: "release",
      targetId: release.id,
      summary: `Updated release “${release.name}”`,
    });
    revalidateReleaseCaches(existing.projectId, release.id);
    return serializeRelease(release);
  }

  const unfinished: UnfinishedReleaseDisposition =
    input.unfinished === "planned_release"
      ? { kind: "planned_release", targetReleaseId: input.targetReleaseId ?? "" }
      : { kind: "unassign" };

  let targetRelease: {
    id: string;
    status: ReleaseStatus;
    projectId: string;
  } | null = null;
  if (unfinished.kind === "planned_release") {
    if (!unfinished.targetReleaseId) {
      throw new ServiceError(
        "Choose a planned release for unfinished items",
        400,
      );
    }
    targetRelease = await prisma.release.findFirst({
      where: {
        id: unfinished.targetReleaseId,
        project: { workspaceId: (await getCurrentWorkspace()).id },
      },
      select: { id: true, status: true, projectId: true },
    });
  }
  try {
    assertShipDisposition(unfinished, targetRelease, existing.projectId, id);
  } catch (error) {
    wrapRule(error);
  }

  const assignedItems = await prisma.backlogItem.findMany({
    where: { releaseId: id },
    select: {
      id: true,
      status: true,
      sprintCompletedId: true,
      tasks: { select: { id: true, status: true } },
    },
  });
  const patches = shipReleaseItemPatches(
    assignedItems.map((item) => ({
      id: item.id,
      sprintCompletedId: item.sprintCompletedId,
      taskStatuses: item.tasks.map((task) => task.status),
    })),
    id,
    unfinished,
  );
  const readyIds = patches.filter((patch) => patch.ready).map((p) => p.id);
  const unfinishedIds = patches
    .filter((patch) => !patch.ready)
    .map((p) => p.id);
  const nextReleaseId =
    unfinished.kind === "planned_release" ? unfinished.targetReleaseId : null;

  const readyToResolveIds = assignedItems
    .filter((item) => readyIds.includes(item.id) && item.status !== "CLOSED")
    .map((item) => item.id);

  const release = await prisma.$transaction(async (tx) => {
    const updatedRelease = await tx.release.update({
      where: { id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(releaseDate !== undefined ? { releaseDate } : {}),
        status: "SHIPPED",
      },
      include: {
        project: { select: { id: true, key: true, name: true, status: true } },
      },
    });
    if (readyIds.length > 0) {
      await tx.task.updateMany({
        where: {
          backlogItemId: { in: readyIds },
          status: "DONE",
          OR: [{ releaseId: null }, { release: { status: { not: "SHIPPED" } } }],
        },
        data: { releaseId: id },
      });
      await tx.task.updateMany({
        where: {
          backlogItemId: { in: readyIds },
          status: "CANCELLED",
          releaseId: id,
        },
        data: { releaseId: null },
      });
    }
    if (readyToResolveIds.length > 0) {
      await tx.backlogItem.updateMany({
        where: { id: { in: readyToResolveIds } },
        data: { status: "RESOLVED" },
      });
    }
    if (unfinishedIds.length > 0) {
      await tx.backlogItem.updateMany({
        where: { id: { in: unfinishedIds } },
        data: { releaseId: nextReleaseId },
      });
      await tx.task.updateMany({
        where: {
          backlogItemId: { in: unfinishedIds },
          releaseId: id,
        },
        data: { releaseId: nextReleaseId },
      });
    }
    return updatedRelease;
  });

  const summaryParts = [`Shipped release “${release.name}”`];
  if (readyToResolveIds.length > 0) {
    summaryParts.push(`marked ${readyToResolveIds.length} item(s) Resolved`);
  }
  if (unfinishedIds.length > 0) {
    summaryParts.push(
      nextReleaseId
        ? `moved ${unfinishedIds.length} unfinished item(s) to next release`
        : `removed ${unfinishedIds.length} unfinished item(s)`,
    );
  }

  await recordActivity({
    actorId: user.id,
    action: "release.update",
    targetType: "release",
    targetId: release.id,
    summary: summaryParts.join("; "),
  });
  revalidateReleaseCaches(existing.projectId, release.id);
  if (nextReleaseId) {
    revalidatePath(`/releases/${nextReleaseId}`);
  }
  for (const itemId of [...readyToResolveIds, ...unfinishedIds]) {
    revalidatePath(`/backlog/${itemId}`);
  }
  const affectedTaskIds = assignedItems
    .filter((item) => readyIds.includes(item.id) || unfinishedIds.includes(item.id))
    .flatMap((item) => item.tasks.map((task) => task.id));
  for (const taskId of affectedTaskIds) {
    revalidatePath(`/tasks/${taskId}`);
  }
  return serializeRelease(release);
}

export async function assignReleaseWork(
  user: SessionUser,
  id: string,
  input: ReleaseAssignInput,
) {
  const release = await getReleaseRow(id);
  const access = await requireManager(user, release.projectId);
  assertProjectAcceptsWrites(release.project);

  const taskIds = [...new Set(input.taskIds ?? [])];
  const backlogItemIds = [...new Set(input.backlogItemIds ?? [])];
  if (taskIds.length === 0 && backlogItemIds.length === 0) {
    throw new ServiceError("Choose at least one task or backlog item", 400);
  }

  const [tasks, items] = await Promise.all([
    taskIds.length
      ? prisma.task.findMany({
          where: { id: { in: taskIds }, projectId: release.projectId },
          select: {
            id: true,
            backlogItemId: true,
            projectId: true,
            status: true,
            sprintId: true,
            backlogItem: {
              select: {
                kind: true,
                status: true,
                sprintId: true,
                sprintCompletedId: true,
                code: true,
                releaseId: true,
                release: { select: { status: true } },
              },
            },
          },
        })
      : Promise.resolve([]),
    backlogItemIds.length
      ? prisma.backlogItem.findMany({
          where: { id: { in: backlogItemIds }, projectId: release.projectId },
          select: {
            id: true,
            projectId: true,
            kind: true,
            status: true,
            sprintId: true,
            sprintCompletedId: true,
            code: true,
            releaseId: true,
            release: { select: { status: true } },
            tasks: {
              select: { id: true, status: true },
            },
          },
        })
      : Promise.resolve([]),
  ]);

  if (tasks.length !== taskIds.length) {
    throw new ServiceError("Task not found", 404);
  }
  if (items.length !== backlogItemIds.length) {
    throw new ServiceError("Backlog item not found", 404);
  }

  const stampTaskIds = new Set<string>();
  const stampItemIds = new Set<string>();
  const syncWholeItemIds = new Set<string>();
  const previousReleaseIds = new Set<string>();
  const codes = new Set<string>();

  for (const task of tasks) {
    try {
      assertCanAssignRelease({
        role: access.effectiveRole,
        permissions: access.permissions,
        projectStatus: release.project.status,
        release,
        target: toTaskTarget(task),
      });
    } catch (error) {
      wrapRule(error);
    }
    if (task.backlogItem.releaseId && task.backlogItem.releaseId !== release.id) {
      previousReleaseIds.add(task.backlogItem.releaseId);
    }
    if (release.status === "PLANNED") {
      syncWholeItemIds.add(task.backlogItemId);
      stampTaskIds.add(task.id);
    } else {
      const stamps = releaseAssignmentStamps({
        kind: "task",
        taskId: task.id,
        backlogItemId: task.backlogItemId,
        doneTaskIds: [task.id],
      });
      stamps.taskIds.forEach((taskId) => stampTaskIds.add(taskId));
      stampItemIds.add(stamps.backlogItemId);
    }
    codes.add(task.backlogItem.code);
  }

  for (const item of items) {
    const doneTaskIds = item.tasks
      .filter((task) => task.status === "DONE")
      .map((task) => task.id);
    try {
      assertCanAssignRelease({
        role: access.effectiveRole,
        permissions: access.permissions,
        projectStatus: release.project.status,
        release,
        target: toItemTarget(item, doneTaskIds.length > 0),
      });
    } catch (error) {
      wrapRule(error);
    }
    if (item.releaseId && item.releaseId !== release.id) {
      previousReleaseIds.add(item.releaseId);
    }
    if (release.status === "PLANNED") {
      syncWholeItemIds.add(item.id);
      item.tasks.forEach((task) => stampTaskIds.add(task.id));
    } else {
      const stamps = releaseAssignmentStamps({
        kind: "backlog_item",
        backlogItemId: item.id,
        doneTaskIds,
      });
      stamps.taskIds.forEach((taskId) => stampTaskIds.add(taskId));
      stampItemIds.add(stamps.backlogItemId);
    }
    codes.add(item.code);
  }

  await prisma.$transaction(async (tx) => {
    if (syncWholeItemIds.size > 0) {
      await syncBacklogItemsToReleaseTx(
        tx,
        [...syncWholeItemIds],
        release.id,
      );
    }
    if (stampTaskIds.size > 0 && release.status !== "PLANNED") {
      await tx.task.updateMany({
        where: { id: { in: [...stampTaskIds] } },
        data: { releaseId: release.id },
      });
    }
    if (stampItemIds.size > 0) {
      await tx.backlogItem.updateMany({
        where: { id: { in: [...stampItemIds] } },
        data: { releaseId: release.id },
      });
    }
  });

  await recordActivity({
    actorId: user.id,
    action: "release.assign",
    targetType: "release",
    targetId: release.id,
    summary: `Assigned ${[...codes].join(", ")} to “${release.name}”`,
  });
  revalidateReleaseCaches(release.projectId, release.id);
  for (const prevId of previousReleaseIds) {
    revalidatePath(`/releases/${prevId}`);
  }
  for (const itemId of new Set([...syncWholeItemIds, ...stampItemIds])) {
    revalidatePath(`/backlog/${itemId}`);
  }
  for (const taskId of stampTaskIds) {
    revalidatePath(`/tasks/${taskId}`);
  }
  return getRelease(release.id);
}

export async function unassignReleaseWork(
  user: SessionUser,
  id: string,
  input: ReleaseAssignInput,
) {
  const release = await getReleaseRow(id);
  await requireManager(user, release.projectId);
  assertProjectAcceptsWrites(release.project);
  if (release.status !== "PLANNED") {
    throw new ServiceError(
      "Only PLANNED releases can have work unassigned",
      400,
    );
  }

  const taskIds = [...new Set(input.taskIds ?? [])];
  const backlogItemIds = [...new Set(input.backlogItemIds ?? [])];
  if (taskIds.length === 0 && backlogItemIds.length === 0) {
    throw new ServiceError("Choose at least one task or backlog item", 400);
  }

  const affectedTaskRows =
    backlogItemIds.length > 0
      ? await prisma.task.findMany({
          where: {
            backlogItemId: { in: backlogItemIds },
            releaseId: release.id,
          },
          select: { id: true },
        })
      : [];

  await prisma.$transaction(async (tx) => {
    if (taskIds.length > 0) {
      await tx.task.updateMany({
        where: { id: { in: taskIds }, releaseId: release.id },
        data: { releaseId: null },
      });
    }
    if (backlogItemIds.length > 0) {
      await tx.backlogItem.updateMany({
        where: { id: { in: backlogItemIds }, releaseId: release.id },
        data: { releaseId: null },
      });
      await tx.task.updateMany({
        where: { backlogItemId: { in: backlogItemIds }, releaseId: release.id },
        data: { releaseId: null },
      });
    }
  });

  await recordActivity({
    actorId: user.id,
    action: "release.update",
    targetType: "release",
    targetId: release.id,
    summary: `Unassigned work from “${release.name}”`,
  });
  revalidateReleaseCaches(release.projectId, release.id);
  for (const itemId of backlogItemIds) {
    revalidatePath(`/backlog/${itemId}`);
  }
  for (const taskId of new Set([
    ...taskIds,
    ...affectedTaskRows.map((row) => row.id),
  ])) {
    revalidatePath(`/tasks/${taskId}`);
  }
  return getRelease(release.id);
}

export async function setBacklogItemRelease(
  user: SessionUser,
  backlogItemId: string,
  releaseId: string | null,
) {
  const workspace = await getCurrentWorkspace();
  const item = await prisma.backlogItem.findFirst({
    where: {
      id: backlogItemId,
      project: { workspaceId: workspace.id },
    },
    select: {
      id: true,
      code: true,
      projectId: true,
      kind: true,
      status: true,
      sprintId: true,
      sprintCompletedId: true,
      releaseId: true,
      project: { select: { status: true } },
      release: { select: { id: true, name: true, status: true } },
      tasks: { select: { id: true, status: true } },
    },
  });
  if (!item) {
    throw new ServiceError("Backlog item not found", 404);
  }
  const access = await requireManager(user, item.projectId);
  assertProjectAcceptsWrites(item.project);

  if (item.releaseId === releaseId) return;
  if (item.release?.status === "SHIPPED") {
    throw new ServiceError(
      "Items in a shipped release cannot be moved or unassigned",
      400,
    );
  }

  const prevReleaseId = item.releaseId;
  if (releaseId === null) {
    await prisma.$transaction(async (tx) => {
      await syncBacklogItemsToReleaseTx(tx, [item.id], null, prevReleaseId);
    });
    await recordActivity({
      actorId: user.id,
      action: "release.update",
      targetType: "backlog_item",
      targetId: item.id,
      summary: `Removed ${item.code} from release${item.release ? ` “${item.release.name}”` : ""}`,
    });
    revalidateReleaseCaches(item.projectId, prevReleaseId ?? undefined);
    revalidatePath(`/backlog/${item.id}`);
    for (const task of item.tasks) {
      revalidatePath(`/tasks/${task.id}`);
    }
    return;
  }

  const targetRelease = await prisma.release.findFirst({
    where: {
      id: releaseId,
      project: { workspaceId: workspace.id },
    },
    select: { id: true, name: true, projectId: true, status: true },
  });
  if (!targetRelease) {
    throw new ServiceError("Release not found", 404);
  }

  const hasDoneTask = item.tasks.some((task) => task.status === "DONE");
  try {
    assertCanAssignRelease({
      role: access.effectiveRole,
      permissions: access.permissions,
      projectStatus: item.project.status,
      release: targetRelease,
      target: toItemTarget(item, hasDoneTask),
    });
  } catch (error) {
    wrapRule(error);
  }

  await prisma.$transaction(async (tx) => {
    await syncBacklogItemsToReleaseTx(tx, [item.id], targetRelease.id);
  });

  await recordActivity({
    actorId: user.id,
    action: "release.assign",
    targetType: "release",
    targetId: targetRelease.id,
    summary: `Assigned ${item.code} to “${targetRelease.name}”`,
  });
  revalidateReleaseCaches(item.projectId, targetRelease.id);
  if (prevReleaseId) revalidatePath(`/releases/${prevReleaseId}`);
  revalidatePath(`/backlog/${item.id}`);
  for (const task of item.tasks) {
    revalidatePath(`/tasks/${task.id}`);
  }
}

export function parseReleaseStatusFilter(
  value: string | null,
): ReleaseStatus | undefined {
  if (!value) return undefined;
  return isReleaseStatus(value) ? value : undefined;
}
