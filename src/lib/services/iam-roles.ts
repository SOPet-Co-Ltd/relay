import { unstable_cache } from "next/cache";
import { recordActivity } from "@/lib/activity-log";
import { prisma } from "@/lib/db";
import {
  BUILT_IN_ROLE_DEFAULTS,
  normalizeIamPermissions,
  resolveEffectivePermissions,
  type BuiltInProjectRole,
  type IamPermission,
} from "@/lib/iam";
import { isWorkspaceAdmin, type SessionUser } from "@/lib/permissions";
import {
  defaultVisibleSectionsForRole,
  PROJECT_ROLE_VALUES,
  type ProjectRole,
} from "@/lib/project-access";
import { revalidateIamRoleCaches } from "@/lib/revalidate-issues";
import { ServiceError } from "@/lib/services/errors";
import { fetchCurrentWorkspace, getCurrentWorkspace } from "@/lib/workspace";

export type IamRoleView = {
  id: string;
  workspaceId: string;
  slug: string;
  name: string;
  description: string;
  builtInKey: BuiltInProjectRole | null;
  baseRole: ProjectRole;
  permissions: IamPermission[];
  memberCount: number;
  createdAt: string;
  updatedAt: string;
};

function requireAdmin(user: SessionUser) {
  if (!isWorkspaceAdmin(user.role)) {
    throw new ServiceError("Only admin can manage IAM roles", 403);
  }
}

function slugifyRoleName(name: string): string {
  const base = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return base || "custom-role";
}

function serializeRole(row: {
  id: string;
  workspaceId: string;
  slug: string;
  name: string;
  description: string;
  builtInKey: string | null;
  baseRole: string;
  permissions: string[];
  createdAt: Date;
  updatedAt: Date;
  _count?: { memberships: number };
}): IamRoleView {
  const builtInKey =
    row.builtInKey &&
    (PROJECT_ROLE_VALUES as readonly string[]).includes(row.builtInKey)
      ? (row.builtInKey as BuiltInProjectRole)
      : null;
  const baseRole = (PROJECT_ROLE_VALUES as readonly string[]).includes(
    row.baseRole,
  )
    ? (row.baseRole as ProjectRole)
    : "DEVELOPER";
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    slug: row.slug,
    name: row.name,
    description: row.description,
    builtInKey,
    baseRole,
    permissions: normalizeIamPermissions(row.permissions),
    memberCount: row._count?.memberships ?? 0,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * Ensure the 4 editable built-in preset roles exist for a workspace.
 * Uses `skipDuplicates: true` so existing customizations are never overwritten.
 */
export async function ensureWorkspaceIamRoles(
  workspaceId: string,
): Promise<void> {
  const existing = await prisma.iamRole.findMany({
    where: {
      workspaceId,
      builtInKey: { in: [...PROJECT_ROLE_VALUES] },
    },
    select: { builtInKey: true },
  });
  const present = new Set(existing.map((r) => r.builtInKey).filter(Boolean));
  const missing = PROJECT_ROLE_VALUES.filter((key) => !present.has(key));
  if (missing.length > 0) {
    await prisma.iamRole.createMany({
      data: missing.map((key) => {
        const def = BUILT_IN_ROLE_DEFAULTS[key];
        return {
          workspaceId,
          slug: def.slug,
          name: def.name,
          description: def.description,
          builtInKey: key,
          baseRole: def.baseRole,
          permissions: [...def.permissions],
        };
      }),
      skipDuplicates: true,
    });
  }

  // Backfill any legacy ProjectMember rows whose iamRoleId is still null.
  const unlinkedMembers = await prisma.projectMember.findMany({
    where: {
      project: { workspaceId },
      iamRoleId: null,
    },
    select: {
      id: true,
      role: true,
      visibleSections: true,
      useCustomPermissions: true,
      permissions: true,
    },
  });
  if (unlinkedMembers.length === 0) return;

  const builtInRoles = await prisma.iamRole.findMany({
    where: {
      workspaceId,
      builtInKey: { in: [...PROJECT_ROLE_VALUES] },
    },
    select: { id: true, builtInKey: true, permissions: true },
  });
  const builtInByKey = new Map(
    builtInRoles
      .filter((r) => r.builtInKey != null)
      .map((r) => [r.builtInKey as string, r]),
  );

  for (const member of unlinkedMembers) {
    const targetRole =
      builtInByKey.get(member.role) ?? builtInByKey.get("DEVELOPER");
    if (!targetRole) continue;
    if (member.useCustomPermissions) {
      await prisma.projectMember.update({
        where: { id: member.id },
        data: { iamRoleId: targetRole.id },
      });
      continue;
    }
    const defaultLegacySections = defaultVisibleSectionsForRole(
      member.role,
    ).filter((s) => s !== "planning");
    const visibleSet = new Set(member.visibleSections);
    const hasHiddenDefault = defaultLegacySections.some(
      (s) => !visibleSet.has(s),
    );
    if (!hasHiddenDefault) {
      await prisma.projectMember.update({
        where: { id: member.id },
        data: {
          iamRoleId: targetRole.id,
          useCustomPermissions: false,
        },
      });
    } else {
      const narrowedPerms = resolveEffectivePermissions({
        userRole: "MEMBER",
        membership: {
          role: member.role,
          visibleSections: member.visibleSections,
          useCustomPermissions: false,
          iamRole: null,
        },
        builtInRolePermissions: targetRole.permissions,
      });
      await prisma.projectMember.update({
        where: { id: member.id },
        data: {
          iamRoleId: targetRole.id,
          useCustomPermissions: true,
          permissions: narrowedPerms,
        },
      });
    }
  }
}

const BUILT_IN_SORT_ORDER: Record<string, number> = {
  QA: 0,
  DEVELOPER: 1,
  PM: 2,
  MANAGEMENT: 3,
};

function sortRoles<T extends { builtInKey: string | null; name: string }>(
  roles: T[],
): T[] {
  return [...roles].sort((a, b) => {
    const aBuilt = a.builtInKey ? (BUILT_IN_SORT_ORDER[a.builtInKey] ?? 9) : 99;
    const bBuilt = b.builtInKey ? (BUILT_IN_SORT_ORDER[b.builtInKey] ?? 9) : 99;
    if (aBuilt !== bBuilt) return aBuilt - bBuilt;
    return a.name.localeCompare(b.name);
  });
}

export async function getBuiltInRolePermissionsMap(
  workspaceId: string,
): Promise<Map<string, IamPermission[]>> {
  await ensureWorkspaceIamRoles(workspaceId);
  const rows = await prisma.iamRole.findMany({
    where: {
      workspaceId,
      builtInKey: { in: [...PROJECT_ROLE_VALUES] },
    },
    select: { builtInKey: true, permissions: true },
  });
  const map = new Map<string, IamPermission[]>();
  for (const row of rows) {
    if (row.builtInKey) {
      map.set(row.builtInKey, normalizeIamPermissions(row.permissions));
    }
  }
  return map;
}

const fetchWorkspaceIamRolesCached = unstable_cache(
  async () => {
    const workspace = await fetchCurrentWorkspace();
    await ensureWorkspaceIamRoles(workspace.id);
    const rows = await prisma.iamRole.findMany({
      where: { workspaceId: workspace.id },
      include: { _count: { select: { memberships: true } } },
    });
    return sortRoles(rows.map(serializeRole));
  },
  ["workspace-iam-roles"],
  { revalidate: 60, tags: ["iam-roles", "projects"] },
);

export async function listWorkspaceIamRoles(): Promise<IamRoleView[]> {
  return fetchWorkspaceIamRolesCached();
}

export async function listWorkspaceIamRolesFresh(
  workspaceId?: string,
): Promise<IamRoleView[]> {
  const wsId = workspaceId ?? (await getCurrentWorkspace()).id;
  await ensureWorkspaceIamRoles(wsId);
  const rows = await prisma.iamRole.findMany({
    where: { workspaceId: wsId },
    include: { _count: { select: { memberships: true } } },
  });
  return sortRoles(rows.map(serializeRole));
}

async function allocateUniqueSlug(
  workspaceId: string,
  name: string,
): Promise<string> {
  const base = slugifyRoleName(name);
  const existing = await prisma.iamRole.findMany({
    where: { workspaceId, slug: { startsWith: base } },
    select: { slug: true },
  });
  const taken = new Set(existing.map((r) => r.slug));
  if (!taken.has(base)) return base;
  for (let i = 2; i < 1000; i += 1) {
    const candidate = `${base}-${i}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `${base}-${Date.now()}`;
}

export async function createIamRole(
  user: SessionUser,
  input: {
    name: string;
    description?: string;
    baseRole: ProjectRole;
    permissions: string[];
  },
): Promise<IamRoleView> {
  requireAdmin(user);
  const workspace = await getCurrentWorkspace();
  await ensureWorkspaceIamRoles(workspace.id);

  const name = input.name.trim();
  if (name.length < 2 || name.length > 60) {
    throw new ServiceError("Role name must be 2–60 characters", 400);
  }
  const description = (input.description ?? "").trim().slice(0, 240);
  const permissions = normalizeIamPermissions(input.permissions);
  const slug = await allocateUniqueSlug(workspace.id, name);

  const created = await prisma.iamRole.create({
    data: {
      workspaceId: workspace.id,
      slug,
      name,
      description,
      builtInKey: null,
      baseRole: input.baseRole,
      permissions,
    },
    include: { _count: { select: { memberships: true } } },
  });

  await recordActivity({
    actorId: user.id,
    action: "iam_role.create",
    targetType: "iam_role",
    targetId: created.id,
    summary: `Created IAM role “${created.name}” (${permissions.length} permissions)`,
  });

  revalidateIamRoleCaches();
  return serializeRole(created);
}

export async function updateIamRole(
  user: SessionUser,
  roleId: string,
  input: {
    name?: string;
    description?: string;
    baseRole?: ProjectRole;
    permissions?: string[];
  },
): Promise<IamRoleView> {
  requireAdmin(user);
  const workspace = await getCurrentWorkspace();
  const existing = await prisma.iamRole.findFirst({
    where: { id: roleId, workspaceId: workspace.id },
  });
  if (!existing) {
    throw new ServiceError("Role not found", 404);
  }

  const data: {
    name?: string;
    description?: string;
    baseRole?: ProjectRole;
    permissions?: IamPermission[];
  } = {};

  if (input.name !== undefined) {
    const name = input.name.trim();
    if (name.length < 2 || name.length > 60) {
      throw new ServiceError("Role name must be 2–60 characters", 400);
    }
    data.name = name;
  }
  if (input.description !== undefined) {
    data.description = input.description.trim().slice(0, 240);
  }
  if (input.baseRole !== undefined && !existing.builtInKey) {
    data.baseRole = input.baseRole;
  }
  if (input.permissions !== undefined) {
    data.permissions = normalizeIamPermissions(input.permissions);
  }

  if (Object.keys(data).length === 0) {
    throw new ServiceError("Nothing to update", 400);
  }

  const updated = await prisma.$transaction(async (tx) => {
    const row = await tx.iamRole.update({
      where: { id: existing.id },
      data,
      include: { _count: { select: { memberships: true } } },
    });
    if (data.baseRole && data.baseRole !== existing.baseRole) {
      await tx.projectMember.updateMany({
        where: { iamRoleId: existing.id },
        data: { role: data.baseRole },
      });
    }
    return row;
  });

  await recordActivity({
    actorId: user.id,
    action: "iam_role.update",
    targetType: "iam_role",
    targetId: updated.id,
    summary: `Updated IAM role “${updated.name}” (${updated.permissions.length} permissions)`,
  });

  revalidateIamRoleCaches();
  return serializeRole(updated);
}

export async function resetBuiltInIamRole(
  user: SessionUser,
  roleId: string,
): Promise<IamRoleView> {
  requireAdmin(user);
  const workspace = await getCurrentWorkspace();
  const existing = await prisma.iamRole.findFirst({
    where: { id: roleId, workspaceId: workspace.id },
  });
  if (!existing) {
    throw new ServiceError("Role not found", 404);
  }
  if (!existing.builtInKey) {
    throw new ServiceError("Only built-in preset roles can be reset", 400);
  }
  const key = existing.builtInKey as BuiltInProjectRole;
  const defaults = BUILT_IN_ROLE_DEFAULTS[key];
  if (!defaults) {
    throw new ServiceError("No factory defaults found for this role", 400);
  }

  const updated = await prisma.iamRole.update({
    where: { id: existing.id },
    data: {
      name: defaults.name,
      description: defaults.description,
      baseRole: defaults.baseRole,
      permissions: [...defaults.permissions],
    },
    include: { _count: { select: { memberships: true } } },
  });

  await recordActivity({
    actorId: user.id,
    action: "iam_role.reset",
    targetType: "iam_role",
    targetId: updated.id,
    summary: `Reset preset role “${updated.name}” to factory defaults`,
  });

  revalidateIamRoleCaches();
  return serializeRole(updated);
}

export async function deleteIamRole(
  user: SessionUser,
  roleId: string,
): Promise<{ deleted: true; id: string; migratedMembers: number }> {
  requireAdmin(user);
  const workspace = await getCurrentWorkspace();
  const existing = await prisma.iamRole.findFirst({
    where: { id: roleId, workspaceId: workspace.id },
  });
  if (!existing) {
    throw new ServiceError("Role not found", 404);
  }
  if (existing.builtInKey) {
    throw new ServiceError("Built-in preset roles cannot be deleted", 400);
  }

  const snapshotPerms = normalizeIamPermissions(existing.permissions);

  const migratedMembers = await prisma.$transaction(async (tx) => {
    // Snapshot permissions onto inheriting members so they don't lose access.
    const inheriting = await tx.projectMember.updateMany({
      where: { iamRoleId: existing.id, useCustomPermissions: false },
      data: {
        iamRoleId: null,
        useCustomPermissions: true,
        permissions: snapshotPerms,
        role: existing.baseRole,
      },
    });
    // Also detach any custom-override members pointing at this role.
    await tx.projectMember.updateMany({
      where: { iamRoleId: existing.id },
      data: { iamRoleId: null },
    });
    await tx.iamRole.delete({ where: { id: existing.id } });
    return inheriting.count;
  });

  await recordActivity({
    actorId: user.id,
    action: "iam_role.delete",
    targetType: "iam_role",
    targetId: existing.id,
    summary: `Deleted custom IAM role “${existing.name}” (${migratedMembers} member(s) kept permissions as custom override)`,
  });

  revalidateIamRoleCaches();
  return { deleted: true, id: existing.id, migratedMembers };
}
