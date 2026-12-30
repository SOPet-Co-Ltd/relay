import {
  defaultPermissionsForRole,
  deriveVisibleSectionsFromPermissions,
  hasPermission,
  IAM_PERMISSIONS,
  resolveEffectivePermissions,
  SECTION_VIEW_PERMISSION,
  type IamPermission,
} from "@/lib/iam";
import type { AppRole } from "@/lib/types";

export const PROJECT_SECTIONS = [
  "tickets",
  "backlog",
  "planning",
  "sprints",
  "board",
  "releases",
  "test_cases",
  "progress",
] as const;

export type ProjectSection = (typeof PROJECT_SECTIONS)[number];

export const PROJECT_ROLE_VALUES = [
  "QA",
  "DEVELOPER",
  "PM",
  "MANAGEMENT",
] as const satisfies readonly AppRole[];

export type ProjectRole = (typeof PROJECT_ROLE_VALUES)[number];

export function isProjectSection(value: string): value is ProjectSection {
  return (PROJECT_SECTIONS as readonly string[]).includes(value);
}

export function isProjectRole(value: string): value is ProjectRole {
  return (PROJECT_ROLE_VALUES as readonly string[]).includes(value);
}

export function defaultVisibleSectionsForRole(
  role: AppRole,
): ProjectSection[] {
  return deriveVisibleSectionsFromPermissions(
    defaultPermissionsForRole(role),
  ) as ProjectSection[];
}

export function normalizeVisibleSections(
  sections: readonly string[] | null | undefined,
  fallbackRole: AppRole,
): ProjectSection[] {
  if (!sections) return defaultVisibleSectionsForRole(fallbackRole);
  const valid = [...new Set(sections.filter(isProjectSection))];
  return valid;
}

export type ProjectAccess = {
  projectId: string;
  isAdmin: boolean;
  effectiveRole: AppRole;
  iamRoleId: string | null;
  iamRoleName: string;
  customRoleName: string;
  useCustomPermissions: boolean;
  permissions: IamPermission[];
  visibleSections: ProjectSection[];
};

export function resolveProjectAccessFromMembership(input: {
  userRole: AppRole;
  projectId: string;
  membership: {
    role: string;
    customRoleName: string;
    visibleSections: string[];
    iamRoleId?: string | null;
    permissions?: string[];
    useCustomPermissions?: boolean;
    iamRole?: {
      id: string;
      name: string;
      baseRole: string;
      permissions: string[];
    } | null;
  } | null;
  builtInRolePermissions?: readonly string[] | null;
}): ProjectAccess | null {
  if (input.userRole === "ADMIN") {
    return {
      projectId: input.projectId,
      isAdmin: true,
      effectiveRole: "ADMIN",
      iamRoleId: input.membership?.iamRole?.id ?? input.membership?.iamRoleId ?? null,
      iamRoleName: input.membership?.iamRole?.name ?? "Admin",
      customRoleName: input.membership?.customRoleName?.trim() ?? "",
      useCustomPermissions: false,
      permissions: [...IAM_PERMISSIONS],
      visibleSections: [...PROJECT_SECTIONS],
    };
  }
  if (!input.membership) {
    return null;
  }
  const rawRole = input.membership.iamRole?.baseRole ?? input.membership.role;
  const effectiveRole: AppRole = isProjectRole(rawRole) ? rawRole : "DEVELOPER";
  const permissions = resolveEffectivePermissions({
    userRole: input.userRole,
    membership: input.membership,
    builtInRolePermissions: input.builtInRolePermissions,
  });
  const visibleSections = deriveVisibleSectionsFromPermissions(
    permissions,
  ) as ProjectSection[];
  return {
    projectId: input.projectId,
    isAdmin: false,
    effectiveRole,
    iamRoleId: input.membership.iamRole?.id ?? input.membership.iamRoleId ?? null,
    iamRoleName: input.membership.iamRole?.name ?? "",
    customRoleName: input.membership.customRoleName.trim(),
    useCustomPermissions: Boolean(input.membership.useCustomPermissions),
    permissions,
    visibleSections,
  };
}

export function canViewProjectSection(
  access: Pick<ProjectAccess, "isAdmin" | "visibleSections"> & {
    permissions?: readonly string[];
  },
  section: ProjectSection,
): boolean {
  if (access.isAdmin) return true;
  if (access.permissions) {
    return hasPermission(
      { isAdmin: access.isAdmin, permissions: access.permissions },
      SECTION_VIEW_PERMISSION[section],
    );
  }
  return access.visibleSections.includes(section);
}
