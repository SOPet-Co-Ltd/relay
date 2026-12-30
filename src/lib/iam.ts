import type { AppRole } from "@/lib/types";

export const IAM_PERMISSIONS = [
  // Tickets (7)
  "tickets.view",
  "tickets.create",
  "tickets.acknowledge",
  "tickets.request_info",
  "tickets.triage",
  "tickets.cancel_any",
  "tickets.release_any_claim",
  // Backlog (10)
  "backlog.view",
  "backlog.create_pbi",
  "backlog.create_bug",
  "backlog.edit_pbi",
  "backlog.edit_bug",
  "backlog.change_status",
  "backlog.reorder",
  "backlog.manage_epics",
  "backlog.copy_agent_prompt",
  "backlog.comment",
  // Planning: Phases & FR (3)
  "planning.view",
  "planning.manage_phases",
  "planning.manage_requirements",
  // Sprints (3)
  "sprints.view",
  "sprints.manage",
  "sprints.assign_items",
  // Tasks & Board (11)
  "tasks.view",
  "tasks.create",
  "tasks.claim",
  "tasks.edit_own",
  "tasks.edit_any",
  "tasks.edit_own_effort",
  "tasks.assign_any",
  "tasks.delete_own",
  "tasks.delete_any",
  "tasks.handoff_qa",
  "tasks.qa_review",
  "tasks.comment",
  // Git & Repos (3)
  "git.manage_repos",
  "git.manage_task",
  "git.sync_task",
  // Releases (3)
  "releases.view",
  "releases.plan",
  "releases.manage",
  // Test Cases (4)
  "test_cases.view",
  "test_cases.create",
  "test_cases.edit",
  "test_cases.delete",
  // Reports (4)
  "progress.view",
  "work_log.view",
  "reports.dashboard_view",
  "reports.qa_view",
] as const;

export type IamPermission = (typeof IAM_PERMISSIONS)[number];

export const IAM_PERMISSION_SET: ReadonlySet<string> = new Set(IAM_PERMISSIONS);

export type IamModuleId =
  | "tickets"
  | "backlog"
  | "planning"
  | "sprints"
  | "tasks"
  | "git"
  | "releases"
  | "test_cases"
  | "reports";

export type IamPermissionDef = {
  key: IamPermission;
  labelKey: string;
  descriptionKey: string;
  kind: "view" | "action";
  requiresView?: IamPermission;
};

export type IamModuleDef = {
  id: IamModuleId;
  labelKey: string;
  descriptionKey: string;
  viewPermission?: IamPermission;
  permissions: readonly IamPermissionDef[];
};

export const IAM_MODULES: readonly IamModuleDef[] = [
  {
    id: "tickets",
    labelKey: "iam.modules.tickets.label",
    descriptionKey: "iam.modules.tickets.description",
    viewPermission: "tickets.view",
    permissions: [
      {
        key: "tickets.view",
        labelKey: "iam.perms.tickets.view.label",
        descriptionKey: "iam.perms.tickets.view.description",
        kind: "view",
      },
      {
        key: "tickets.create",
        labelKey: "iam.perms.tickets.create.label",
        descriptionKey: "iam.perms.tickets.create.description",
        kind: "action",
        requiresView: "tickets.view",
      },
      {
        key: "tickets.acknowledge",
        labelKey: "iam.perms.tickets.acknowledge.label",
        descriptionKey: "iam.perms.tickets.acknowledge.description",
        kind: "action",
        requiresView: "tickets.view",
      },
      {
        key: "tickets.request_info",
        labelKey: "iam.perms.tickets.request_info.label",
        descriptionKey: "iam.perms.tickets.request_info.description",
        kind: "action",
        requiresView: "tickets.view",
      },
      {
        key: "tickets.triage",
        labelKey: "iam.perms.tickets.triage.label",
        descriptionKey: "iam.perms.tickets.triage.description",
        kind: "action",
        requiresView: "tickets.view",
      },
      {
        key: "tickets.cancel_any",
        labelKey: "iam.perms.tickets.cancel_any.label",
        descriptionKey: "iam.perms.tickets.cancel_any.description",
        kind: "action",
        requiresView: "tickets.view",
      },
      {
        key: "tickets.release_any_claim",
        labelKey: "iam.perms.tickets.release_any_claim.label",
        descriptionKey: "iam.perms.tickets.release_any_claim.description",
        kind: "action",
        requiresView: "tickets.view",
      },
    ],
  },
  {
    id: "backlog",
    labelKey: "iam.modules.backlog.label",
    descriptionKey: "iam.modules.backlog.description",
    viewPermission: "backlog.view",
    permissions: [
      {
        key: "backlog.view",
        labelKey: "iam.perms.backlog.view.label",
        descriptionKey: "iam.perms.backlog.view.description",
        kind: "view",
      },
      {
        key: "backlog.create_pbi",
        labelKey: "iam.perms.backlog.create_pbi.label",
        descriptionKey: "iam.perms.backlog.create_pbi.description",
        kind: "action",
        requiresView: "backlog.view",
      },
      {
        key: "backlog.create_bug",
        labelKey: "iam.perms.backlog.create_bug.label",
        descriptionKey: "iam.perms.backlog.create_bug.description",
        kind: "action",
        requiresView: "backlog.view",
      },
      {
        key: "backlog.edit_pbi",
        labelKey: "iam.perms.backlog.edit_pbi.label",
        descriptionKey: "iam.perms.backlog.edit_pbi.description",
        kind: "action",
        requiresView: "backlog.view",
      },
      {
        key: "backlog.edit_bug",
        labelKey: "iam.perms.backlog.edit_bug.label",
        descriptionKey: "iam.perms.backlog.edit_bug.description",
        kind: "action",
        requiresView: "backlog.view",
      },
      {
        key: "backlog.change_status",
        labelKey: "iam.perms.backlog.change_status.label",
        descriptionKey: "iam.perms.backlog.change_status.description",
        kind: "action",
        requiresView: "backlog.view",
      },
      {
        key: "backlog.reorder",
        labelKey: "iam.perms.backlog.reorder.label",
        descriptionKey: "iam.perms.backlog.reorder.description",
        kind: "action",
        requiresView: "backlog.view",
      },
      {
        key: "backlog.manage_epics",
        labelKey: "iam.perms.backlog.manage_epics.label",
        descriptionKey: "iam.perms.backlog.manage_epics.description",
        kind: "action",
        requiresView: "backlog.view",
      },
      {
        key: "backlog.copy_agent_prompt",
        labelKey: "iam.perms.backlog.copy_agent_prompt.label",
        descriptionKey: "iam.perms.backlog.copy_agent_prompt.description",
        kind: "action",
        requiresView: "backlog.view",
      },
      {
        key: "backlog.comment",
        labelKey: "iam.perms.backlog.comment.label",
        descriptionKey: "iam.perms.backlog.comment.description",
        kind: "action",
        requiresView: "backlog.view",
      },
    ],
  },
  {
    id: "planning",
    labelKey: "iam.modules.planning.label",
    descriptionKey: "iam.modules.planning.description",
    viewPermission: "planning.view",
    permissions: [
      {
        key: "planning.view",
        labelKey: "iam.perms.planning.view.label",
        descriptionKey: "iam.perms.planning.view.description",
        kind: "view",
      },
      {
        key: "planning.manage_phases",
        labelKey: "iam.perms.planning.manage_phases.label",
        descriptionKey: "iam.perms.planning.manage_phases.description",
        kind: "action",
        requiresView: "planning.view",
      },
      {
        key: "planning.manage_requirements",
        labelKey: "iam.perms.planning.manage_requirements.label",
        descriptionKey: "iam.perms.planning.manage_requirements.description",
        kind: "action",
        requiresView: "planning.view",
      },
    ],
  },
  {
    id: "sprints",
    labelKey: "iam.modules.sprints.label",
    descriptionKey: "iam.modules.sprints.description",
    viewPermission: "sprints.view",
    permissions: [
      {
        key: "sprints.view",
        labelKey: "iam.perms.sprints.view.label",
        descriptionKey: "iam.perms.sprints.view.description",
        kind: "view",
      },
      {
        key: "sprints.manage",
        labelKey: "iam.perms.sprints.manage.label",
        descriptionKey: "iam.perms.sprints.manage.description",
        kind: "action",
        requiresView: "sprints.view",
      },
      {
        key: "sprints.assign_items",
        labelKey: "iam.perms.sprints.assign_items.label",
        descriptionKey: "iam.perms.sprints.assign_items.description",
        kind: "action",
        requiresView: "sprints.view",
      },
    ],
  },
  {
    id: "tasks",
    labelKey: "iam.modules.tasks.label",
    descriptionKey: "iam.modules.tasks.description",
    viewPermission: "tasks.view",
    permissions: [
      {
        key: "tasks.view",
        labelKey: "iam.perms.tasks.view.label",
        descriptionKey: "iam.perms.tasks.view.description",
        kind: "view",
      },
      {
        key: "tasks.create",
        labelKey: "iam.perms.tasks.create.label",
        descriptionKey: "iam.perms.tasks.create.description",
        kind: "action",
        requiresView: "tasks.view",
      },
      {
        key: "tasks.claim",
        labelKey: "iam.perms.tasks.claim.label",
        descriptionKey: "iam.perms.tasks.claim.description",
        kind: "action",
        requiresView: "tasks.view",
      },
      {
        key: "tasks.edit_own",
        labelKey: "iam.perms.tasks.edit_own.label",
        descriptionKey: "iam.perms.tasks.edit_own.description",
        kind: "action",
        requiresView: "tasks.view",
      },
      {
        key: "tasks.edit_any",
        labelKey: "iam.perms.tasks.edit_any.label",
        descriptionKey: "iam.perms.tasks.edit_any.description",
        kind: "action",
        requiresView: "tasks.view",
      },
      {
        key: "tasks.edit_own_effort",
        labelKey: "iam.perms.tasks.edit_own_effort.label",
        descriptionKey: "iam.perms.tasks.edit_own_effort.description",
        kind: "action",
        requiresView: "tasks.view",
      },
      {
        key: "tasks.assign_any",
        labelKey: "iam.perms.tasks.assign_any.label",
        descriptionKey: "iam.perms.tasks.assign_any.description",
        kind: "action",
        requiresView: "tasks.view",
      },
      {
        key: "tasks.delete_own",
        labelKey: "iam.perms.tasks.delete_own.label",
        descriptionKey: "iam.perms.tasks.delete_own.description",
        kind: "action",
        requiresView: "tasks.view",
      },
      {
        key: "tasks.delete_any",
        labelKey: "iam.perms.tasks.delete_any.label",
        descriptionKey: "iam.perms.tasks.delete_any.description",
        kind: "action",
        requiresView: "tasks.view",
      },
      {
        key: "tasks.handoff_qa",
        labelKey: "iam.perms.tasks.handoff_qa.label",
        descriptionKey: "iam.perms.tasks.handoff_qa.description",
        kind: "action",
        requiresView: "tasks.view",
      },
      {
        key: "tasks.qa_review",
        labelKey: "iam.perms.tasks.qa_review.label",
        descriptionKey: "iam.perms.tasks.qa_review.description",
        kind: "action",
        requiresView: "tasks.view",
      },
      {
        key: "tasks.comment",
        labelKey: "iam.perms.tasks.comment.label",
        descriptionKey: "iam.perms.tasks.comment.description",
        kind: "action",
        requiresView: "tasks.view",
      },
    ],
  },
  {
    id: "git",
    labelKey: "iam.modules.git.label",
    descriptionKey: "iam.modules.git.description",
    permissions: [
      {
        key: "git.manage_repos",
        labelKey: "iam.perms.git.manage_repos.label",
        descriptionKey: "iam.perms.git.manage_repos.description",
        kind: "action",
      },
      {
        key: "git.manage_task",
        labelKey: "iam.perms.git.manage_task.label",
        descriptionKey: "iam.perms.git.manage_task.description",
        kind: "action",
        requiresView: "tasks.view",
      },
      {
        key: "git.sync_task",
        labelKey: "iam.perms.git.sync_task.label",
        descriptionKey: "iam.perms.git.sync_task.description",
        kind: "action",
        requiresView: "tasks.view",
      },
    ],
  },
  {
    id: "releases",
    labelKey: "iam.modules.releases.label",
    descriptionKey: "iam.modules.releases.description",
    viewPermission: "releases.view",
    permissions: [
      {
        key: "releases.view",
        labelKey: "iam.perms.releases.view.label",
        descriptionKey: "iam.perms.releases.view.description",
        kind: "view",
      },
      {
        key: "releases.plan",
        labelKey: "iam.perms.releases.plan.label",
        descriptionKey: "iam.perms.releases.plan.description",
        kind: "action",
        requiresView: "releases.view",
      },
      {
        key: "releases.manage",
        labelKey: "iam.perms.releases.manage.label",
        descriptionKey: "iam.perms.releases.manage.description",
        kind: "action",
        requiresView: "releases.view",
      },
    ],
  },
  {
    id: "test_cases",
    labelKey: "iam.modules.test_cases.label",
    descriptionKey: "iam.modules.test_cases.description",
    viewPermission: "test_cases.view",
    permissions: [
      {
        key: "test_cases.view",
        labelKey: "iam.perms.test_cases.view.label",
        descriptionKey: "iam.perms.test_cases.view.description",
        kind: "view",
      },
      {
        key: "test_cases.create",
        labelKey: "iam.perms.test_cases.create.label",
        descriptionKey: "iam.perms.test_cases.create.description",
        kind: "action",
        requiresView: "test_cases.view",
      },
      {
        key: "test_cases.edit",
        labelKey: "iam.perms.test_cases.edit.label",
        descriptionKey: "iam.perms.test_cases.edit.description",
        kind: "action",
        requiresView: "test_cases.view",
      },
      {
        key: "test_cases.delete",
        labelKey: "iam.perms.test_cases.delete.label",
        descriptionKey: "iam.perms.test_cases.delete.description",
        kind: "action",
        requiresView: "test_cases.view",
      },
    ],
  },
  {
    id: "reports",
    labelKey: "iam.modules.reports.label",
    descriptionKey: "iam.modules.reports.description",
    permissions: [
      {
        key: "progress.view",
        labelKey: "iam.perms.progress.view.label",
        descriptionKey: "iam.perms.progress.view.description",
        kind: "view",
      },
      {
        key: "work_log.view",
        labelKey: "iam.perms.work_log.view.label",
        descriptionKey: "iam.perms.work_log.view.description",
        kind: "view",
      },
      {
        key: "reports.dashboard_view",
        labelKey: "iam.perms.reports.dashboard_view.label",
        descriptionKey: "iam.perms.reports.dashboard_view.description",
        kind: "view",
      },
      {
        key: "reports.qa_view",
        labelKey: "iam.perms.reports.qa_view.label",
        descriptionKey: "iam.perms.reports.qa_view.description",
        kind: "view",
      },
    ],
  },
];

export const PERMISSION_DEF_MAP: ReadonlyMap<IamPermission, IamPermissionDef> =
  new Map(
    IAM_MODULES.flatMap((mod) => mod.permissions.map((p) => [p.key, p])),
  );

export type BuiltInProjectRole = "QA" | "DEVELOPER" | "PM" | "MANAGEMENT";

const QA_PERMS: readonly IamPermission[] = [
  "tickets.view",
  "tickets.create",
  "tickets.acknowledge",
  "tickets.request_info",
  "tickets.triage",
  "tickets.cancel_any",
  "backlog.view",
  "backlog.create_pbi",
  "backlog.create_bug",
  "backlog.edit_bug",
  "backlog.change_status",
  "backlog.reorder",
  "backlog.comment",
  "planning.view",
  "sprints.view",
  "sprints.assign_items",
  "tasks.view",
  "tasks.create",
  "tasks.claim",
  "tasks.edit_own",
  "tasks.edit_own_effort",
  "tasks.delete_own",
  "tasks.qa_review",
  "tasks.comment",
  "git.sync_task",
  "releases.view",
  "test_cases.view",
  "test_cases.create",
  "test_cases.edit",
  "test_cases.delete",
  "work_log.view",
  "reports.qa_view",
];

const DEVELOPER_PERMS: readonly IamPermission[] = [
  "tickets.view",
  "tickets.create",
  "tickets.acknowledge",
  "tickets.request_info",
  "tickets.triage",
  "tickets.cancel_any",
  "backlog.view",
  "backlog.create_pbi",
  "backlog.create_bug",
  "backlog.edit_bug",
  "backlog.change_status",
  "backlog.reorder",
  "backlog.copy_agent_prompt",
  "backlog.comment",
  "planning.view",
  "sprints.view",
  "sprints.assign_items",
  "tasks.view",
  "tasks.create",
  "tasks.claim",
  "tasks.edit_own",
  "tasks.edit_own_effort",
  "tasks.delete_own",
  "tasks.handoff_qa",
  "tasks.comment",
  "git.manage_task",
  "git.sync_task",
  "releases.view",
  "releases.plan",
  "test_cases.view",
  "work_log.view",
  "reports.dashboard_view",
];

const PM_PERMS: readonly IamPermission[] = [
  ...DEVELOPER_PERMS,
  "tickets.release_any_claim",
  "backlog.edit_pbi",
  "backlog.manage_epics",
  "planning.manage_phases",
  "planning.manage_requirements",
  "sprints.manage",
  "tasks.assign_any",
  "git.manage_repos",
  "releases.manage",
  "progress.view",
];

const MANAGEMENT_PERMS: readonly IamPermission[] = [
  "tickets.view",
  "tickets.create",
  "backlog.view",
  "planning.view",
  "sprints.view",
  "tasks.view",
  "releases.view",
  "test_cases.view",
  "work_log.view",
  "reports.dashboard_view",
];

export const ROLE_PRESET_PERMISSIONS: Record<
  BuiltInProjectRole,
  readonly IamPermission[]
> = {
  QA: QA_PERMS,
  DEVELOPER: DEVELOPER_PERMS,
  PM: PM_PERMS,
  MANAGEMENT: MANAGEMENT_PERMS,
};

export const BUILT_IN_ROLE_DEFAULTS: Record<
  BuiltInProjectRole,
  {
    slug: string;
    name: string;
    description: string;
    baseRole: BuiltInProjectRole;
    permissions: readonly IamPermission[];
  }
> = {
  QA: {
    slug: "qa",
    name: "QA",
    description:
      "Triage tickets, file bugs, manage test cases, and execute QA reviews.",
    baseRole: "QA",
    permissions: QA_PERMS,
  },
  DEVELOPER: {
    slug: "developer",
    name: "Developer",
    description:
      "Deliver sprint tasks, manage branches/PRs, hand off to QA, and plan release dates.",
    baseRole: "DEVELOPER",
    permissions: DEVELOPER_PERMS,
  },
  PM: {
    slug: "pm",
    name: "PM",
    description:
      "Plan phases, requirements, epics, sprints, releases, and track project progress.",
    baseRole: "PM",
    permissions: PM_PERMS,
  },
  MANAGEMENT: {
    slug: "management",
    name: "Management",
    description: "Read-only visibility across delivery work plus ticket intake.",
    baseRole: "MANAGEMENT",
    permissions: MANAGEMENT_PERMS,
  },
};

export const READ_ONLY_PERMISSIONS: readonly IamPermission[] = [
  "tickets.view",
  "backlog.view",
  "planning.view",
  "sprints.view",
  "tasks.view",
  "releases.view",
  "test_cases.view",
  "progress.view",
  "work_log.view",
  "reports.dashboard_view",
];

export type ProjectSectionKey =
  | "tickets"
  | "backlog"
  | "planning"
  | "sprints"
  | "board"
  | "releases"
  | "test_cases"
  | "progress";

export const SECTION_VIEW_PERMISSION: Record<ProjectSectionKey, IamPermission> =
  {
    tickets: "tickets.view",
    backlog: "backlog.view",
    planning: "planning.view",
    sprints: "sprints.view",
    board: "tasks.view",
    releases: "releases.view",
    test_cases: "test_cases.view",
    progress: "progress.view",
  };

const PERMISSION_TO_LEGACY_SECTION: Partial<
  Record<IamPermission, ProjectSectionKey>
> = {
  "tickets.view": "tickets",
  "tickets.create": "tickets",
  "tickets.acknowledge": "tickets",
  "tickets.request_info": "tickets",
  "tickets.triage": "tickets",
  "tickets.cancel_any": "tickets",
  "tickets.release_any_claim": "tickets",
  "backlog.view": "backlog",
  "backlog.create_pbi": "backlog",
  "backlog.create_bug": "backlog",
  "backlog.edit_pbi": "backlog",
  "backlog.edit_bug": "backlog",
  "backlog.change_status": "backlog",
  "backlog.reorder": "backlog",
  "backlog.manage_epics": "backlog",
  "backlog.copy_agent_prompt": "backlog",
  "backlog.comment": "backlog",
  "planning.view": "planning",
  "planning.manage_phases": "planning",
  "planning.manage_requirements": "planning",
  "sprints.view": "sprints",
  "sprints.manage": "sprints",
  "sprints.assign_items": "sprints",
  "tasks.view": "board",
  "tasks.create": "board",
  "tasks.claim": "board",
  "tasks.edit_own": "board",
  "tasks.edit_any": "board",
  "tasks.edit_own_effort": "board",
  "tasks.assign_any": "board",
  "tasks.delete_own": "board",
  "tasks.delete_any": "board",
  "tasks.handoff_qa": "board",
  "tasks.qa_review": "board",
  "tasks.comment": "board",
  "git.manage_task": "board",
  "git.sync_task": "board",
  "releases.view": "releases",
  "releases.plan": "releases",
  "releases.manage": "releases",
  "test_cases.view": "test_cases",
  "test_cases.create": "test_cases",
  "test_cases.edit": "test_cases",
  "test_cases.delete": "test_cases",
  "progress.view": "progress",
};

export function isIamPermission(value: string): value is IamPermission {
  return IAM_PERMISSION_SET.has(value);
}

/** Deduplicate, validate, and keep canonical catalog order. */
export function normalizeIamPermissions(
  permissions: readonly string[] | null | undefined,
): IamPermission[] {
  if (!permissions || permissions.length === 0) return [];
  const selected = new Set(permissions.filter(isIamPermission));
  return IAM_PERMISSIONS.filter((p) => selected.has(p));
}

export function defaultPermissionsForRole(role: AppRole): IamPermission[] {
  if (role === "ADMIN") return [...IAM_PERMISSIONS];
  if (
    role === "QA" ||
    role === "DEVELOPER" ||
    role === "PM" ||
    role === "MANAGEMENT"
  ) {
    return [...ROLE_PRESET_PERMISSIONS[role]];
  }
  return [...MANAGEMENT_PERMS];
}

export function deriveVisibleSectionsFromPermissions(
  permissions: readonly IamPermission[],
): ProjectSectionKey[] {
  const permSet = new Set(permissions);
  const sections: ProjectSectionKey[] = [];
  for (const [section, viewPerm] of Object.entries(SECTION_VIEW_PERMISSION) as [
    ProjectSectionKey,
    IamPermission,
  ][]) {
    if (permSet.has(viewPerm)) {
      sections.push(section);
    }
  }
  return sections;
}

export function resolveEffectivePermissions(input: {
  userRole: AppRole;
  membership: {
    role: string;
    visibleSections?: readonly string[];
    permissions?: readonly string[];
    useCustomPermissions?: boolean;
    iamRole?: {
      permissions: readonly string[];
    } | null;
  } | null;
  builtInRolePermissions?: readonly string[] | null;
}): IamPermission[] {
  if (input.userRole === "ADMIN") {
    return [...IAM_PERMISSIONS];
  }
  if (!input.membership) {
    return [];
  }
  if (input.membership.useCustomPermissions) {
    return normalizeIamPermissions(input.membership.permissions ?? []);
  }
  if (input.membership.iamRole) {
    return normalizeIamPermissions(input.membership.iamRole.permissions);
  }
  // Legacy fallback for rows not yet linked to an IamRole or customized.
  const baseRole = (
    ["QA", "DEVELOPER", "PM", "MANAGEMENT"].includes(input.membership.role)
      ? input.membership.role
      : "DEVELOPER"
  ) as BuiltInProjectRole;
  const basePerms = input.builtInRolePermissions
    ? normalizeIamPermissions(input.builtInRolePermissions)
    : defaultPermissionsForRole(baseRole);
  if (!input.membership.visibleSections) {
    return basePerms;
  }
  const visible = new Set(input.membership.visibleSections);
  return basePerms.filter((perm) => {
    const section = PERMISSION_TO_LEGACY_SECTION[perm];
    if (!section) return true;
    // Legacy rows had no separate "planning" toggle; it followed "backlog".
    if (section === "planning" && !visible.has("planning")) {
      return visible.has("backlog");
    }
    return visible.has(section);
  });
}

export function hasPermission(
  source:
    | { isAdmin?: boolean; permissions: readonly string[] }
    | readonly string[],
  permission: IamPermission,
): boolean {
  if (Array.isArray(source)) {
    return source.includes(permission);
  }
  const access = source as { isAdmin?: boolean; permissions: readonly string[] };
  if (access.isAdmin) return true;
  return access.permissions.includes(permission);
}

export function hasAnyPermission(
  source:
    | { isAdmin?: boolean; permissions: readonly string[] }
    | readonly string[],
  permissions: readonly IamPermission[],
): boolean {
  return permissions.some((p) => hasPermission(source, p));
}

export function permissionsEqual(
  a: readonly string[],
  b: readonly string[],
): boolean {
  const normA = normalizeIamPermissions(a);
  const normB = normalizeIamPermissions(b);
  if (normA.length !== normB.length) return false;
  for (let i = 0; i < normA.length; i += 1) {
    if (normA[i] !== normB[i]) return false;
  }
  return true;
}

/**
 * Toggle a single permission while preserving module view dependencies:
 * - Turning an action ON also turns ON its `requiresView` permission.
 * - Turning a view permission OFF also turns OFF all permissions that depend on it.
 */
export function togglePermissionWithDependencies(
  current: readonly IamPermission[],
  permission: IamPermission,
  enabled: boolean,
): IamPermission[] {
  const next = new Set(current.filter(isIamPermission));
  const def = PERMISSION_DEF_MAP.get(permission);
  if (enabled) {
    next.add(permission);
    if (def?.requiresView) {
      next.add(def.requiresView);
    }
  } else {
    next.delete(permission);
    if (def?.kind === "view") {
      for (const candidate of PERMISSION_DEF_MAP.values()) {
        if (candidate.requiresView === permission) {
          next.delete(candidate.key);
        }
      }
    }
  }
  return IAM_PERMISSIONS.filter((p) => next.has(p));
}

export function applyModulePreset(
  current: readonly IamPermission[],
  moduleId: IamModuleId,
  mode: "all" | "view_only" | "none",
): IamPermission[] {
  const mod = IAM_MODULES.find((m) => m.id === moduleId);
  if (!mod) return normalizeIamPermissions(current);
  const next = new Set(current.filter(isIamPermission));
  for (const p of mod.permissions) {
    next.delete(p.key);
  }
  if (mode === "all") {
    for (const p of mod.permissions) {
      next.add(p.key);
      if (p.requiresView) {
        next.add(p.requiresView);
      }
    }
  } else if (mode === "view_only") {
    for (const p of mod.permissions) {
      if (p.kind === "view") {
        next.add(p.key);
      }
    }
  }
  return IAM_PERMISSIONS.filter((p) => next.has(p));
}
