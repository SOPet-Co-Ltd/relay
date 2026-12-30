import { hasPermission, type IamPermission } from "@/lib/iam";
import {
  canTransitionTicket,
  type TicketStatus,
} from "@/lib/ticket-workflow";
import {
  DEV_STATUS_TRANSITIONS,
  QA_STATUS_TRANSITIONS,
  type AppIssueStatus,
  type AppRole,
} from "@/lib/types";

export type SessionUser = {
  id: string;
  username: string;
  name: string;
  role: AppRole;
};

/** QA can edit while the issue is still in backlog / re-open (pre–in-progress). */
export function canEditIssue(
  role: AppRole,
  status: AppIssueStatus,
  createdById: string,
  userId: string,
): boolean {
  if (role === "ADMIN") return true;
  if (role !== "QA") return false;
  if (createdById !== userId) return false;
  return status === "OPEN" || status === "REOPENED";
}

export function canCreateIssue(role: AppRole): boolean {
  return role === "QA";
}

export function canAcceptIssue(role: AppRole): boolean {
  return role === "DEVELOPER" || role === "ADMIN";
}

/** Assign / reassign without a status change. */
export function canAssignIssue(role: AppRole): boolean {
  return role === "DEVELOPER" || role === "ADMIN";
}

/** Severity is triaged by developers/admins, not by QA on create. */
export function canEditSeverity(role: AppRole): boolean {
  return role === "DEVELOPER" || role === "ADMIN";
}

/** Start/due dates — scheduling, not locked bug-report content. */
export function canEditIssueDates(
  role: AppRole,
  createdById: string,
  userId: string,
): boolean {
  if (role === "ADMIN" || role === "PM" || role === "DEVELOPER") return true;
  if (role === "QA") return createdById === userId;
  return false;
}

/** Copy the report as an AI coding-agent prompt. */
export function canCopyAgentPrompt(role: AppRole): boolean {
  return role === "DEVELOPER" || role === "ADMIN";
}

/** @deprecated Use canAssignIssue / statusOptionsFor. */
export function canUpdateStatus(role: AppRole): boolean {
  return canAssignIssue(role);
}

export function canChat(role: AppRole): boolean {
  return (
    role === "QA" ||
    role === "DEVELOPER" ||
    role === "ADMIN" ||
    role === "PM"
  );
}

export function canManageUsers(role: AppRole): boolean {
  return role === "ADMIN";
}

export function canDeleteIssue(role: AppRole): boolean {
  return role === "ADMIN";
}

function uniqueStatuses(values: AppIssueStatus[]): AppIssueStatus[] {
  return [...new Set(values)];
}

/**
 * Allowed next statuses for this actor.
 * QA Cancel from Backlog is limited to the reporter (ADMIN bypasses).
 */
export function statusOptionsFor(
  role: AppRole,
  current: AppIssueStatus,
  createdById: string,
  userId: string,
): AppIssueStatus[] {
  if (role === "ADMIN") {
    return uniqueStatuses([
      ...(DEV_STATUS_TRANSITIONS[current] ?? []),
      ...(QA_STATUS_TRANSITIONS[current] ?? []),
    ]);
  }

  if (role === "DEVELOPER") {
    return [...(DEV_STATUS_TRANSITIONS[current] ?? [])];
  }

  if (role === "QA") {
    const options = [...(QA_STATUS_TRANSITIONS[current] ?? [])];
    if (current === "OPEN" && createdById !== userId) {
      return options.filter((s) => s !== "CLOSED");
    }
    return options;
  }

  return [];
}

export function canTransitionTo(
  role: AppRole,
  current: AppIssueStatus,
  next: AppIssueStatus,
  createdById: string,
  userId: string,
): boolean {
  return statusOptionsFor(role, current, createdById, userId).includes(next);
}

/** True when the user has any status move available on this issue. */
export function canChangeIssueStatus(
  role: AppRole,
  current: AppIssueStatus,
  createdById: string,
  userId: string,
): boolean {
  return statusOptionsFor(role, current, createdById, userId).length > 0;
}

/** @deprecated Use statusOptionsFor. */
export function developerStatusOptions(
  current: AppIssueStatus,
): AppIssueStatus[] {
  return [...(DEV_STATUS_TRANSITIONS[current] ?? [])];
}

/** @deprecated Use statusOptionsFor. */
export function adminStatusOptions(current: AppIssueStatus): AppIssueStatus[] {
  return uniqueStatuses([
    ...(DEV_STATUS_TRANSITIONS[current] ?? []),
    ...(QA_STATUS_TRANSITIONS[current] ?? []),
  ]);
}

/** @deprecated Re-open is a normal transition via statusOptionsFor. */
export function canReopenIssue(
  role: AppRole,
  status: AppIssueStatus,
  createdById: string,
  userId: string,
): boolean {
  return canTransitionTo(role, status, "REOPENED", createdById, userId);
}

export function canViewTestCases(_role: AppRole): boolean {
  void _role;
  return true;
}

export function canManageTestCases(role: AppRole): boolean {
  return role === "QA" || role === "ADMIN";
}

/** Any authenticated role may open a ticket (PMS-TKT-001). */
export function canCreateTicket(_role: AppRole): boolean {
  void _role;
  return true;
}

/** Any authenticated role may acknowledge and triage except MANAGEMENT (opener/viewer-only). */
export function canAcknowledgeTicket(role: AppRole): boolean {
  return role !== "MANAGEMENT";
}

export function canRequestTicketInfo(role: AppRole): boolean {
  return canAcknowledgeTicket(role);
}

export function canTriageTicket(role: AppRole): boolean {
  return canAcknowledgeTicket(role);
}

export type TicketAckClaim = {
  status: TicketStatus;
  acknowledgingById: string | null;
};

export function canBeginAcknowledging(
  role: AppRole,
  ticket: TicketAckClaim,
  userId: string,
): boolean {
  if (!canAcknowledgeTicket(role)) return false;
  if (ticket.status === "OPEN" || ticket.status === "NEEDS_INFO") {
    return true;
  }
  if (ticket.status === "ACKNOWLEDGING" && ticket.acknowledgingById === userId) {
    return true;
  }
  if (ticket.status === "ACKNOWLEDGING" && ticket.acknowledgingById != null) {
    return false;
  }
  return false;
}

export function isTicketAcknowledgingClaimant(
  ticket: TicketAckClaim,
  userId: string,
): boolean {
  return (
    ticket.status === "ACKNOWLEDGING" &&
    ticket.acknowledgingById != null &&
    ticket.acknowledgingById === userId
  );
}

export function canCompleteAcknowledging(
  ticket: TicketAckClaim,
  userId: string,
): boolean {
  return isTicketAcknowledgingClaimant(ticket, userId);
}

export function canEditTicketAsAcknowledger(
  ticket: TicketAckClaim,
  userId: string,
): boolean {
  return canCompleteAcknowledging(ticket, userId);
}

export function canReleaseAcknowledging(
  ticket: TicketAckClaim,
  userId: string,
  role?: AppRole,
): boolean {
  if (ticket.status !== "ACKNOWLEDGING") return false;
  if (role === "ADMIN" || role === "PM") return true;
  return canCompleteAcknowledging(ticket, userId);
}

export function canRespondToTicketInfo(
  userId: string,
  openerId: string,
): boolean {
  return userId === openerId;
}

export function canCancelTicket(
  role: AppRole,
  userId: string,
  openedById: string,
  status: TicketStatus,
): boolean {
  if (!canTransitionTicket(status, "CANCELLED")) return false;
  if (userId === openedById && (status === "OPEN" || status === "NEEDS_INFO")) {
    return true;
  }
  return canAcknowledgeTicket(role);
}

const BACKLOG_PM_ROLES: ReadonlySet<AppRole> = new Set(["PM", "ADMIN"]);
const BACKLOG_BUG_EDIT_ROLES: ReadonlySet<AppRole> = new Set([
  "QA",
  "DEVELOPER",
  "PM",
  "ADMIN",
]);

/** Any authenticated role may view the master backlog. */
export function canViewBacklog(_role: AppRole): boolean {
  void _role;
  return true;
}

/** PBI enrichment: functional requirements, user story, points (PMS-BL-005). */
export function canEditPbiRequirements(role: AppRole): boolean {
  return BACKLOG_PM_ROLES.has(role);
}

/** Delivery roles (QA, DEVELOPER, PM) and ADMIN reorder master backlog rank (PMS-BL-009). */
export function canReorderBacklog(role: AppRole): boolean {
  return BACKLOG_BUG_EDIT_ROLES.has(role);
}

/** Delivery roles (QA, DEVELOPER, PM) and ADMIN may create PBI or BUG directly in the backlog. */
export function canCreateBacklogItem(
  role: AppRole,
  _kind?: "PBI" | "BUG",
): boolean {
  void _kind;
  return BACKLOG_BUG_EDIT_ROLES.has(role);
}

/** PM/ADMIN manage epics (PMS-EPC-002). */
export function canManageEpics(role: AppRole): boolean {
  return BACKLOG_PM_ROLES.has(role);
}

/** BUG incident fields (PMS-BL-006); MANAGEMENT is view-only. */
export function canEditBugFields(role: AppRole): boolean {
  return BACKLOG_BUG_EDIT_ROLES.has(role);
}

/** PM, QA, DEVELOPER, and ADMIN may change backlog item status (PBI and BUG). */
export function canChangeBacklogStatus(role: AppRole): boolean {
  return (
    role === "PM" ||
    role === "QA" ||
    role === "DEVELOPER" ||
    role === "ADMIN"
  );
}

/** Any authenticated role may view sprints. */
export function canViewSprints(_role: AppRole): boolean {
  void _role;
  return true;
}

/** PM and ADMIN plan sprints (cadence, start, close, metadata). */
export function canPlanSprint(role: AppRole): boolean {
  return BACKLOG_PM_ROLES.has(role);
}

/** QA, DEVELOPER, PM, and ADMIN pick or remove backlog items in a sprint. */
export function canAssignSprintItems(role: AppRole): boolean {
  return BACKLOG_BUG_EDIT_ROLES.has(role);
}

const TASK_CREATE_ROLES: ReadonlySet<AppRole> = new Set([
  "QA",
  "DEVELOPER",
  "PM",
  "ADMIN",
]);

/** Any authenticated role may view the task board. */
export function canViewTasks(_role: AppRole): boolean {
  void _role;
  return true;
}

/** QA, DEVELOPER, PM, and ADMIN pull sprint items into tasks (PMS-TSK-001). */
export function canPullBacklogItem(role: AppRole): boolean {
  return TASK_CREATE_ROLES.has(role);
}

/** QA, DEVELOPER, PM, and ADMIN create a task for their own work on a sprint item. */
export function canCreateBacklogTask(role: AppRole): boolean {
  return TASK_CREATE_ROLES.has(role);
}

/** ADMIN always; the task owner may update their own task (PMS-TSK-002). */
export function canUpdateTask(
  role: AppRole,
  ownerId: string | null,
  userId: string,
): boolean {
  if (role === "ADMIN") return true;
  return ownerId != null && ownerId === userId;
}

/** ADMIN always; the task owner may remove their own task. */
export function canDeleteTask(
  role: AppRole,
  ownerId: string | null,
  userId: string,
): boolean {
  if (role === "ADMIN") return true;
  return ownerId != null && ownerId === userId;
}

/** Task owner or DEVELOPER/ADMIN may hand work to QA (PMS-QA-002). */
export function canHandoffToQa(
  role: AppRole,
  ownerId: string | null,
  userId: string,
): boolean {
  if (role === "ADMIN") return true;
  if ((role === "DEVELOPER" || role === "PM") && ownerId === userId) return true;
  return false;
}

/** QA/DEVELOPER/PM can claim unassigned tasks of their kind; ADMIN can claim any unassigned task. */
export function canClaimTask(
  role: AppRole,
  kind: string,
  ownerId: string | null,
): boolean {
  if (ownerId !== null) return false;
  if (role === "ADMIN") return true;
  if (kind === "QA") return role === "QA";
  if (kind === "DEV") return role === "DEVELOPER";
  if (kind === "PM") return role === "PM";
  return false;
}

/** Task owner, PM, or ADMIN can release an assigned task back to unassigned. */
export function canReleaseTask(
  role: AppRole,
  ownerId: string | null,
  userId: string,
): boolean {
  if (ownerId === null) return false;
  if (role === "ADMIN" || role === "PM") return true;
  return ownerId === userId;
}

/** ADMIN/PM can assign any task; other delivery roles can assign unassigned or their own tasks. */
export function canAssignTask(
  role: AppRole,
  ownerId: string | null,
  userId: string,
): boolean {
  if (role === "MANAGEMENT") return false;
  if (role === "ADMIN" || role === "PM") return true;
  return ownerId === null || ownerId === userId;
}

/** QA and ADMIN execute tests after development handoff (PMS-QA-002, PMS-QA-004). */
export function canTestTask(role: AppRole): boolean {
  return role === "QA" || role === "ADMIN";
}

/** Any authenticated role may view releases. */
export function canViewReleases(_role: AppRole): boolean {
  void _role;
  return true;
}

/** PM and ADMIN create releases and assign completed work (PMS-REL-004). */
export function canManageReleases(role: AppRole): boolean {
  return BACKLOG_PM_ROLES.has(role);
}

/** DEVELOPER, PM, and ADMIN can plan release dates (create planned releases and update dates). */
export function canPlanReleaseDate(role: AppRole): boolean {
  return role === "DEVELOPER" || BACKLOG_PM_ROLES.has(role);
}

/** Only ADMIN has workspace-level administration across all projects. */
export function isWorkspaceAdmin(role: AppRole): boolean {
  return role === "ADMIN";
}

/** Only ADMIN can create, edit, and archive projects. */
export function canManageProjects(role: AppRole): boolean {
  return isWorkspaceAdmin(role);
}

/** Backlog items cannot be assigned; only tasks can be assigned. */
export function canAssignBug(_role: AppRole): boolean {
  void _role;
  return false;
}

export function canViewDashboard(role: AppRole): boolean {
  return role !== "QA";
}

export function canViewQaReport(role: AppRole): boolean {
  return role === "QA";
}

export function canViewProgress(role: AppRole): boolean {
  return BACKLOG_PM_ROLES.has(role);
}

/** Only ADMIN can configure workspace GitHub App / PAT connections. */
export function canManageGitIntegrations(role: AppRole): boolean {
  return role === "ADMIN";
}

/** ADMIN and PM can attach, edit, or detach GitHub repositories on projects. */
export function canManageProjectRepos(role: AppRole): boolean {
  return role === "ADMIN" || role === "PM";
}

/** Delivery roles or the task owner can create branches and open/link PRs on a task. */
export function canManageTaskGit(
  role: AppRole,
  ownerId: string | null,
  userId: string,
): boolean {
  if (role === "ADMIN" || role === "DEVELOPER" || role === "PM") return true;
  return ownerId != null && ownerId === userId;
}

/** ADMIN, DEVELOPER, PM, and QA can manually sync PR/CI status on tasks. */
export function canSyncTaskGit(role: AppRole): boolean {
  return (
    role === "ADMIN" || role === "DEVELOPER" || role === "PM" || role === "QA"
  );
}

/* -------------------------------------------------------------------------- */
/* IAM permission helpers (ownership + composite rules)                       */
/* -------------------------------------------------------------------------- */

export type IamPermissionSource =
  | { isAdmin?: boolean; permissions: readonly string[] }
  | readonly IamPermission[]
  | readonly string[];

export function canBeginAcknowledgingWithIam(
  perms: IamPermissionSource,
  ticket: TicketAckClaim,
  userId: string,
): boolean {
  if (!hasPermission(perms, "tickets.acknowledge")) return false;
  if (ticket.status === "OPEN" || ticket.status === "NEEDS_INFO") {
    return true;
  }
  if (ticket.status === "ACKNOWLEDGING" && ticket.acknowledgingById === userId) {
    return true;
  }
  return false;
}

export function canReleaseAcknowledgingWithIam(
  perms: IamPermissionSource,
  ticket: TicketAckClaim,
  userId: string,
): boolean {
  if (ticket.status !== "ACKNOWLEDGING") return false;
  if (hasPermission(perms, "tickets.release_any_claim")) return true;
  return canCompleteAcknowledging(ticket, userId);
}

export function canCancelTicketWithIam(
  perms: IamPermissionSource,
  userId: string,
  openedById: string,
  status: TicketStatus,
): boolean {
  if (!canTransitionTicket(status, "CANCELLED")) return false;
  if (
    userId === openedById &&
    (status === "OPEN" || status === "NEEDS_INFO") &&
    hasPermission(perms, "tickets.create")
  ) {
    return true;
  }
  return hasPermission(perms, "tickets.cancel_any");
}

export function canUpdateTaskWithIam(
  perms: IamPermissionSource,
  ownerId: string | null,
  userId: string,
): boolean {
  if (hasPermission(perms, "tasks.edit_any")) return true;
  return ownerId != null && ownerId === userId && hasPermission(perms, "tasks.edit_own");
}

export function canEditWorkLogEffortWithIam(
  perms: IamPermissionSource,
  actorId: string,
  userId: string,
): boolean {
  if (hasPermission(perms, "tasks.edit_any")) return true;
  return actorId === userId && hasPermission(perms, "tasks.edit_own_effort");
}

export function canEditTaskEffortWithIam(
  perms: IamPermissionSource,
  ownerId: string | null,
  userId: string,
): boolean {
  if (hasPermission(perms, "tasks.edit_any")) return true;
  return (
    ownerId != null &&
    ownerId === userId &&
    hasPermission(perms, "tasks.edit_own_effort")
  );
}

export function canDeleteTaskWithIam(
  perms: IamPermissionSource,
  ownerId: string | null,
  userId: string,
): boolean {
  if (hasPermission(perms, "tasks.delete_any")) return true;
  return ownerId != null && ownerId === userId && hasPermission(perms, "tasks.delete_own");
}

export function canClaimTaskWithIam(
  perms: IamPermissionSource,
  ownerId: string | null,
): boolean {
  if (ownerId !== null) return false;
  return hasPermission(perms, "tasks.claim");
}

export function canReleaseTaskWithIam(
  perms: IamPermissionSource,
  ownerId: string | null,
  userId: string,
): boolean {
  if (ownerId === null) return false;
  if (hasPermission(perms, "tasks.assign_any")) return true;
  return ownerId === userId && hasPermission(perms, "tasks.edit_own");
}

export function canAssignTaskWithIam(
  perms: IamPermissionSource,
  ownerId: string | null,
  userId: string,
): boolean {
  if (hasPermission(perms, "tasks.assign_any")) return true;
  return (
    (ownerId === null || ownerId === userId) &&
    hasPermission(perms, "tasks.edit_own")
  );
}

export function canHandoffToQaWithIam(
  perms: IamPermissionSource,
  ownerId: string | null,
  userId: string,
): boolean {
  if (!hasPermission(perms, "tasks.handoff_qa")) return false;
  return ownerId === userId || hasPermission(perms, "tasks.edit_any");
}

export function canManageTaskGitWithIam(
  perms: IamPermissionSource,
  ownerId: string | null,
  userId: string,
): boolean {
  if (hasPermission(perms, "git.manage_task")) return true;
  return (
    ownerId != null &&
    ownerId === userId &&
    hasPermission(perms, "tasks.edit_own") &&
    hasPermission(perms, "git.sync_task")
  );
}
