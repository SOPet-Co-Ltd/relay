import { recordActivity } from "@/lib/activity-log";
import { prisma } from "@/lib/db";
import {
  deriveVisibleSectionsFromPermissions,
  hasAnyPermission,
  hasPermission,
  normalizeIamPermissions,
  type IamPermission,
} from "@/lib/iam";
import { canManageProjects, isWorkspaceAdmin, type SessionUser } from "@/lib/permissions";
import {
  normalizeVisibleSections,
  resolveProjectAccessFromMembership,
  type ProjectAccess,
  type ProjectRole,
  type ProjectSection,
} from "@/lib/project-access";
import {
  revalidateIssueCaches,
  revalidateProjectNavCaches,
  revalidateUserCaches,
} from "@/lib/revalidate-issues";
import { ServiceError } from "@/lib/services/errors";
import {
  ensureWorkspaceIamRoles,
  getBuiltInRolePermissionsMap,
  listWorkspaceIamRolesFresh,
  type IamRoleView,
} from "@/lib/services/iam-roles";
import {
  fetchCurrentWorkspace,
  getCurrentWorkspace,
} from "@/lib/workspace";
import { cache } from "react";
import { revalidatePath, unstable_cache } from "next/cache";

export { canManageProjects };

export type ProjectStatus = "ACTIVE" | "ARCHIVED";

export type ProjectNavEntry = {
  id: string;
  key: string;
  name: string;
  status: ProjectStatus;
  effectiveRole: ProjectAccess["effectiveRole"];
  iamRoleId: string | null;
  iamRoleName: string;
  customRoleName: string;
  useCustomPermissions: boolean;
  permissions: IamPermission[];
  visibleSections: ProjectSection[];
};

const PROJECT_KEY_RE = /^[A-Z][A-Z0-9]{0,9}$/;

export function projectAllowsWrites(status: string): boolean {
  return status === "ACTIVE";
}

export function assertProjectAcceptsWrites(project: { status: string }) {
  if (!projectAllowsWrites(project.status)) {
    throw new ServiceError(
      "Archived project does not accept new tickets or task changes",
      400,
    );
  }
}

function requireProjectManager(user: SessionUser) {
  if (!canManageProjects(user.role)) {
    throw new ServiceError("Only admin can manage projects", 403);
  }
}

/** Lightweight project + access entries for the sidebar navigation. */
export const listUserProjectNavs = cache(async function listUserProjectNavs(
  user: Pick<SessionUser, "id" | "role">,
): Promise<ProjectNavEntry[]> {
  return unstable_cache(
    async () => {
      const workspace = await fetchCurrentWorkspace();
      const builtInPermsMap = await getBuiltInRolePermissionsMap(workspace.id);
      const isAdmin = isWorkspaceAdmin(user.role);
      const rows = await prisma.project.findMany({
        where: {
          workspaceId: workspace.id,
          ...(isAdmin ? {} : { members: { some: { userId: user.id } } }),
        },
        orderBy: [{ status: "asc" }, { name: "asc" }],
        select: {
          id: true,
          key: true,
          name: true,
          status: true,
          members: {
            where: { userId: user.id },
            take: 1,
            select: {
              role: true,
              iamRoleId: true,
              customRoleName: true,
              visibleSections: true,
              permissions: true,
              useCustomPermissions: true,
              iamRole: {
                select: {
                  id: true,
                  name: true,
                  baseRole: true,
                  permissions: true,
                },
              },
            },
          },
        },
      });

      const result: ProjectNavEntry[] = [];
      for (const row of rows) {
        const membership = row.members[0] ?? null;
        const access = resolveProjectAccessFromMembership({
          userRole: user.role,
          projectId: row.id,
          membership,
          builtInRolePermissions: membership
            ? (builtInPermsMap.get(membership.role) ?? null)
            : null,
        });
        if (!access) continue;
        result.push({
          id: row.id,
          key: row.key,
          name: row.name,
          status: row.status as ProjectStatus,
          effectiveRole: access.effectiveRole,
          iamRoleId: access.iamRoleId,
          iamRoleName: access.iamRoleName,
          customRoleName: access.customRoleName,
          useCustomPermissions: access.useCustomPermissions,
          permissions: access.permissions,
          visibleSections: access.visibleSections,
        });
      }
      return result;
    },
    ["user-project-navs", user.id, user.role],
    { revalidate: 60, tags: ["project-navs", "projects", "iam-roles"] },
  )();
});

/** Projects visible to the given user (ADMIN sees all; others see assigned only). */
export async function listProjectsForUser(user: Pick<SessionUser, "id" | "role">) {
  const workspace = await getCurrentWorkspace();
  return prisma.project.findMany({
    where: {
      workspaceId: workspace.id,
      ...(isWorkspaceAdmin(user.role)
        ? {}
        : { members: { some: { userId: user.id } } }),
    },
    orderBy: [{ status: "asc" }, { name: "asc" }],
  });
}

/** All projects in the current workspace (PMS-WS-003). */
export async function listProjects() {
  const workspace = await getCurrentWorkspace();
  return prisma.project.findMany({
    where: { workspaceId: workspace.id },
    orderBy: [{ status: "asc" }, { name: "asc" }],
  });
}

export async function listProjectsWithCounts(
  user?: Pick<SessionUser, "id" | "role">,
) {
  const workspace = await getCurrentWorkspace();
  const isAdmin = !user || isWorkspaceAdmin(user.role);
  const [projects, openTicketCounts] = await Promise.all([
    prisma.project.findMany({
      where: {
        workspaceId: workspace.id,
        ...(isAdmin ? {} : { members: { some: { userId: user.id } } }),
      },
      orderBy: [{ status: "asc" }, { name: "asc" }],
      include: {
        _count: {
          select: {
            tickets: true,
            backlogItems: true,
            sprints: true,
            releases: true,
          },
        },
        sprints: {
          where: { state: "ACTIVE" },
          take: 1,
          select: { id: true, name: true },
        },
        ...(user
          ? {
              members: {
                where: { userId: user.id },
                take: 1,
                select: {
                  role: true,
                  customRoleName: true,
                  visibleSections: true,
                  iamRole: { select: { name: true } },
                },
              },
            }
          : {}),
      },
    }),
    prisma.ticket.groupBy({
      by: ["projectId"],
      where: {
        project: { workspaceId: workspace.id },
        status: { notIn: ["SENT_TO_BACKLOG", "CANCELLED"] },
      },
      _count: { _all: true },
    }),
  ]);
  const openTicketsByProject = new Map(
    openTicketCounts.map((row) => [row.projectId, row._count._all]),
  );

  return projects.map(({ _count, sprints, ...project }) => {
    const memberRow =
      "members" in project && Array.isArray(project.members)
        ? (project.members[0] as
            | {
                role: string;
                customRoleName: string;
                visibleSections: string[];
                iamRole?: { name: string } | null;
              }
            | undefined)
        : undefined;
    const { members: _omitMembers, ...rest } = project as typeof project & {
      members?: unknown;
    };
    void _omitMembers;
    return {
      ...rest,
      createdAt: project.createdAt.toISOString(),
      updatedAt: project.updatedAt.toISOString(),
      counts: {
        tickets: _count.tickets,
        openTickets: openTicketsByProject.get(project.id) ?? 0,
        backlogItems: _count.backlogItems,
        sprints: _count.sprints,
        releases: _count.releases,
      },
      activeSprint: sprints[0] ?? null,
      myMembership: memberRow
        ? {
            role: memberRow.role,
            iamRoleName: memberRow.iamRole?.name ?? "",
            customRoleName: memberRow.customRoleName,
            visibleSections: memberRow.visibleSections,
          }
        : null,
    };
  });
}

/** Per-request memoized project lookup so access, summary, and member queries share one fetch. */
export const getProject = cache(async function getProject(id: string) {
  const workspace = await getCurrentWorkspace();
  const project = await prisma.project.findFirst({
    where: { id, workspaceId: workspace.id },
  });
  if (!project) {
    throw new ServiceError("Project not found", 404);
  }
  return project;
});

export async function getProjectSummary(id: string) {
  const workspace = await getCurrentWorkspace();
  const [project, openTickets] = await Promise.all([
    prisma.project.findFirst({
      where: { id, workspaceId: workspace.id },
      include: {
        _count: {
          select: {
            tickets: true,
            backlogItems: true,
            sprints: true,
            releases: true,
          },
        },
        sprints: {
          where: { state: "ACTIVE" },
          take: 1,
          select: { id: true, name: true },
        },
      },
    }),
    prisma.ticket.count({
      where: {
        projectId: id,
        project: { workspaceId: workspace.id },
        status: { notIn: ["SENT_TO_BACKLOG", "CANCELLED"] },
      },
    }),
  ]);
  if (!project) {
    throw new ServiceError("Project not found", 404);
  }

  const { _count, sprints, ...rest } = project;
  return {
    ...rest,
    createdAt: project.createdAt.toISOString(),
    updatedAt: project.updatedAt.toISOString(),
    counts: {
      tickets: _count.tickets,
      openTickets,
      backlogItems: _count.backlogItems,
      sprints: _count.sprints,
      releases: _count.releases,
    },
    activeSprint: sprints[0] ?? null,
  };
}

export async function createProject(
  user: SessionUser,
  input: { name: string; key: string; description?: string },
) {
  requireProjectManager(user);
  const workspace = await getCurrentWorkspace();
  const name = input.name.trim();
  const key = input.key.trim().toUpperCase();
  if (name.length < 1 || name.length > 80) {
    throw new ServiceError("Project name must be 1–80 characters", 400);
  }
  if (!PROJECT_KEY_RE.test(key)) {
    throw new ServiceError(
      "Project key must be 1–10 characters: start with a letter, then letters or digits",
      400,
    );
  }
  const description = (input.description ?? "").trim();

  const existing = await prisma.project.findUnique({
    where: { workspaceId_key: { workspaceId: workspace.id, key } },
  });
  if (existing) {
    throw new ServiceError("Project key already in use", 409);
  }

  const project = await prisma.project.create({
    data: {
      workspaceId: workspace.id,
      key,
      name,
      description,
      status: "ACTIVE",
    },
  });

  await recordActivity({
    actorId: user.id,
    action: "project.create",
    targetType: "project",
    targetId: project.id,
    summary: `Created project ${project.key} “${project.name}”`,
  });
  revalidateIssueCaches();
  revalidateProjectNavCaches();
  revalidatePath(`/projects/${project.id}`);
  return project;
}

export async function updateProject(
  user: SessionUser,
  projectId: string,
  input: { name?: string; description?: string; status?: ProjectStatus },
) {
  requireProjectManager(user);
  const existing = await getProject(projectId);
  const data: {
    name?: string;
    description?: string;
    status?: ProjectStatus;
  } = {};

  if (input.name !== undefined) {
    const name = input.name.trim();
    if (name.length < 1 || name.length > 80) {
      throw new ServiceError("Project name must be 1–80 characters", 400);
    }
    data.name = name;
  }
  if (input.description !== undefined) {
    data.description = input.description.trim();
  }
  if (input.status !== undefined) {
    data.status = input.status;
  }
  if (Object.keys(data).length === 0) {
    throw new ServiceError("Nothing to update", 400);
  }

  const project = await prisma.project.update({
    where: { id: existing.id },
    data,
  });

  await recordActivity({
    actorId: user.id,
    action:
      input.status === "ARCHIVED" && existing.status !== "ARCHIVED"
        ? "project.archive"
        : "project.update",
    targetType: "project",
    targetId: project.id,
    summary:
      input.status === "ARCHIVED" && existing.status !== "ARCHIVED"
        ? `Archived project ${project.key} “${project.name}”`
        : `Updated project ${project.key} “${project.name}”`,
  });
  revalidateIssueCaches();
  revalidateProjectNavCaches();
  revalidatePath(`/projects/${project.id}`);
  return project;
}

export async function archiveProject(user: SessionUser, projectId: string) {
  requireProjectManager(user);
  const project = await getProject(projectId);
  if (project.status === "ARCHIVED") {
    return project;
  }
  const updated = await prisma.project.update({
    where: { id: project.id },
    data: { status: "ARCHIVED" },
  });
  await recordActivity({
    actorId: user.id,
    action: "project.archive",
    targetType: "project",
    targetId: updated.id,
    summary: `Archived project ${updated.key} “${updated.name}”`,
  });
  revalidateIssueCaches();
  revalidateProjectNavCaches();
  revalidatePath(`/projects/${updated.id}`);
  return updated;
}

const getProjectAccessCached = cache(async function getProjectAccessCached(
  userId: string,
  userRole: SessionUser["role"],
  projectId: string,
): Promise<ProjectAccess> {
  const project = await getProject(projectId);
  const [membership, builtInPermsMap] = await Promise.all([
    prisma.projectMember.findUnique({
      where: {
        projectId_userId: {
          projectId: project.id,
          userId,
        },
      },
      select: {
        role: true,
        iamRoleId: true,
        customRoleName: true,
        visibleSections: true,
        permissions: true,
        useCustomPermissions: true,
        iamRole: {
          select: {
            id: true,
            name: true,
            baseRole: true,
            permissions: true,
          },
        },
      },
    }),
    userRole === "ADMIN"
      ? Promise.resolve(new Map<string, IamPermission[]>())
      : getBuiltInRolePermissionsMap(project.workspaceId),
  ]);
  const access = resolveProjectAccessFromMembership({
    userRole,
    projectId: project.id,
    membership,
    builtInRolePermissions: membership
      ? (builtInPermsMap.get(membership.role) ?? null)
      : null,
  });
  if (!access) {
    throw new ServiceError("You are not a member of this project", 403);
  }
  return access;
});

export async function getProjectAccess(
  user: Pick<SessionUser, "id" | "role">,
  projectId: string,
): Promise<ProjectAccess> {
  return getProjectAccessCached(user.id, user.role, projectId);
}

export async function requireProjectPermission(
  user: Pick<SessionUser, "id" | "role">,
  projectId: string,
  permission: IamPermission,
  errorMessage?: string,
): Promise<ProjectAccess> {
  const access = await getProjectAccess(user, projectId);
  if (!hasPermission(access, permission)) {
    throw new ServiceError(
      errorMessage ?? "You do not have permission for this action",
      403,
    );
  }
  return access;
}

export async function requireAnyProjectPermission(
  user: Pick<SessionUser, "id" | "role">,
  projectId: string,
  permissions: readonly IamPermission[],
  errorMessage?: string,
): Promise<ProjectAccess> {
  const access = await getProjectAccess(user, projectId);
  if (!hasAnyPermission(access, permissions)) {
    throw new ServiceError(
      errorMessage ?? "You do not have permission for this action",
      403,
    );
  }
  return access;
}

/**
 * Returns `null` for workspace ADMIN (all projects allowed),
 * or the array of project IDs where `user` holds `permission`.
 */
export async function listProjectIdsWithPermission(
  user: Pick<SessionUser, "id" | "role">,
  permission: IamPermission,
): Promise<string[] | null> {
  if (isWorkspaceAdmin(user.role)) return null;
  const navs = await listUserProjectNavs(user);
  return navs
    .filter((entry) => hasPermission({ isAdmin: false, permissions: entry.permissions }, permission))
    .map((entry) => entry.id);
}

export async function userHasPermissionInAnyProject(
  user: Pick<SessionUser, "id" | "role">,
  permission: IamPermission,
): Promise<boolean> {
  if (isWorkspaceAdmin(user.role)) return true;
  const ids = await listProjectIdsWithPermission(user, permission);
  return ids !== null && ids.length > 0;
}

export async function listProjectUserIdsWithAnyPermission(
  projectId: string,
  permissions: readonly IamPermission[],
  excludeUserId?: string,
): Promise<string[]> {
  const project = await getProject(projectId);
  const [memberships, builtInPermsMap, admins] = await Promise.all([
    prisma.projectMember.findMany({
      where: {
        projectId: project.id,
        user: { active: true },
      },
      select: {
        userId: true,
        role: true,
        iamRoleId: true,
        customRoleName: true,
        visibleSections: true,
        permissions: true,
        useCustomPermissions: true,
        user: { select: { role: true } },
        iamRole: {
          select: {
            id: true,
            name: true,
            baseRole: true,
            permissions: true,
          },
        },
      },
    }),
    getBuiltInRolePermissionsMap(project.workspaceId),
    prisma.user.findMany({
      where: { role: "ADMIN", active: true },
      select: { id: true },
    }),
  ]);

  const userIds = new Set<string>();
  for (const admin of admins) {
    userIds.add(admin.id);
  }
  for (const membership of memberships) {
    const access = resolveProjectAccessFromMembership({
      userRole: membership.user.role,
      projectId: project.id,
      membership,
      builtInRolePermissions: builtInPermsMap.get(membership.role) ?? null,
    });
    if (access && hasAnyPermission(access, permissions)) {
      userIds.add(membership.userId);
    }
  }
  if (excludeUserId) {
    userIds.delete(excludeUserId);
  }
  return [...userIds];
}

export type ProjectMemberView = {
  id: string;
  username: string;
  name: string;
  role: string;
  active: boolean;
  projectRole?: string;
  iamRoleId?: string | null;
  iamRoleName?: string;
  customRoleName?: string;
  useCustomPermissions?: boolean;
  permissions?: IamPermission[];
  visibleSections?: ProjectSection[];
};

export type ProjectMemberAssignmentInput = {
  userId: string;
  role: ProjectRole;
  iamRoleId?: string | null;
  customRoleName?: string;
  useCustomPermissions?: boolean;
  permissions?: IamPermission[];
  visibleSections?: ProjectSection[];
};

export async function listProjectMembers(
  projectId: string,
): Promise<ProjectMemberView[]> {
  const project = await getProject(projectId);
  const [rows, builtInPermsMap] = await Promise.all([
    prisma.projectMember.findMany({
      where: { projectId: project.id },
      include: {
        user: {
          select: { id: true, username: true, name: true, role: true, active: true },
        },
        iamRole: {
          select: { id: true, name: true, baseRole: true, permissions: true },
        },
      },
      orderBy: [{ user: { role: "asc" } }, { user: { name: "asc" } }],
    }),
    getBuiltInRolePermissionsMap(project.workspaceId),
  ]);
  return rows.map((row) => {
    const access = resolveProjectAccessFromMembership({
      userRole: row.user.role,
      projectId: project.id,
      membership: {
        role: row.role,
        customRoleName: row.customRoleName,
        visibleSections: row.visibleSections,
        iamRoleId: row.iamRoleId,
        permissions: row.permissions,
        useCustomPermissions: row.useCustomPermissions,
        iamRole: row.iamRole,
      },
      builtInRolePermissions: builtInPermsMap.get(row.role) ?? null,
    });
    const permissions = access?.permissions ?? [];
    return {
      id: row.user.id,
      username: row.user.username,
      name: row.user.name,
      role: row.user.role,
      active: row.user.active,
      projectRole: row.iamRole?.baseRole ?? row.role,
      iamRoleId: row.iamRoleId,
      iamRoleName: row.iamRole?.name ?? "",
      customRoleName: row.customRoleName,
      useCustomPermissions: row.useCustomPermissions,
      permissions,
      visibleSections: row.useCustomPermissions || row.iamRole
        ? (deriveVisibleSectionsFromPermissions(permissions) as ProjectSection[])
        : normalizeVisibleSections(row.visibleSections, row.role),
    };
  });
}

export async function listWorkspaceUsersForProjects(): Promise<
  ProjectMemberView[]
> {
  return prisma.user.findMany({
    where: { active: true },
    select: { id: true, username: true, name: true, role: true, active: true },
    orderBy: [{ role: "asc" }, { name: "asc" }],
  });
}

export async function setProjectMembers(
  user: SessionUser,
  projectId: string,
  assignments: ProjectMemberAssignmentInput[],
): Promise<ProjectMemberView[]> {
  requireProjectManager(user);
  const project = await getProject(projectId);
  await ensureWorkspaceIamRoles(project.workspaceId);

  const byUserId = new Map<string, ProjectMemberAssignmentInput>();
  for (const row of assignments) {
    byUserId.set(row.userId, row);
  }
  const uniqueIds = [...byUserId.keys()];

  const [foundUsers, workspaceRoles] = await Promise.all([
    uniqueIds.length > 0
      ? prisma.user.findMany({
          where: { id: { in: uniqueIds } },
          select: { id: true },
        })
      : Promise.resolve([]),
    prisma.iamRole.findMany({
      where: { workspaceId: project.workspaceId },
      select: { id: true, builtInKey: true, baseRole: true, permissions: true },
    }),
  ]);
  if (foundUsers.length !== uniqueIds.length) {
    throw new ServiceError("One or more selected users were not found", 400);
  }
  const roleById = new Map(workspaceRoles.map((r) => [r.id, r]));
  const builtInRoleByKey = new Map(
    workspaceRoles
      .filter((r) => r.builtInKey != null)
      .map((r) => [r.builtInKey as string, r]),
  );

  await prisma.$transaction(async (tx) => {
    await tx.projectMember.deleteMany({
      where: {
        projectId: project.id,
        ...(uniqueIds.length > 0 ? { userId: { notIn: uniqueIds } } : {}),
      },
    });
    await Promise.all(
      [...byUserId.values()].map((item) => {
        const customRoleName = (item.customRoleName ?? "").trim().slice(0, 40);
        const resolvedIamRole = item.iamRoleId
          ? roleById.get(item.iamRoleId)
          : builtInRoleByKey.get(item.role);
        if (item.iamRoleId && !resolvedIamRole) {
          throw new ServiceError("Selected IAM role was not found", 400);
        }
        const useCustomPermissions = Boolean(item.useCustomPermissions);
        const permissions = useCustomPermissions
          ? normalizeIamPermissions(item.permissions ?? [])
          : [];
        const effectivePermissions = useCustomPermissions
          ? permissions
          : normalizeIamPermissions(resolvedIamRole?.permissions ?? []);
        const visibleSections =
          useCustomPermissions || resolvedIamRole
            ? (deriveVisibleSectionsFromPermissions(
                effectivePermissions,
              ) as ProjectSection[])
            : normalizeVisibleSections(item.visibleSections, item.role);
        const baseRole = (resolvedIamRole?.baseRole ?? item.role) as ProjectRole;

        return tx.projectMember.upsert({
          where: {
            projectId_userId: {
              projectId: project.id,
              userId: item.userId,
            },
          },
          create: {
            projectId: project.id,
            userId: item.userId,
            role: baseRole,
            iamRoleId: resolvedIamRole?.id ?? null,
            customRoleName,
            visibleSections,
            permissions,
            useCustomPermissions,
          },
          update: {
            role: baseRole,
            iamRoleId: resolvedIamRole?.id ?? null,
            customRoleName,
            visibleSections,
            permissions,
            useCustomPermissions,
          },
        });
      }),
    );
  });

  await recordActivity({
    actorId: user.id,
    action: "project.update",
    targetType: "project",
    targetId: project.id,
    summary: `Updated team members for ${project.key} (${uniqueIds.length} member(s))`,
  });
  revalidateProjectNavCaches();
  revalidateUserCaches();
  revalidatePath(`/projects/${project.id}`);
  return listProjectMembers(project.id);
}

export type UserProjectAccessEntry = {
  projectId: string;
  key: string;
  name: string;
  status: ProjectStatus;
  isMember: boolean;
  role: ProjectRole;
  iamRoleId: string | null;
  iamRoleName: string;
  customRoleName: string;
  useCustomPermissions: boolean;
  permissions: IamPermission[];
};

export async function getUserProjectAccessForAdmin(
  admin: SessionUser,
  targetUserId: string,
): Promise<{
  user: {
    id: string;
    name: string;
    username: string;
    role: string;
    active: boolean;
  };
  iamRoles: IamRoleView[];
  projects: UserProjectAccessEntry[];
}> {
  requireProjectManager(admin);
  const workspace = await getCurrentWorkspace();
  const [targetUser, iamRoles, projects, memberships, builtInPermsMap] =
    await Promise.all([
      prisma.user.findUnique({
        where: { id: targetUserId },
        select: {
          id: true,
          name: true,
          username: true,
          role: true,
          active: true,
        },
      }),
      listWorkspaceIamRolesFresh(workspace.id),
      prisma.project.findMany({
        where: { workspaceId: workspace.id },
        orderBy: [{ status: "asc" }, { name: "asc" }],
        select: { id: true, key: true, name: true, status: true },
      }),
      prisma.projectMember.findMany({
        where: {
          userId: targetUserId,
          project: { workspaceId: workspace.id },
        },
        select: {
          projectId: true,
          role: true,
          iamRoleId: true,
          customRoleName: true,
          visibleSections: true,
          permissions: true,
          useCustomPermissions: true,
          iamRole: {
            select: { id: true, name: true, baseRole: true, permissions: true },
          },
        },
      }),
      getBuiltInRolePermissionsMap(workspace.id),
    ]);

  if (!targetUser) {
    throw new ServiceError("User not found", 404);
  }

  const membershipByProject = new Map(
    memberships.map((m) => [m.projectId, m]),
  );
  const defaultRole =
    iamRoles.find((r) => r.builtInKey === "DEVELOPER") ?? iamRoles[0] ?? null;

  return {
    user: targetUser,
    iamRoles,
    projects: projects.map((project) => {
      const membership = membershipByProject.get(project.id) ?? null;
      if (!membership) {
        return {
          projectId: project.id,
          key: project.key,
          name: project.name,
          status: project.status as ProjectStatus,
          isMember: false,
          role: defaultRole?.baseRole ?? "DEVELOPER",
          iamRoleId: defaultRole?.id ?? null,
          iamRoleName: defaultRole?.name ?? "",
          customRoleName: "",
          useCustomPermissions: false,
          permissions: defaultRole?.permissions ?? [],
        };
      }
      const access = resolveProjectAccessFromMembership({
        userRole: "MEMBER",
        projectId: project.id,
        membership,
        builtInRolePermissions: builtInPermsMap.get(membership.role) ?? null,
      });
      return {
        projectId: project.id,
        key: project.key,
        name: project.name,
        status: project.status as ProjectStatus,
        isMember: true,
        role: (access?.effectiveRole ?? "DEVELOPER") as ProjectRole,
        iamRoleId:
          membership.iamRoleId ??
          iamRoles.find((r) => r.builtInKey === membership.role)?.id ??
          null,
        iamRoleName: membership.iamRole?.name ?? "",
        customRoleName: membership.customRoleName,
        useCustomPermissions: membership.useCustomPermissions,
        permissions: access?.permissions ?? [],
      };
    }),
  };
}

export type UserProjectMembershipInput = {
  projectId: string;
  iamRoleId: string;
  customRoleName?: string;
  useCustomPermissions: boolean;
  permissions: IamPermission[];
};

export async function setUserProjectAccess(
  admin: SessionUser,
  targetUserId: string,
  memberships: UserProjectMembershipInput[],
) {
  requireProjectManager(admin);
  const workspace = await getCurrentWorkspace();
  await ensureWorkspaceIamRoles(workspace.id);

  const [targetUser, workspaceProjects, workspaceRoles] = await Promise.all([
    prisma.user.findUnique({
      where: { id: targetUserId },
      select: { id: true, name: true, username: true },
    }),
    prisma.project.findMany({
      where: { workspaceId: workspace.id },
      select: { id: true },
    }),
    prisma.iamRole.findMany({
      where: { workspaceId: workspace.id },
      select: { id: true, baseRole: true, permissions: true },
    }),
  ]);
  if (!targetUser) {
    throw new ServiceError("User not found", 404);
  }

  const validProjectIds = new Set(workspaceProjects.map((p) => p.id));
  const roleById = new Map(workspaceRoles.map((r) => [r.id, r]));

  const byProjectId = new Map<string, UserProjectMembershipInput>();
  for (const item of memberships) {
    if (!validProjectIds.has(item.projectId)) {
      throw new ServiceError("One or more projects were not found", 400);
    }
    if (!roleById.has(item.iamRoleId)) {
      throw new ServiceError("One or more selected IAM roles were not found", 400);
    }
    byProjectId.set(item.projectId, item);
  }

  const keepProjectIds = [...byProjectId.keys()];

  await prisma.$transaction(async (tx) => {
    await tx.projectMember.deleteMany({
      where: {
        userId: targetUserId,
        project: { workspaceId: workspace.id },
        ...(keepProjectIds.length > 0
          ? { projectId: { notIn: keepProjectIds } }
          : {}),
      },
    });
    await Promise.all(
      [...byProjectId.values()].map((item) => {
        const iamRole = roleById.get(item.iamRoleId)!;
        const customRoleName = (item.customRoleName ?? "").trim().slice(0, 40);
        const useCustomPermissions = Boolean(item.useCustomPermissions);
        const storedPerms = useCustomPermissions
          ? normalizeIamPermissions(item.permissions)
          : [];
        const effectivePerms = useCustomPermissions
          ? storedPerms
          : normalizeIamPermissions(iamRole.permissions);
        const visibleSections = deriveVisibleSectionsFromPermissions(
          effectivePerms,
        ) as ProjectSection[];

        return tx.projectMember.upsert({
          where: {
            projectId_userId: {
              projectId: item.projectId,
              userId: targetUserId,
            },
          },
          create: {
            projectId: item.projectId,
            userId: targetUserId,
            role: iamRole.baseRole as ProjectRole,
            iamRoleId: iamRole.id,
            customRoleName,
            visibleSections,
            permissions: storedPerms,
            useCustomPermissions,
          },
          update: {
            role: iamRole.baseRole as ProjectRole,
            iamRoleId: iamRole.id,
            customRoleName,
            visibleSections,
            permissions: storedPerms,
            useCustomPermissions,
          },
        });
      }),
    );
  });

  await recordActivity({
    actorId: admin.id,
    action: "user.access_update",
    targetType: "user",
    targetId: targetUserId,
    summary: `Updated project IAM permissions for ${targetUser.name} (@${targetUser.username}) across ${keepProjectIds.length} project(s)`,
  });

  revalidateProjectNavCaches();
  revalidateUserCaches();
  for (const projectId of keepProjectIds) {
    revalidatePath(`/projects/${projectId}`);
  }
  return getUserProjectAccessForAdmin(admin, targetUserId);
}
