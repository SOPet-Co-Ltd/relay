import { unstable_cache } from "next/cache";
import { sprintScopedTaskStatuses } from "@/lib/backlog-progress";
import { bangkokTodayDate } from "@/lib/bangkok-calendar";
import { prisma } from "@/lib/db";
import {
  backlogWorkspaceWhere,
  emptyIssueStatusCounts,
  fillStatusCounts,
  openUnassignedBacklogWhere,
  overdueBacklogWhere,
} from "@/lib/dashboard-aggregates";
import { listProjectIdsWithPermission } from "@/lib/services/projects";
import type { AppRole } from "@/lib/types";
import {
  listActiveSprintTasksForUser,
  listDeveloperMyWorkTasks,
  listUnpulledActiveSprintItems,
  type ActiveSprintTaskRow,
  type DeveloperMyWorkTaskRow,
  type UnpulledSprintItemRow,
} from "@/lib/services/effort-reports";
import { fetchCurrentWorkspace } from "@/lib/workspace";

export type DashboardStats = {
  statusCounts: Record<string, number>;
  total: number;
  openUnassigned: number;
  assignedToMe: number;
  createdByMe: number;
  overdueAssignedToMe: number;
  overdueWorkspace: number;
  recent: Array<{
    id: string;
    code: string;
    title: string;
    status: string;
    sprintId: string | null;
    sprintCompletedId: string | null;
    taskStatuses: string[];
    sprintName: string | null;
    updatedAt: string;
    createdBy: { name: string };
    assignee: { name: string } | null;
  }>;
  activeSprintTasks: ActiveSprintTaskRow[];
  unpulledSprintItems: UnpulledSprintItemRow[];
  developerMyWorkTasks: DeveloperMyWorkTaskRow[];
};

async function fetchDashboardStats(
  userId: string,
  role: string,
): Promise<DashboardStats> {
  const today = bangkokTodayDate();
  const [workspace, allowedProjectIds] = await Promise.all([
    fetchCurrentWorkspace(),
    listProjectIdsWithPermission(
      { id: userId, role: role as AppRole },
      "reports.dashboard_view",
    ),
  ]);
  if (allowedProjectIds !== null && allowedProjectIds.length === 0) {
    return {
      statusCounts: emptyIssueStatusCounts(),
      total: 0,
      openUnassigned: 0,
      assignedToMe: 0,
      createdByMe: 0,
      overdueAssignedToMe: 0,
      overdueWorkspace: 0,
      recent: [],
      activeSprintTasks: [],
      unpulledSprintItems: [],
      developerMyWorkTasks: [],
    };
  }
  const scoped = backlogWorkspaceWhere(workspace.id, allowedProjectIds);
  const overdueBase = overdueBacklogWhere(
    workspace.id,
    today,
    allowedProjectIds,
  );

  const [
    byStatus,
    assignedToMe,
    createdByMe,
    openUnassigned,
    overdueAssignedToMe,
    overdueWorkspace,
    recent,
    activeSprintTasks,
    unpulledSprintItems,
    developerMyWorkTasks,
  ] = await Promise.all([
    prisma.backlogItem.groupBy({
      by: ["status"],
      where: scoped,
      _count: { _all: true },
    }),
    role === "DEVELOPER" || role === "ADMIN"
      ? prisma.backlogItem.count({ where: { assigneeId: userId, ...scoped } })
      : Promise.resolve(0),
    role === "QA" || role === "ADMIN"
      ? prisma.backlogItem.count({ where: { createdById: userId, ...scoped } })
      : Promise.resolve(0),
    prisma.backlogItem.count({
      where: openUnassignedBacklogWhere(workspace.id, allowedProjectIds),
    }),
    role === "DEVELOPER" || role === "ADMIN"
      ? prisma.backlogItem.count({
          where: { assigneeId: userId, ...overdueBase },
        })
      : Promise.resolve(0),
    role === "PM" || role === "ADMIN"
      ? prisma.backlogItem.count({ where: overdueBase })
      : Promise.resolve(0),
    prisma.backlogItem.findMany({
      where: scoped,
      take: 8,
      orderBy: { updatedAt: "desc" },
      select: {
        id: true,
        code: true,
        title: true,
        status: true,
        sprintId: true,
        sprintCompletedId: true,
        updatedAt: true,
        createdBy: { select: { name: true } },
        assignee: { select: { name: true } },
        sprint: { select: { name: true } },
        tasks: { select: { sprintId: true, status: true } },
      },
    }),
    role === "DEVELOPER" || role === "ADMIN"
      ? listActiveSprintTasksForUser(userId, allowedProjectIds)
      : Promise.resolve([]),
    role === "DEVELOPER" || role === "ADMIN"
      ? listUnpulledActiveSprintItems(30, allowedProjectIds)
      : Promise.resolve([]),
    role === "DEVELOPER" || role === "ADMIN"
      ? listDeveloperMyWorkTasks(userId, 20, allowedProjectIds)
      : Promise.resolve([]),
  ]);

  const total = byStatus.reduce((sum, row) => sum + row._count._all, 0);

  return {
    statusCounts: fillStatusCounts(byStatus),
    total,
    openUnassigned,
    assignedToMe,
    createdByMe,
    overdueAssignedToMe,
    overdueWorkspace,
    recent: recent.map((item) => ({
      id: item.id,
      code: item.code,
      title: item.title,
      status: item.status,
      sprintId: item.sprintId,
      sprintCompletedId: item.sprintCompletedId,
      taskStatuses: sprintScopedTaskStatuses(
        item.sprintId,
        item.sprintCompletedId,
        item.tasks,
      ),
      sprintName: item.sprint?.name ?? null,
      updatedAt: item.updatedAt.toISOString(),
      createdBy: item.createdBy,
      assignee: item.assignee,
    })),
    activeSprintTasks,
    unpulledSprintItems,
    developerMyWorkTasks,
  };
}

/** User-scoped short cache — bust via `revalidateTag("dashboard-stats")`. */
export function getDashboardStats(userId: string, role: string) {
  return unstable_cache(
    () => fetchDashboardStats(userId, role),
    ["dashboard-stats-v3", userId, role],
    { revalidate: 30, tags: ["dashboard-stats"] },
  )();
}
