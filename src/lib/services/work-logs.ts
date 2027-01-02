import { unstable_cache } from "next/cache";
import { formatCalendarDateString } from "@/lib/bangkok-calendar";
import { prisma } from "@/lib/db";
import type { SessionUser } from "@/lib/permissions";
import {
  PERSONAL_EFFORT_NO_PROJECT,
  type PersonalEffortRow,
} from "@/lib/services/personal-efforts";
import {
  getProjectAccess,
  listProjectIdsWithPermission,
} from "@/lib/services/projects";
import { canClaimTaskWithIam } from "@/lib/permissions";
import {
  ACTIVE_TASK_STATUSES,
  taskStatusOptionsWithIam,
  type TaskStatus,
} from "@/lib/pull-task";
import {
  PERSONAL_EFFORT_CATEGORIES,
  type PersonalEffortCategory,
} from "@/lib/validators";
import { fetchCurrentWorkspace } from "@/lib/workspace";
import {
  parseWorkLogCalendarDateRange,
  parseWorkLogDateRange,
  type WorkLogPersonTotal,
  type WorkLogReportTotals,
} from "@/lib/work-log-report";
import type { AppRole } from "@/lib/types";

const WORK_LOG_PAGE_SIZE = 50;
const VALID_CATEGORIES = new Set<string>(PERSONAL_EFFORT_CATEGORIES);

export type WorkLogDetailRow = {
  id: string;
  taskId: string;
  taskCode: string;
  backlogItemId: string;
  backlogCode: string;
  backlogTitle: string;
  projectId: string;
  projectKey: string;
  projectName: string;
  projectStatus: string;
  actorId: string;
  actorName: string;
  role: AppRole;
  action: string;
  effortMinutes: number;
  note: string;
  round: number;
  createdAt: string;
};

export type WorkLogReportResult = {
  totals: WorkLogReportTotals;
  byPerson: WorkLogPersonTotal[];
  myTotalMinutes: number;
  logs: WorkLogDetailRow[];
  page: number;
  pageSize: number;
  totalLogs: number;
  totalPages: number;
  personalLogs: PersonalEffortRow[];
  personalPage: number;
  totalPersonalLogs: number;
  personalTotalPages: number;
  canViewTeam: boolean;
  users: Array<{ id: string; name: string; role: AppRole }>;
  projects: Array<{ id: string; key: string; name: string }>;
  myProjects: Array<{ id: string; key: string; name: string }>;
};

const VALID_ROLES = new Set<string>([
  "QA",
  "DEVELOPER",
  "PM",
  "MANAGEMENT",
  "ADMIN",
  "MEMBER",
]);

function bucketForAction(
  action: string,
  actorRole: string,
): "dev" | "qa" | "pm" {
  if (action === "DEV_HANDOFF" || action === "DEV_COMPLETE") return "dev";
  if (
    action === "QA_PASS" ||
    action === "QA_FAIL" ||
    action === "QA_RESEND_TO_DEV"
  ) {
    return "qa";
  }
  if (actorRole === "QA") return "qa";
  if (actorRole === "PM" || actorRole === "ADMIN") return "pm";
  return "dev";
}

const getWorkLogFilterOptions = unstable_cache(
  async () => {
    const workspace = await fetchCurrentWorkspace();
    const [users, projects] = await Promise.all([
      prisma.user.findMany({
        where: { active: true },
        select: { id: true, name: true, role: true },
        orderBy: { name: "asc" },
      }),
      prisma.project.findMany({
        where: { workspaceId: workspace.id },
        select: { id: true, key: true, name: true },
        orderBy: [{ status: "asc" }, { name: "asc" }],
      }),
    ]);
    return {
      workspaceId: workspace.id,
      users: users.map((u) => ({
        id: u.id,
        name: u.name,
        role: u.role as AppRole,
      })),
      projects,
    };
  },
  ["work-log-filter-options"],
  { revalidate: 60, tags: ["users", "projects"] },
);

export async function getWorkLogReport(
  currentUserId: string,
  filters: {
    from?: string;
    to?: string;
    projectId?: string;
    actorId?: string;
    role?: string;
    category?: string;
    page?: number;
    personalPage?: number;
  },
  userRole?: AppRole,
): Promise<WorkLogReportResult> {
  const filterOptions = await getWorkLogFilterOptions();
  const page = Math.max(1, filters.page ?? 1);
  const skip = (page - 1) * WORK_LOG_PAGE_SIZE;
  const personalPage = Math.max(1, filters.personalPage ?? 1);
  const personalSkip = (personalPage - 1) * WORK_LOG_PAGE_SIZE;

  const allowedProjectIds = userRole
    ? await listProjectIdsWithPermission(
        { id: currentUserId, role: userRole } as Pick<SessionUser, "id" | "role">,
        "work_log.view",
      )
    : null;
  const canViewTeam =
    userRole === "ADMIN" ||
    allowedProjectIds === null ||
    allowedProjectIds.length > 0;
  const visibleProjects =
    allowedProjectIds === null
      ? filterOptions.projects
      : filterOptions.projects.filter((p) => allowedProjectIds.includes(p.id));

  const myProjects = await prisma.project.findMany({
    where: {
      workspaceId: filterOptions.workspaceId,
      status: "ACTIVE",
      ...(userRole === "ADMIN"
        ? {}
        : { members: { some: { userId: currentUserId } } }),
    },
    select: { id: true, key: true, name: true },
    orderBy: { name: "asc" },
  });

  const isNoProjectFilter = filters.projectId === PERSONAL_EFFORT_NO_PROJECT;
  const taskProjectAllowed =
    !isNoProjectFilter &&
    (allowedProjectIds === null ||
      (allowedProjectIds.length > 0 &&
        (!filters.projectId || allowedProjectIds.includes(filters.projectId))));

  const dateBounds = parseWorkLogDateRange({
    from: filters.from,
    to: filters.to,
  });
  const calendarDateBounds = parseWorkLogCalendarDateRange({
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

  const dateFilter =
    dateBounds.gte || dateBounds.lte
      ? {
          createdAt: {
            ...(dateBounds.gte ? { gte: dateBounds.gte } : {}),
            ...(dateBounds.lte ? { lte: dateBounds.lte } : {}),
          },
        }
      : {};
  const projectScope = {
    project: { workspaceId: filterOptions.workspaceId },
    ...(filters.projectId && !isNoProjectFilter
      ? { projectId: filters.projectId }
      : allowedProjectIds !== null
        ? { projectId: { in: allowedProjectIds } }
        : {}),
  };

  const where = {
    ...projectScope,
    ...(filters.actorId ? { actorId: filters.actorId } : {}),
    ...(roleFilter ? { role: roleFilter } : {}),
    ...dateFilter,
  };

  const myWhere = {
    ...projectScope,
    actorId: currentUserId,
    ...dateFilter,
  };

  const workedOnFilter =
    calendarDateBounds.gte || calendarDateBounds.lte
      ? {
          workedOn: {
            ...(calendarDateBounds.gte ? { gte: calendarDateBounds.gte } : {}),
            ...(calendarDateBounds.lte ? { lte: calendarDateBounds.lte } : {}),
          },
        }
      : {};
  const personalProjectFilter = isNoProjectFilter
    ? { projectId: null }
    : filters.projectId
      ? { projectId: filters.projectId }
      : {};

  const personalVisibilityFilter = !canViewTeam
    ? { userId: currentUserId }
    : allowedProjectIds !== null
      ? {
          AND: [
            ...(filters.actorId ? [{ userId: filters.actorId }] : []),
            {
              OR: [
                { userId: currentUserId },
                { projectId: { in: allowedProjectIds } },
              ],
            },
          ],
        }
      : filters.actorId
        ? { userId: filters.actorId }
        : {};

  const personalWhere = {
    workspaceId: filterOptions.workspaceId,
    ...personalVisibilityFilter,
    ...personalProjectFilter,
    ...(categoryFilter ? { category: categoryFilter } : {}),
    ...(roleFilter ? { user: { role: roleFilter } } : {}),
    ...workedOnFilter,
  };

  const myPersonalWhere = {
    workspaceId: filterOptions.workspaceId,
    userId: currentUserId,
    ...personalProjectFilter,
    ...(categoryFilter ? { category: categoryFilter } : {}),
    ...workedOnFilter,
  };

  const [
    rows,
    totalLogs,
    grouped,
    myAgg,
    personalRows,
    totalPersonalLogs,
    personalGrouped,
    myPersonalAgg,
  ] = await Promise.all([
    taskProjectAllowed && !categoryFilter
      ? prisma.taskWorkLog.findMany({
          where,
          select: {
            id: true,
            role: true,
            action: true,
            effortMinutes: true,
            note: true,
            round: true,
            createdAt: true,
            actor: { select: { id: true, name: true } },
            task: { select: { id: true, code: true } },
            backlogItem: { select: { id: true, code: true, title: true } },
            project: { select: { id: true, key: true, name: true, status: true } },
          },
          orderBy: { createdAt: "desc" },
          take: WORK_LOG_PAGE_SIZE,
          skip,
        })
      : Promise.resolve([]),
    taskProjectAllowed && !categoryFilter
      ? prisma.taskWorkLog.count({ where })
      : Promise.resolve(0),
    taskProjectAllowed && !categoryFilter
      ? prisma.taskWorkLog.groupBy({
          by: ["actorId", "role", "action"],
          where,
          _sum: { effortMinutes: true },
          _count: { _all: true },
        })
      : Promise.resolve([]),
    taskProjectAllowed && !categoryFilter
      ? prisma.taskWorkLog.aggregate({
          where: myWhere,
          _sum: { effortMinutes: true },
        })
      : Promise.resolve({ _sum: { effortMinutes: 0 } }),
    prisma.personalEffortLog.findMany({
      where: personalWhere,
      select: {
        id: true,
        userId: true,
        projectId: true,
        taskId: true,
        title: true,
        category: true,
        effortMinutes: true,
        workedOn: true,
        note: true,
        createdAt: true,
        updatedAt: true,
        user: { select: { id: true, name: true, role: true } },
        project: { select: { id: true, key: true, name: true } },
        task: { select: { id: true, code: true, title: true, status: true } },
      },
      orderBy: [{ workedOn: "desc" }, { createdAt: "desc" }],
      take: WORK_LOG_PAGE_SIZE,
      skip: personalSkip,
    }),
    prisma.personalEffortLog.count({ where: personalWhere }),
    prisma.personalEffortLog.groupBy({
      by: ["userId"],
      where: personalWhere,
      _sum: { effortMinutes: true },
      _count: { _all: true },
    }),
    prisma.personalEffortLog.aggregate({
      where: myPersonalWhere,
      _sum: { effortMinutes: true },
    }),
  ]);

  const userById = new Map(
    filterOptions.users.map((u) => [u.id, { name: u.name, role: u.role }]),
  );
  const missingActorIds = [
    ...new Set([
      ...grouped.map((g) => g.actorId),
      ...personalGrouped.map((g) => g.userId),
    ]).values(),
  ].filter((id) => !userById.has(id));
  if (missingActorIds.length > 0) {
    const inactiveUsers = await prisma.user.findMany({
      where: { id: { in: missingActorIds } },
      select: { id: true, name: true, role: true },
    });
    for (const u of inactiveUsers) {
      userById.set(u.id, { name: u.name, role: u.role as AppRole });
    }
  }
  const totals: WorkLogReportTotals = {
    rounds: 0,
    devMinutes: 0,
    qaMinutes: 0,
    pmMinutes: 0,
    personalMinutes: 0,
    totalMinutes: 0,
  };
  const personMap = new Map<string, WorkLogPersonTotal>();

  for (const g of grouped) {
    const minutes = g._sum.effortMinutes ?? 0;
    const count = g._count._all;
    const bucket = bucketForAction(g.action, g.role);
    totals.rounds += count;
    totals.totalMinutes += minutes;
    if (bucket === "dev") totals.devMinutes += minutes;
    else if (bucket === "qa") totals.qaMinutes += minutes;
    else totals.pmMinutes += minutes;

    let entry = personMap.get(g.actorId);
    if (!entry) {
      entry = {
        actorId: g.actorId,
        actorName: userById.get(g.actorId)?.name ?? "Unknown",
        actorRole: g.role,
        rounds: 0,
        devMinutes: 0,
        qaMinutes: 0,
        pmMinutes: 0,
        personalMinutes: 0,
        totalMinutes: 0,
      };
      personMap.set(g.actorId, entry);
    }
    entry.rounds += count;
    entry.totalMinutes += minutes;
    if (bucket === "dev") entry.devMinutes += minutes;
    else if (bucket === "qa") entry.qaMinutes += minutes;
    else entry.pmMinutes += minutes;
  }

  for (const pg of personalGrouped) {
    const minutes = pg._sum.effortMinutes ?? 0;
    const count = pg._count._all;
    totals.rounds += count;
    totals.personalMinutes += minutes;
    totals.totalMinutes += minutes;

    let entry = personMap.get(pg.userId);
    if (!entry) {
      const userInfo = userById.get(pg.userId);
      entry = {
        actorId: pg.userId,
        actorName: userInfo?.name ?? "Unknown",
        actorRole: userInfo?.role ?? "MEMBER",
        rounds: 0,
        devMinutes: 0,
        qaMinutes: 0,
        pmMinutes: 0,
        personalMinutes: 0,
        totalMinutes: 0,
      };
      personMap.set(pg.userId, entry);
    }
    entry.rounds += count;
    entry.personalMinutes += minutes;
    entry.totalMinutes += minutes;
  }

  const byPerson = [...personMap.values()].sort(
    (a, b) => b.totalMinutes - a.totalMinutes,
  );
  const myTotalMinutes =
    (myAgg._sum.effortMinutes ?? 0) + (myPersonalAgg._sum.effortMinutes ?? 0);
  const totalPages = Math.max(1, Math.ceil(totalLogs / WORK_LOG_PAGE_SIZE));
  const personalTotalPages = Math.max(
    1,
    Math.ceil(totalPersonalLogs / WORK_LOG_PAGE_SIZE),
  );

  return {
    totals,
    byPerson,
    myTotalMinutes,
    logs: rows.map((r) => ({
      id: r.id,
      taskId: r.task.id,
      taskCode: r.task.code,
      backlogItemId: r.backlogItem.id,
      backlogCode: r.backlogItem.code,
      backlogTitle: r.backlogItem.title,
      projectId: r.project.id,
      projectKey: r.project.key,
      projectName: r.project.name,
      projectStatus: r.project.status,
      actorId: r.actor.id,
      actorName: r.actor.name,
      role: r.role as AppRole,
      action: r.action,
      effortMinutes: r.effortMinutes,
      note: r.note,
      round: r.round,
      createdAt: r.createdAt.toISOString(),
    })),
    page,
    pageSize: WORK_LOG_PAGE_SIZE,
    totalLogs,
    totalPages,
    personalLogs: personalRows.map((p) => ({
      id: p.id,
      userId: p.userId,
      userName: p.user.name,
      userRole: p.user.role as AppRole,
      projectId: p.project?.id ?? null,
      projectKey: p.project?.key ?? null,
      projectName: p.project?.name ?? null,
      taskId: p.task?.id ?? null,
      taskCode: p.task?.code ?? null,
      taskTitle: p.task?.title ?? null,
      taskStatus: (p.task?.status as TaskStatus) ?? null,
      title: p.title,
      category: p.category as PersonalEffortCategory,
      effortMinutes: p.effortMinutes,
      workedOn: formatCalendarDateString(p.workedOn) ?? "",
      note: p.note,
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
    })),
    personalPage,
    totalPersonalLogs,
    personalTotalPages,
    canViewTeam,
    users: filterOptions.users,
    projects: visibleProjects,
    myProjects,
  };
}

export type WorkQueueTaskRow = {
  id: string;
  code: string;
  title: string;
  kind: "DEV" | "QA" | "PM";
  status: TaskStatus;
  ownerId: string | null;
  projectId: string;
  projectKey: string;
  projectName: string;
  projectStatus: string;
  sprintId: string | null;
  sprintName: string | null;
  sprintState: string | null;
  backlogItemId: string;
  backlogCode: string;
  backlogTitle: string;
  developerEffort: number | null;
  qaEffort: number | null;
  personalMinutes: number;
  personalEntriesCount: number;
  allowedNextStatuses: TaskStatus[];
  canAccept: boolean;
};

export type LinkableTaskOption = {
  id: string;
  code: string;
  title: string;
  status: TaskStatus;
  projectId: string;
  projectKey: string;
  isMine: boolean;
};

export type MyWorkQueueResult = {
  myIncompleteTasks: WorkQueueTaskRow[];
  unassignedTasks: WorkQueueTaskRow[];
  linkableTasks: LinkableTaskOption[];
};

const LINKABLE_TASKS_LIMIT = 100;

export async function getMyWorkQueueTasks(
  userId: string,
  userRole: AppRole,
  projectIdFilter?: string,
): Promise<MyWorkQueueResult> {
  const workspace = await fetchCurrentWorkspace();
  const isNoProject = projectIdFilter === PERSONAL_EFFORT_NO_PROJECT;
  if (isNoProject) {
    return {
      myIncompleteTasks: [],
      unassignedTasks: [],
      linkableTasks: [],
    };
  }

  const userRef = { id: userId, role: userRole } as Pick<
    SessionUser,
    "id" | "role"
  >;
  const claimProjectIds = await listProjectIdsWithPermission(
    userRef,
    "tasks.claim",
  );

  const projectMembershipFilter =
    userRole === "ADMIN"
      ? {}
      : { members: { some: { userId } } };

  const taskSelect = {
    id: true,
    code: true,
    title: true,
    kind: true,
    status: true,
    ownerId: true,
    projectId: true,
    sprintId: true,
    developerEffort: true,
    qaEffort: true,
    backlogItemId: true,
    project: { select: { id: true, key: true, name: true, status: true } },
    sprint: { select: { id: true, name: true, state: true } },
    backlogItem: { select: { id: true, code: true, title: true } },
  } as const;

  const activeStatuses = [...ACTIVE_TASK_STATUSES];

  const [myRows, unassignedRows, otherLinkableRows] = await Promise.all([
    prisma.task.findMany({
      where: {
        project: {
          workspaceId: workspace.id,
          status: "ACTIVE",
        },
        ownerId: userId,
        status: { in: activeStatuses },
        ...(projectIdFilter ? { projectId: projectIdFilter } : {}),
      },
      select: taskSelect,
      orderBy: [{ updatedAt: "desc" }],
      take: 50,
    }),
    claimProjectIds === null || claimProjectIds.length > 0
      ? prisma.task.findMany({
          where: {
            project: {
              workspaceId: workspace.id,
              status: "ACTIVE",
            },
            sprint: { state: "ACTIVE" },
            ownerId: null,
            status: { in: activeStatuses },
            ...(projectIdFilter
              ? {
                  projectId:
                    claimProjectIds === null ||
                    claimProjectIds.includes(projectIdFilter)
                      ? projectIdFilter
                      : "__none__",
                }
              : claimProjectIds !== null
                ? { projectId: { in: claimProjectIds } }
                : {}),
          },
          select: taskSelect,
          orderBy: [{ updatedAt: "desc" }],
          take: 40,
        })
      : Promise.resolve([]),
    prisma.task.findMany({
      where: {
        project: {
          workspaceId: workspace.id,
          status: "ACTIVE",
          ...projectMembershipFilter,
        },
        status: { in: activeStatuses },
        OR: [{ ownerId: null }, { ownerId: { not: userId } }],
      },
      select: {
        id: true,
        code: true,
        title: true,
        status: true,
        projectId: true,
        project: { select: { key: true } },
        backlogItem: { select: { title: true } },
      },
      orderBy: [{ updatedAt: "desc" }],
      take: LINKABLE_TASKS_LIMIT,
    }),
  ]);

  const allQueueTaskIds = [
    ...new Set([
      ...myRows.map((t) => t.id),
      ...unassignedRows.map((t) => t.id),
    ]),
  ];
  const uniqueProjectIds = [
    ...new Set([
      ...myRows.map((t) => t.projectId),
      ...unassignedRows.map((t) => t.projectId),
    ]),
  ];

  const [personalAggs, accessEntries] = await Promise.all([
    allQueueTaskIds.length > 0
      ? prisma.personalEffortLog.groupBy({
          by: ["taskId"],
          where: {
            workspaceId: workspace.id,
            taskId: { in: allQueueTaskIds },
          },
          _sum: { effortMinutes: true },
          _count: { _all: true },
        })
      : Promise.resolve([]),
    Promise.all(
      uniqueProjectIds.map(async (pid) => [
        pid,
        await getProjectAccess(userRef, pid),
      ] as const),
    ),
  ]);

  const personalByTaskId = new Map<string, { minutes: number; count: number }>();
  for (const agg of personalAggs) {
    if (!agg.taskId) continue;
    personalByTaskId.set(agg.taskId, {
      minutes: agg._sum.effortMinutes ?? 0,
      count: agg._count._all,
    });
  }
  const accessByProject = new Map(accessEntries);

  function toQueueRow(
    row: (typeof myRows)[number],
    isUnassignedList: boolean,
  ): WorkQueueTaskRow {
    const access = accessByProject.get(row.projectId);
    const status = row.status as TaskStatus;
    const isActiveSprint = row.sprint?.state === "ACTIVE";
    const allowedNextStatuses =
      !isUnassignedList && access && isActiveSprint
        ? taskStatusOptionsWithIam(
            access.permissions,
            status,
            row.ownerId,
            userId,
          )
        : [];
    const canAccept =
      isUnassignedList &&
      access != null &&
      isActiveSprint &&
      canClaimTaskWithIam(access, row.ownerId);
    const pe = personalByTaskId.get(row.id) ?? { minutes: 0, count: 0 };

    return {
      id: row.id,
      code: row.code,
      title: row.title || row.backlogItem.title,
      kind: row.kind as "DEV" | "QA" | "PM",
      status,
      ownerId: row.ownerId,
      projectId: row.project.id,
      projectKey: row.project.key,
      projectName: row.project.name,
      projectStatus: row.project.status,
      sprintId: row.sprint?.id ?? null,
      sprintName: row.sprint?.name ?? null,
      sprintState: row.sprint?.state ?? null,
      backlogItemId: row.backlogItem.id,
      backlogCode: row.backlogItem.code,
      backlogTitle: row.backlogItem.title,
      developerEffort: row.developerEffort,
      qaEffort: row.qaEffort,
      personalMinutes: pe.minutes,
      personalEntriesCount: pe.count,
      allowedNextStatuses,
      canAccept,
    };
  }

  const myIncompleteTasks = myRows.map((r) => toQueueRow(r, false));
  const unassignedTasks = unassignedRows
    .map((r) => toQueueRow(r, true))
    .filter((r) => r.canAccept);

  const seenLinkable = new Set<string>();
  const linkableTasks: LinkableTaskOption[] = [];
  for (const r of myRows) {
    if (seenLinkable.has(r.id)) continue;
    seenLinkable.add(r.id);
    linkableTasks.push({
      id: r.id,
      code: r.code,
      title: r.title || r.backlogItem.title,
      status: r.status as TaskStatus,
      projectId: r.projectId,
      projectKey: r.project.key,
      isMine: true,
    });
  }
  for (const r of otherLinkableRows) {
    if (seenLinkable.has(r.id)) continue;
    seenLinkable.add(r.id);
    linkableTasks.push({
      id: r.id,
      code: r.code,
      title: r.title || r.backlogItem.title,
      status: r.status as TaskStatus,
      projectId: r.projectId,
      projectKey: r.project.key,
      isMine: false,
    });
  }

  return {
    myIncompleteTasks,
    unassignedTasks,
    linkableTasks,
  };
}
