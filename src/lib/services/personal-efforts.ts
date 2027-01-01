import { recordActivity } from "@/lib/activity-log";
import {
  bangkokTodayDate,
  formatCalendarDateString,
  parseCalendarDateString,
} from "@/lib/bangkok-calendar";
import { prisma } from "@/lib/db";
import type { SessionUser } from "@/lib/permissions";
import { ServiceError } from "@/lib/services/errors";
import { userHasPermissionInAnyProject } from "@/lib/services/projects";
import {
  PERSONAL_EFFORT_CATEGORIES,
  type PersonalEffortCategory,
} from "@/lib/validators";
import {
  PERSONAL_EFFORT_NO_PROJECT,
  parseWorkLogCalendarDateRange,
} from "@/lib/work-log-report";
import { fetchCurrentWorkspace } from "@/lib/workspace";
import type { AppRole } from "@/lib/types";

const PERSONAL_EFFORT_PAGE_SIZE = 50;
export { PERSONAL_EFFORT_NO_PROJECT };

const VALID_ROLES = new Set<string>([
  "QA",
  "DEVELOPER",
  "PM",
  "MANAGEMENT",
  "ADMIN",
  "MEMBER",
]);

const VALID_CATEGORIES = new Set<string>(PERSONAL_EFFORT_CATEGORIES);

export type PersonalEffortRow = {
  id: string;
  userId: string;
  userName: string;
  userRole: AppRole;
  projectId: string | null;
  projectKey: string | null;
  projectName: string | null;
  title: string;
  category: PersonalEffortCategory;
  effortMinutes: number;
  workedOn: string;
  note: string;
  createdAt: string;
  updatedAt: string;
};

const rowSelect = {
  id: true,
  userId: true,
  projectId: true,
  title: true,
  category: true,
  effortMinutes: true,
  workedOn: true,
  note: true,
  createdAt: true,
  updatedAt: true,
  user: { select: { id: true, name: true, role: true } },
  project: { select: { id: true, key: true, name: true } },
} as const;

function serializeRow(row: {
  id: string;
  userId: string;
  projectId: string | null;
  title: string;
  category: string;
  effortMinutes: number;
  workedOn: Date;
  note: string;
  createdAt: Date;
  updatedAt: Date;
  user: { id: string; name: string; role: string };
  project: { id: string; key: string; name: string } | null;
}): PersonalEffortRow {
  return {
    id: row.id,
    userId: row.userId,
    userName: row.user.name,
    userRole: row.user.role as AppRole,
    projectId: row.project?.id ?? null,
    projectKey: row.project?.key ?? null,
    projectName: row.project?.name ?? null,
    title: row.title,
    category: row.category as PersonalEffortCategory,
    effortMinutes: row.effortMinutes,
    workedOn: formatCalendarDateString(row.workedOn) ?? "",
    note: row.note,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function assertProjectAccess(
  user: Pick<SessionUser, "id" | "role">,
  workspaceId: string,
  projectId: string,
) {
  const project = await prisma.project.findFirst({
    where: { id: projectId, workspaceId },
    select: { id: true },
  });
  if (!project) {
    throw new ServiceError("Project not found", 404);
  }
  if (user.role !== "ADMIN") {
    const membership = await prisma.projectMember.findUnique({
      where: {
        projectId_userId: { projectId, userId: user.id },
      },
      select: { id: true },
    });
    if (!membership) {
      throw new ServiceError("Forbidden", 403);
    }
  }
}

export async function createPersonalEffort(
  user: SessionUser,
  input: {
    title: string;
    category: PersonalEffortCategory;
    effortMinutes: number;
    workedOn?: string;
    projectId?: string | null;
    note?: string;
  },
): Promise<PersonalEffortRow> {
  const workspace = await fetchCurrentWorkspace();
  let workedOnDate: Date;
  if (input.workedOn) {
    const parsed = parseCalendarDateString(input.workedOn);
    if (!parsed) throw new ServiceError("Invalid date", 400);
    workedOnDate = parsed;
  } else {
    workedOnDate = bangkokTodayDate();
  }

  const projectId = input.projectId ?? null;
  if (projectId) {
    await assertProjectAccess(user, workspace.id, projectId);
  }

  const created = await prisma.personalEffortLog.create({
    data: {
      workspaceId: workspace.id,
      userId: user.id,
      projectId,
      title: input.title,
      category: input.category,
      effortMinutes: input.effortMinutes,
      workedOn: workedOnDate,
      note: input.note ?? "",
    },
    select: rowSelect,
  });

  await recordActivity({
    actorId: user.id,
    action: "personal_effort.create",
    targetType: "personal_effort",
    targetId: created.id,
    summary: `Logged personal effort "${created.title}" (${created.effortMinutes}m)`,
  });

  return serializeRow(created);
}

export async function updatePersonalEffort(
  user: SessionUser,
  id: string,
  input: {
    title?: string;
    category?: PersonalEffortCategory;
    effortMinutes?: number;
    workedOn?: string;
    projectId?: string | null;
    note?: string;
  },
): Promise<PersonalEffortRow> {
  const workspace = await fetchCurrentWorkspace();
  const existing = await prisma.personalEffortLog.findFirst({
    where: { id, workspaceId: workspace.id },
    select: { id: true, userId: true },
  });
  if (!existing) {
    throw new ServiceError("Personal effort log not found", 404);
  }
  if (existing.userId !== user.id && user.role !== "ADMIN") {
    throw new ServiceError("Forbidden", 403);
  }

  let workedOnDate: Date | undefined;
  if (input.workedOn !== undefined) {
    const parsed = parseCalendarDateString(input.workedOn);
    if (!parsed) throw new ServiceError("Invalid date", 400);
    workedOnDate = parsed;
  }

  if (input.projectId !== undefined && input.projectId !== null) {
    await assertProjectAccess(user, workspace.id, input.projectId);
  }

  const updated = await prisma.personalEffortLog.update({
    where: { id: existing.id },
    data: {
      ...(input.title !== undefined ? { title: input.title } : {}),
      ...(input.category !== undefined ? { category: input.category } : {}),
      ...(input.effortMinutes !== undefined
        ? { effortMinutes: input.effortMinutes }
        : {}),
      ...(workedOnDate !== undefined ? { workedOn: workedOnDate } : {}),
      ...(input.projectId !== undefined ? { projectId: input.projectId } : {}),
      ...(input.note !== undefined ? { note: input.note } : {}),
    },
    select: rowSelect,
  });

  await recordActivity({
    actorId: user.id,
    action: "personal_effort.update",
    targetType: "personal_effort",
    targetId: updated.id,
    summary: `Updated personal effort "${updated.title}" (${updated.effortMinutes}m)`,
  });

  return serializeRow(updated);
}

export async function deletePersonalEffort(
  user: SessionUser,
  id: string,
): Promise<{ ok: true; id: string }> {
  const workspace = await fetchCurrentWorkspace();
  const existing = await prisma.personalEffortLog.findFirst({
    where: { id, workspaceId: workspace.id },
    select: { id: true, userId: true, title: true },
  });
  if (!existing) {
    throw new ServiceError("Personal effort log not found", 404);
  }
  if (existing.userId !== user.id && user.role !== "ADMIN") {
    throw new ServiceError("Forbidden", 403);
  }

  await prisma.personalEffortLog.delete({ where: { id: existing.id } });

  await recordActivity({
    actorId: user.id,
    action: "personal_effort.delete",
    targetType: "personal_effort",
    targetId: existing.id,
    summary: `Deleted personal effort "${existing.title}"`,
  });

  return { ok: true, id: existing.id };
}

export async function listPersonalEfforts(
  user: SessionUser,
  filters: {
    from?: string;
    to?: string;
    projectId?: string;
    actorId?: string;
    category?: string;
    role?: string;
    page?: number;
  },
): Promise<{
  logs: PersonalEffortRow[];
  page: number;
  pageSize: number;
  totalLogs: number;
  totalPages: number;
  canViewTeam: boolean;
}> {
  const workspace = await fetchCurrentWorkspace();
  const canViewTeam =
    user.role === "ADMIN" ||
    (await userHasPermissionInAnyProject(user, "work_log.view"));

  const page = Math.max(1, filters.page ?? 1);
  const skip = (page - 1) * PERSONAL_EFFORT_PAGE_SIZE;
  const dateBounds = parseWorkLogCalendarDateRange({
    from: filters.from,
    to: filters.to,
  });
  const roleFilter =
    filters.role && VALID_ROLES.has(filters.role)
      ? (filters.role as AppRole)
      : undefined;
  const categoryFilter =
    filters.category && VALID_CATEGORIES.has(filters.category)
      ? (filters.category as PersonalEffortCategory)
      : undefined;

  const where = {
    workspaceId: workspace.id,
    ...(!canViewTeam
      ? { userId: user.id }
      : filters.actorId
        ? { userId: filters.actorId }
        : {}),
    ...(filters.projectId === PERSONAL_EFFORT_NO_PROJECT
      ? { projectId: null }
      : filters.projectId
        ? { projectId: filters.projectId }
        : {}),
    ...(categoryFilter ? { category: categoryFilter } : {}),
    ...(roleFilter ? { user: { role: roleFilter } } : {}),
    ...(dateBounds.gte || dateBounds.lte
      ? {
          workedOn: {
            ...(dateBounds.gte ? { gte: dateBounds.gte } : {}),
            ...(dateBounds.lte ? { lte: dateBounds.lte } : {}),
          },
        }
      : {}),
  };

  const [rows, totalLogs] = await Promise.all([
    prisma.personalEffortLog.findMany({
      where,
      select: rowSelect,
      orderBy: [{ workedOn: "desc" }, { createdAt: "desc" }],
      take: PERSONAL_EFFORT_PAGE_SIZE,
      skip,
    }),
    prisma.personalEffortLog.count({ where }),
  ]);

  return {
    logs: rows.map(serializeRow),
    page,
    pageSize: PERSONAL_EFFORT_PAGE_SIZE,
    totalLogs,
    totalPages: Math.max(1, Math.ceil(totalLogs / PERSONAL_EFFORT_PAGE_SIZE)),
    canViewTeam,
  };
}
