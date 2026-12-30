import { revalidatePath } from "next/cache";
import type { z } from "zod";
import type {
  GitAuthMode,
  GitCiState,
  GitPrState,
  GitReviewState,
} from "@/generated/prisma/enums";
import { recordActivity } from "@/lib/activity-log";
import { prisma } from "@/lib/db";
import {
  clearInstallationTokenCache,
  createGitHubBranch,
  createGitHubPullRequest,
  deriveCiState,
  findPullRequestForBranch,
  getPullRequestSnapshot,
  listAccessibleRepositories,
  verifyGitHubConnection,
} from "@/lib/github/client";
import {
  decryptSecret,
  encryptSecret,
  verifyGitHubWebhookSignature,
} from "@/lib/github/crypto";
import {
  buildBranchName,
  deriveAutomationTransition,
  extractTaskCodes,
  parseGitHubPrUrl,
  type GitAutomationEvent,
} from "@/lib/github/task-matcher";
import { createNotification } from "@/lib/notifications";
import {
  canManageGitIntegrations,
  canManageTaskGitWithIam,
  type SessionUser,
} from "@/lib/permissions";
import type { TaskStatus } from "@/lib/pull-task";
import { ServiceError } from "@/lib/services/errors";
import {
  getProjectAccess,
  requireProjectPermission,
  userHasPermissionInAnyProject,
} from "@/lib/services/projects";
import { getCurrentWorkspace } from "@/lib/workspace";
import type {
  githubConnectionUpsertSchema,
  projectRepositoryCreateSchema,
  projectRepositoryUpdateSchema,
  taskGitBranchCreateSchema,
  taskGitPrCreateSchema,
} from "@/lib/validators";

type ConnectionUpsertInput = z.infer<typeof githubConnectionUpsertSchema>;
type RepoCreateInput = z.infer<typeof projectRepositoryCreateSchema>;
type RepoUpdateInput = z.infer<typeof projectRepositoryUpdateSchema>;
type BranchCreateInput = z.infer<typeof taskGitBranchCreateSchema>;
type PrCreateInput = z.infer<typeof taskGitPrCreateSchema>;

export type GitHubConnectionSummary = {
  id: string;
  workspaceId: string;
  name: string;
  authMode: GitAuthMode;
  appId: string | null;
  installationId: string | null;
  appSlug: string | null;
  accountLogin: string;
  hasPrivateKey: boolean;
  hasWebhookSecret: boolean;
  hasAccessToken: boolean;
  enabled: boolean;
  lastVerifiedAt: string | null;
  repositoryCount: number;
  createdAt: string;
  updatedAt: string;
};

export type ProjectRepositoryView = {
  id: string;
  projectId: string;
  connectionId: string;
  owner: string;
  name: string;
  fullName: string;
  defaultBranch: string;
  branchTemplate: string;
  isDefault: boolean;
  autoMoveOnBranch: boolean;
  autoMoveOnPrOpen: boolean;
  autoMoveOnPrMerge: boolean;
  autoLinkPrs: boolean;
  createdAt: string;
  updatedAt: string;
};

export type TaskGitLinkView = {
  id: string;
  taskId: string;
  repositoryId: string;
  branchName: string;
  baseBranch: string;
  branchUrl: string | null;
  branchDeleted: boolean;
  prNumber: number | null;
  prTitle: string | null;
  prUrl: string | null;
  prState: GitPrState;
  reviewState: GitReviewState;
  ciState: GitCiState;
  ciSummary: string;
  headSha: string | null;
  mergedAt: string | null;
  mergedBy: string | null;
  lastSyncedAt: string | null;
  createdAt: string;
  updatedAt: string;
  repository: {
    id: string;
    owner: string;
    name: string;
    fullName: string;
    defaultBranch: string;
  };
};

function serializeConnection(row: {
  id: string;
  workspaceId: string;
  name: string;
  authMode: GitAuthMode;
  appId: string | null;
  installationId: string | null;
  appSlug: string | null;
  accountLogin: string;
  privateKeyEnc: string | null;
  webhookSecretEnc: string | null;
  accessTokenEnc: string | null;
  enabled: boolean;
  lastVerifiedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  _count?: { repositories: number };
}): GitHubConnectionSummary {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    name: row.name,
    authMode: row.authMode,
    appId: row.appId,
    installationId: row.installationId,
    appSlug: row.appSlug,
    accountLogin: row.accountLogin,
    hasPrivateKey: Boolean(row.privateKeyEnc),
    hasWebhookSecret: Boolean(row.webhookSecretEnc),
    hasAccessToken: Boolean(row.accessTokenEnc),
    enabled: row.enabled,
    lastVerifiedAt: row.lastVerifiedAt?.toISOString() ?? null,
    repositoryCount: row._count?.repositories ?? 0,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function serializeRepo(row: {
  id: string;
  projectId: string;
  connectionId: string;
  owner: string;
  name: string;
  fullName: string;
  defaultBranch: string;
  branchTemplate: string;
  isDefault: boolean;
  autoMoveOnBranch: boolean;
  autoMoveOnPrOpen: boolean;
  autoMoveOnPrMerge: boolean;
  autoLinkPrs: boolean;
  createdAt: Date;
  updatedAt: Date;
}): ProjectRepositoryView {
  return {
    id: row.id,
    projectId: row.projectId,
    connectionId: row.connectionId,
    owner: row.owner,
    name: row.name,
    fullName: row.fullName,
    defaultBranch: row.defaultBranch,
    branchTemplate: row.branchTemplate,
    isDefault: row.isDefault,
    autoMoveOnBranch: row.autoMoveOnBranch,
    autoMoveOnPrOpen: row.autoMoveOnPrOpen,
    autoMoveOnPrMerge: row.autoMoveOnPrMerge,
    autoLinkPrs: row.autoLinkPrs,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function serializeGitLink(row: {
  id: string;
  taskId: string;
  repositoryId: string;
  branchName: string;
  baseBranch: string;
  branchUrl: string | null;
  branchDeleted: boolean;
  prNumber: number | null;
  prTitle: string | null;
  prUrl: string | null;
  prState: GitPrState;
  reviewState: GitReviewState;
  ciState: GitCiState;
  ciSummary: string;
  headSha: string | null;
  mergedAt: Date | null;
  mergedBy: string | null;
  lastSyncedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  repository: {
    id: string;
    owner: string;
    name: string;
    fullName: string;
    defaultBranch: string;
  };
}): TaskGitLinkView {
  return {
    ...row,
    mergedAt: row.mergedAt?.toISOString() ?? null,
    lastSyncedAt: row.lastSyncedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

const gitLinkSelect = {
  id: true,
  taskId: true,
  repositoryId: true,
  branchName: true,
  baseBranch: true,
  branchUrl: true,
  branchDeleted: true,
  prNumber: true,
  prTitle: true,
  prUrl: true,
  prState: true,
  reviewState: true,
  ciState: true,
  ciSummary: true,
  headSha: true,
  mergedAt: true,
  mergedBy: true,
  lastSyncedAt: true,
  createdAt: true,
  updatedAt: true,
  repository: {
    select: {
      id: true,
      owner: true,
      name: true,
      fullName: true,
      defaultBranch: true,
    },
  },
} as const;

function revalidateTaskAndBoard(
  projectId: string,
  sprintId: string | null,
  taskId: string,
) {
  revalidatePath(`/tasks/${taskId}`);
  revalidatePath("/board");
  revalidatePath(`/projects/${projectId}/board`);
  if (sprintId) revalidatePath(`/sprints/${sprintId}`);
}

function wrapGitHubError(error: unknown, fallback: string): never {
  if (error instanceof ServiceError) throw error;
  const status =
    typeof error === "object" && error && "status" in error
      ? Number((error as { status?: number }).status)
      : 502;
  const message = error instanceof Error ? error.message : fallback;
  throw new ServiceError(
    message,
    status >= 400 && status < 600 ? status : 502,
  );
}

// ---------------------------------------------------------------------------
// Workspace GitHub Connection (Admin)
// ---------------------------------------------------------------------------

export async function getGitHubConnectionSummary(): Promise<GitHubConnectionSummary | null> {
  const workspace = await getCurrentWorkspace();
  const row = await prisma.gitHubConnection.findFirst({
    where: { workspaceId: workspace.id },
    orderBy: { createdAt: "desc" },
    include: { _count: { select: { repositories: true } } },
  });
  return row ? serializeConnection(row) : null;
}

export async function upsertGitHubConnection(
  user: SessionUser,
  input: ConnectionUpsertInput,
): Promise<{
  connection: GitHubConnectionSummary;
  accessibleRepoCount: number;
}> {
  if (!canManageGitIntegrations(user.role)) {
    throw new ServiceError("Only admins can manage GitHub integrations", 403);
  }
  const workspace = await getCurrentWorkspace();
  const existing = await prisma.gitHubConnection.findFirst({
    where: { workspaceId: workspace.id },
    orderBy: { createdAt: "desc" },
  });

  const data = {
    name: input.name,
    authMode: input.authMode,
    appId: input.authMode === "GITHUB_APP" ? (input.appId ?? existing?.appId ?? null) : null,
    installationId:
      input.authMode === "GITHUB_APP"
        ? (input.installationId ?? existing?.installationId ?? null)
        : null,
    appSlug:
      input.authMode === "GITHUB_APP"
        ? (input.appSlug ?? existing?.appSlug ?? null)
        : null,
    privateKeyEnc:
      input.authMode === "GITHUB_APP"
        ? input.privateKey
          ? encryptSecret(input.privateKey)
          : (existing?.privateKeyEnc ?? null)
        : null,
    webhookSecretEnc: input.webhookSecret
      ? encryptSecret(input.webhookSecret)
      : (existing?.webhookSecretEnc ?? null),
    accessTokenEnc:
      input.authMode === "PAT"
        ? input.accessToken
          ? encryptSecret(input.accessToken)
          : (existing?.accessTokenEnc ?? null)
        : null,
    enabled: input.enabled ?? existing?.enabled ?? true,
  };

  if (input.authMode === "GITHUB_APP") {
    if (!data.appId || !data.installationId || !data.privateKeyEnc) {
      throw new ServiceError(
        "GitHub App requires App ID, Installation ID, and Private Key",
        400,
      );
    }
  } else if (!data.accessTokenEnc) {
    throw new ServiceError("Personal Access Token is required", 400);
  }

  let saved;
  if (existing) {
    clearInstallationTokenCache(existing.id);
    saved = await prisma.gitHubConnection.update({
      where: { id: existing.id },
      data,
      include: { _count: { select: { repositories: true } } },
    });
  } else {
    saved = await prisma.gitHubConnection.create({
      data: {
        workspaceId: workspace.id,
        ...data,
      },
      include: { _count: { select: { repositories: true } } },
    });
  }

  let verification: { accountLogin: string; accessibleRepoCount: number };
  try {
    verification = await verifyGitHubConnection(saved);
  } catch (error) {
    wrapGitHubError(error, "Could not verify GitHub connection");
  }

  const verified = await prisma.gitHubConnection.update({
    where: { id: saved.id },
    data: {
      accountLogin: verification.accountLogin,
      lastVerifiedAt: new Date(),
    },
    include: { _count: { select: { repositories: true } } },
  });

  await recordActivity({
    actorId: user.id,
    action: "integration.github.upsert",
    targetType: "github_connection",
    targetId: verified.id,
    summary: `Configured GitHub integration (${verified.authMode}) for ${verification.accountLogin || verified.name}`,
  });

  revalidatePath("/admin/settings");
  return {
    connection: serializeConnection(verified),
    accessibleRepoCount: verification.accessibleRepoCount,
  };
}

export async function deleteGitHubConnection(
  user: SessionUser,
  id: string,
): Promise<void> {
  if (!canManageGitIntegrations(user.role)) {
    throw new ServiceError("Only admins can manage GitHub integrations", 403);
  }
  const workspace = await getCurrentWorkspace();
  const existing = await prisma.gitHubConnection.findFirst({
    where: { id, workspaceId: workspace.id },
  });
  if (!existing) {
    throw new ServiceError("GitHub connection not found", 404);
  }
  clearInstallationTokenCache(id);
  await prisma.gitHubConnection.delete({ where: { id } });
  await recordActivity({
    actorId: user.id,
    action: "integration.github.delete",
    targetType: "github_connection",
    targetId: id,
    summary: `Removed GitHub connection ${existing.name}`,
  });
  revalidatePath("/admin/settings");
}

export async function listGitHubConnectionRepos(
  user: SessionUser,
  id: string,
) {
  if (!(await userHasPermissionInAnyProject(user, "git.manage_repos"))) {
    throw new ServiceError("You do not have permission to list GitHub repositories", 403);
  }
  const workspace = await getCurrentWorkspace();
  const connection = await prisma.gitHubConnection.findFirst({
    where: { id, workspaceId: workspace.id },
  });
  if (!connection) {
    throw new ServiceError("GitHub connection not found", 404);
  }
  try {
    return await listAccessibleRepositories(connection);
  } catch (error) {
    wrapGitHubError(error, "Failed to list repositories from GitHub");
  }
}

// ---------------------------------------------------------------------------
// Project Repositories (Admin / PM)
// ---------------------------------------------------------------------------

export async function listProjectRepositories(
  projectId: string,
): Promise<ProjectRepositoryView[]> {
  const workspace = await getCurrentWorkspace();
  const rows = await prisma.projectRepository.findMany({
    where: {
      projectId,
      project: { workspaceId: workspace.id },
    },
    orderBy: [{ isDefault: "desc" }, { fullName: "asc" }],
  });
  return rows.map(serializeRepo);
}

export async function attachProjectRepository(
  user: SessionUser,
  projectId: string,
  input: RepoCreateInput,
): Promise<ProjectRepositoryView> {
  await requireProjectPermission(
    user,
    projectId,
    "git.manage_repos",
    "You do not have permission to manage project repositories",
  );
  const workspace = await getCurrentWorkspace();
  const [project, connection] = await Promise.all([
    prisma.project.findFirst({ where: { id: projectId, workspaceId: workspace.id } }),
    prisma.gitHubConnection.findFirst({
      where: { id: input.connectionId, workspaceId: workspace.id },
    }),
  ]);
  if (!project) throw new ServiceError("Project not found", 404);
  if (!connection) throw new ServiceError("GitHub connection not found", 404);

  const owner = input.owner.trim();
  const name = input.name.trim().replace(/\.git$/i, "");
  const fullName = `${owner}/${name}`;

  const existingCount = await prisma.projectRepository.count({
    where: { projectId },
  });
  const shouldBeDefault = input.isDefault ?? existingCount === 0;

  const created = await prisma.$transaction(async (tx) => {
    if (shouldBeDefault) {
      await tx.projectRepository.updateMany({
        where: { projectId, isDefault: true },
        data: { isDefault: false },
      });
    }
    return tx.projectRepository.upsert({
      where: { projectId_fullName: { projectId, fullName } },
      create: {
        projectId,
        connectionId: connection.id,
        owner,
        name,
        fullName,
        defaultBranch: input.defaultBranch,
        branchTemplate: input.branchTemplate,
        isDefault: shouldBeDefault,
        autoMoveOnBranch: input.autoMoveOnBranch ?? true,
        autoMoveOnPrOpen: input.autoMoveOnPrOpen ?? true,
        autoMoveOnPrMerge: input.autoMoveOnPrMerge ?? true,
        autoLinkPrs: input.autoLinkPrs ?? true,
      },
      update: {
        connectionId: connection.id,
        defaultBranch: input.defaultBranch,
        branchTemplate: input.branchTemplate,
        isDefault: shouldBeDefault,
        ...(input.autoMoveOnBranch !== undefined
          ? { autoMoveOnBranch: input.autoMoveOnBranch }
          : {}),
        ...(input.autoMoveOnPrOpen !== undefined
          ? { autoMoveOnPrOpen: input.autoMoveOnPrOpen }
          : {}),
        ...(input.autoMoveOnPrMerge !== undefined
          ? { autoMoveOnPrMerge: input.autoMoveOnPrMerge }
          : {}),
        ...(input.autoLinkPrs !== undefined
          ? { autoLinkPrs: input.autoLinkPrs }
          : {}),
      },
    });
  });

  await recordActivity({
    actorId: user.id,
    action: "project.repo.attach",
    targetType: "project",
    targetId: projectId,
    summary: `Linked repository ${fullName} to ${project.key}`,
  });

  revalidatePath(`/projects/${projectId}`);
  return serializeRepo(created);
}

export async function updateProjectRepository(
  user: SessionUser,
  projectId: string,
  repoId: string,
  input: RepoUpdateInput,
): Promise<ProjectRepositoryView> {
  await requireProjectPermission(
    user,
    projectId,
    "git.manage_repos",
    "You do not have permission to manage project repositories",
  );
  const workspace = await getCurrentWorkspace();
  const existing = await prisma.projectRepository.findFirst({
    where: { id: repoId, projectId, project: { workspaceId: workspace.id } },
  });
  if (!existing) throw new ServiceError("Repository not found", 404);

  const updated = await prisma.$transaction(async (tx) => {
    if (input.isDefault) {
      await tx.projectRepository.updateMany({
        where: { projectId, isDefault: true, id: { not: repoId } },
        data: { isDefault: false },
      });
    }
    return tx.projectRepository.update({
      where: { id: repoId },
      data: {
        ...(input.defaultBranch !== undefined
          ? { defaultBranch: input.defaultBranch }
          : {}),
        ...(input.branchTemplate !== undefined
          ? { branchTemplate: input.branchTemplate }
          : {}),
        ...(input.isDefault !== undefined ? { isDefault: input.isDefault } : {}),
        ...(input.autoMoveOnBranch !== undefined
          ? { autoMoveOnBranch: input.autoMoveOnBranch }
          : {}),
        ...(input.autoMoveOnPrOpen !== undefined
          ? { autoMoveOnPrOpen: input.autoMoveOnPrOpen }
          : {}),
        ...(input.autoMoveOnPrMerge !== undefined
          ? { autoMoveOnPrMerge: input.autoMoveOnPrMerge }
          : {}),
        ...(input.autoLinkPrs !== undefined
          ? { autoLinkPrs: input.autoLinkPrs }
          : {}),
      },
    });
  });

  revalidatePath(`/projects/${projectId}`);
  return serializeRepo(updated);
}

export async function detachProjectRepository(
  user: SessionUser,
  projectId: string,
  repoId: string,
): Promise<void> {
  await requireProjectPermission(
    user,
    projectId,
    "git.manage_repos",
    "You do not have permission to manage project repositories",
  );
  const workspace = await getCurrentWorkspace();
  const existing = await prisma.projectRepository.findFirst({
    where: { id: repoId, projectId, project: { workspaceId: workspace.id } },
  });
  if (!existing) throw new ServiceError("Repository not found", 404);

  await prisma.projectRepository.delete({ where: { id: repoId } });
  await recordActivity({
    actorId: user.id,
    action: "project.repo.detach",
    targetType: "project",
    targetId: projectId,
    summary: `Unlinked repository ${existing.fullName}`,
  });
  revalidatePath(`/projects/${projectId}`);
}

// ---------------------------------------------------------------------------
// Automation Helper
// ---------------------------------------------------------------------------

async function applyGitTaskAutomation(input: {
  taskId: string;
  event: GitAutomationEvent;
  repo: {
    autoMoveOnBranch: boolean;
    autoMoveOnPrOpen: boolean;
    autoMoveOnPrMerge: boolean;
  };
  reason: string;
  actorId?: string | null;
}) {
  const task = await prisma.task.findUnique({
    where: { id: input.taskId },
    select: {
      id: true,
      code: true,
      title: true,
      status: true,
      ownerId: true,
      projectId: true,
      sprintId: true,
      gitLinks: { select: { prState: true } },
    },
  });
  if (!task) return null;

  const remainingOpenPrCount = task.gitLinks.filter(
    (link) => link.prState === "OPEN" || link.prState === "DRAFT",
  ).length;

  const nextStatus = deriveAutomationTransition({
    event: input.event,
    currentStatus: task.status as TaskStatus,
    remainingOpenPrCount,
    autoMoveOnBranch: input.repo.autoMoveOnBranch,
    autoMoveOnPrOpen: input.repo.autoMoveOnPrOpen,
    autoMoveOnPrMerge: input.repo.autoMoveOnPrMerge,
  });

  if (!nextStatus) return null;

  await prisma.task.update({
    where: { id: task.id },
    data: { status: nextStatus },
  });

  const actorForLog = input.actorId ?? task.ownerId;
  if (actorForLog) {
    await recordActivity({
      actorId: actorForLog,
      action: `task.git.${input.event}`,
      targetType: "task",
      targetId: task.id,
      summary: `${task.code}: ${task.status} → ${nextStatus} (${input.reason})`,
    });
  }

  if (nextStatus === "DEPLOY_UAT_PENDING" && task.ownerId) {
    await createNotification({
      userId: task.ownerId,
      taskId: task.id,
      type: "TASK_PR_MERGED",
      title: "PR merged — deploy UAT pending",
      body: `All linked PRs for ${task.code} have merged. Deploy UAT and send to QA when ready.`,
    });
  }

  revalidateTaskAndBoard(task.projectId, task.sprintId, task.id);
  return nextStatus;
}

// ---------------------------------------------------------------------------
// Task Git Operations
// ---------------------------------------------------------------------------

export async function listTaskGitLinks(
  taskId: string,
): Promise<TaskGitLinkView[]> {
  const workspace = await getCurrentWorkspace();
  const rows = await prisma.taskGitLink.findMany({
    where: {
      taskId,
      task: { project: { workspaceId: workspace.id } },
    },
    orderBy: { createdAt: "desc" },
    select: gitLinkSelect,
  });
  return rows.map(serializeGitLink);
}

export async function createTaskBranch(
  user: SessionUser,
  taskId: string,
  input: BranchCreateInput,
): Promise<{ link: TaskGitLinkView; autoTransitionedTo: TaskStatus | null }> {
  const workspace = await getCurrentWorkspace();
  const task = await prisma.task.findFirst({
    where: { id: taskId, project: { workspaceId: workspace.id } },
    include: {
      backlogItem: { select: { kind: true, code: true, title: true } },
    },
  });
  if (!task) throw new ServiceError("Task not found", 404);
  const access = await getProjectAccess(user, task.projectId);
  if (!canManageTaskGitWithIam(access, task.ownerId, user.id)) {
    throw new ServiceError("You cannot create branches for this task", 403);
  }

  const repo = await prisma.projectRepository.findFirst({
    where: { id: input.repositoryId, projectId: task.projectId },
    include: { connection: true },
  });
  if (!repo) {
    throw new ServiceError("Repository is not linked to this project", 404);
  }

  const baseBranch = input.baseBranch?.trim() || repo.defaultBranch;
  const branchName =
    input.branchName?.trim() ||
    buildBranchName(repo.branchTemplate, {
      code: task.code,
      title: task.backlogItem.title || task.title,
      backlogKind: task.backlogItem.kind,
    });

  let createdBranch;
  try {
    createdBranch = await createGitHubBranch(repo.connection, {
      owner: repo.owner,
      repo: repo.name,
      branchName,
      baseBranch,
    });
  } catch (error) {
    wrapGitHubError(error, "Failed to create GitHub branch");
  }

  const linkRow = await prisma.taskGitLink.upsert({
    where: {
      taskId_repositoryId_branchName: {
        taskId: task.id,
        repositoryId: repo.id,
        branchName: createdBranch.branchName,
      },
    },
    create: {
      taskId: task.id,
      repositoryId: repo.id,
      branchName: createdBranch.branchName,
      baseBranch,
      branchUrl: createdBranch.branchUrl,
      headSha: createdBranch.sha,
      createdById: user.id,
      lastSyncedAt: new Date(),
    },
    update: {
      baseBranch,
      branchUrl: createdBranch.branchUrl,
      branchDeleted: false,
      headSha: createdBranch.sha,
      lastSyncedAt: new Date(),
    },
    select: gitLinkSelect,
  });

  const autoTransitionedTo = await applyGitTaskAutomation({
    taskId: task.id,
    event: "branch_created",
    repo,
    reason: `branch ${createdBranch.branchName} created on ${repo.fullName}`,
    actorId: user.id,
  });

  await recordActivity({
    actorId: user.id,
    action: "task.git.branch_create",
    targetType: "task",
    targetId: task.id,
    summary: `Created branch ${createdBranch.branchName} in ${repo.fullName}`,
  });

  revalidateTaskAndBoard(task.projectId, task.sprintId, task.id);
  return { link: serializeGitLink(linkRow), autoTransitionedTo };
}

export async function createOrLinkTaskPr(
  user: SessionUser,
  taskId: string,
  input: PrCreateInput,
): Promise<{ link: TaskGitLinkView; autoTransitionedTo: TaskStatus | null }> {
  const workspace = await getCurrentWorkspace();
  const task = await prisma.task.findFirst({
    where: { id: taskId, project: { workspaceId: workspace.id } },
    include: {
      backlogItem: { select: { kind: true, code: true, title: true } },
    },
  });
  if (!task) throw new ServiceError("Task not found", 404);
  const access = await getProjectAccess(user, task.projectId);
  if (!canManageTaskGitWithIam(access, task.ownerId, user.id)) {
    throw new ServiceError("You cannot manage pull requests for this task", 403);
  }

  let repo;
  let snapshot;
  let event: GitAutomationEvent = "pr_opened";

  if (input.mode === "create") {
    repo = await prisma.projectRepository.findFirst({
      where: { id: input.repositoryId, projectId: task.projectId },
      include: { connection: true },
    });
    if (!repo) {
      throw new ServiceError("Repository is not linked to this project", 404);
    }
    const baseBranch = input.baseBranch?.trim() || repo.defaultBranch;
    const title =
      input.title?.trim() ||
      `[${task.code}] ${task.backlogItem.title || task.title}`;
    const body =
      input.body?.trim() ||
      `Relay Task: \`${task.code}\`\nBacklog Item: \`${task.backlogItem.code}\` — ${task.backlogItem.title}`;

    try {
      snapshot = await createGitHubPullRequest(repo.connection, {
        owner: repo.owner,
        repo: repo.name,
        title,
        body,
        head: input.headBranch,
        base: baseBranch,
        draft: input.draft,
      });
    } catch (error) {
      wrapGitHubError(error, "Failed to open pull request on GitHub");
    }
  } else {
    let targetPrNumber = input.prNumber ?? null;
    if (input.prUrl) {
      const parsed = parseGitHubPrUrl(input.prUrl);
      if (!parsed) {
        throw new ServiceError("Invalid GitHub pull request URL", 400);
      }
      targetPrNumber = parsed.prNumber;
      const fullName = `${parsed.owner}/${parsed.repo}`;
      repo = await prisma.projectRepository.findFirst({
        where: {
          projectId: task.projectId,
          fullName: { equals: fullName, mode: "insensitive" },
        },
        include: { connection: true },
      });
      if (!repo) {
        throw new ServiceError(
          `Repository ${fullName} is not linked to this project`,
          404,
        );
      }
    } else if (input.repositoryId && targetPrNumber) {
      repo = await prisma.projectRepository.findFirst({
        where: { id: input.repositoryId, projectId: task.projectId },
        include: { connection: true },
      });
      if (!repo) {
        throw new ServiceError("Repository is not linked to this project", 404);
      }
    } else {
      throw new ServiceError("Provide a PR URL or repository + PR number", 400);
    }

    try {
      snapshot = await getPullRequestSnapshot(repo.connection, {
        owner: repo.owner,
        repo: repo.name,
        prNumber: targetPrNumber,
      });
    } catch (error) {
      wrapGitHubError(error, "Failed to load pull request from GitHub");
    }
  }

  if (snapshot.prState === "MERGED") {
    event = "pr_merged";
  }

  const linkRow = await prisma.taskGitLink.upsert({
    where: {
      taskId_repositoryId_branchName: {
        taskId: task.id,
        repositoryId: repo.id,
        branchName: snapshot.branchName,
      },
    },
    create: {
      taskId: task.id,
      repositoryId: repo.id,
      branchName: snapshot.branchName,
      baseBranch: snapshot.baseBranch,
      branchUrl: `https://github.com/${repo.fullName}/tree/${snapshot.branchName}`,
      prNumber: snapshot.prNumber,
      prTitle: snapshot.prTitle,
      prUrl: snapshot.prUrl,
      prState: snapshot.prState,
      reviewState: snapshot.reviewState,
      ciState: snapshot.ciState,
      ciSummary: snapshot.ciSummary,
      headSha: snapshot.headSha,
      mergedAt: snapshot.mergedAt,
      mergedBy: snapshot.mergedBy,
      lastSyncedAt: new Date(),
      createdById: user.id,
    },
    update: {
      baseBranch: snapshot.baseBranch,
      prNumber: snapshot.prNumber,
      prTitle: snapshot.prTitle,
      prUrl: snapshot.prUrl,
      prState: snapshot.prState,
      reviewState: snapshot.reviewState,
      ciState: snapshot.ciState,
      ciSummary: snapshot.ciSummary,
      headSha: snapshot.headSha,
      mergedAt: snapshot.mergedAt,
      mergedBy: snapshot.mergedBy,
      lastSyncedAt: new Date(),
    },
    select: gitLinkSelect,
  });

  const autoTransitionedTo = await applyGitTaskAutomation({
    taskId: task.id,
    event,
    repo,
    reason: `PR #${snapshot.prNumber} ${snapshot.prState.toLowerCase()} in ${repo.fullName}`,
    actorId: user.id,
  });

  revalidateTaskAndBoard(task.projectId, task.sprintId, task.id);
  return { link: serializeGitLink(linkRow), autoTransitionedTo };
}

export async function unlinkTaskGitLink(
  user: SessionUser,
  taskId: string,
  linkId: string,
): Promise<void> {
  const workspace = await getCurrentWorkspace();
  const task = await prisma.task.findFirst({
    where: { id: taskId, project: { workspaceId: workspace.id } },
  });
  if (!task) throw new ServiceError("Task not found", 404);
  const access = await getProjectAccess(user, task.projectId);
  if (!canManageTaskGitWithIam(access, task.ownerId, user.id)) {
    throw new ServiceError("You cannot unlink Git items from this task", 403);
  }
  const existing = await prisma.taskGitLink.findFirst({
    where: { id: linkId, taskId },
  });
  if (!existing) throw new ServiceError("Git link not found", 404);

  await prisma.taskGitLink.delete({ where: { id: linkId } });
  revalidateTaskAndBoard(task.projectId, task.sprintId, task.id);
}

export async function syncTaskGitLinks(
  user: SessionUser,
  taskId: string,
): Promise<{ links: TaskGitLinkView[]; autoTransitionedTo: TaskStatus | null }> {
  const workspace = await getCurrentWorkspace();
  const task = await prisma.task.findFirst({
    where: { id: taskId, project: { workspaceId: workspace.id } },
    include: {
      gitLinks: {
        include: {
          repository: { include: { connection: true } },
        },
      },
    },
  });
  if (!task) throw new ServiceError("Task not found", 404);
  await requireProjectPermission(
    user,
    task.projectId,
    "git.sync_task",
    "You do not have permission to sync Git status",
  );

  let autoTransitionedTo: TaskStatus | null = null;
  let mergedRepo: {
    autoMoveOnBranch: boolean;
    autoMoveOnPrOpen: boolean;
    autoMoveOnPrMerge: boolean;
  } | null = null;

  for (const link of task.gitLinks) {
    const repo = link.repository;
    try {
      const snapshot = link.prNumber
        ? await getPullRequestSnapshot(repo.connection, {
            owner: repo.owner,
            repo: repo.name,
            prNumber: link.prNumber,
          })
        : await findPullRequestForBranch(repo.connection, {
            owner: repo.owner,
            repo: repo.name,
            headBranch: link.branchName,
          });

      if (!snapshot) {
        await prisma.taskGitLink.update({
          where: { id: link.id },
          data: { lastSyncedAt: new Date() },
        });
        continue;
      }

      const wasMerged = link.prState === "MERGED";
      await prisma.taskGitLink.update({
        where: { id: link.id },
        data: {
          baseBranch: snapshot.baseBranch,
          prNumber: snapshot.prNumber,
          prTitle: snapshot.prTitle,
          prUrl: snapshot.prUrl,
          prState: snapshot.prState,
          reviewState: snapshot.reviewState,
          ciState: snapshot.ciState,
          ciSummary: snapshot.ciSummary,
          headSha: snapshot.headSha,
          mergedAt: snapshot.mergedAt,
          mergedBy: snapshot.mergedBy,
          lastSyncedAt: new Date(),
        },
      });

      if (snapshot.prState === "MERGED" && !wasMerged) {
        mergedRepo = repo;
      }
    } catch {
      // Keep syncing remaining links if one repo temporarily errors.
    }
  }

  if (mergedRepo) {
    autoTransitionedTo = await applyGitTaskAutomation({
      taskId: task.id,
      event: "pr_merged",
      repo: mergedRepo,
      reason: "PR merged detected during sync",
      actorId: user.id,
    });
  }

  const refreshed = await listTaskGitLinks(task.id);
  revalidateTaskAndBoard(task.projectId, task.sprintId, task.id);
  return { links: refreshed, autoTransitionedTo };
}

// ---------------------------------------------------------------------------
// GitHub Webhook Processor
// ---------------------------------------------------------------------------

export async function processGitHubWebhook(input: {
  rawBody: string;
  signatureHeader: string | null;
  eventName: string | null;
}): Promise<{ ok: true; event: string; handled: boolean }> {
  const event = (input.eventName ?? "ping").toLowerCase();
  const connections = await prisma.gitHubConnection.findMany({
    where: { enabled: true, webhookSecretEnc: { not: null } },
  });

  const matchedConnection = connections.find((conn) => {
    if (!conn.webhookSecretEnc) return false;
    try {
      const secret = decryptSecret(conn.webhookSecretEnc);
      return verifyGitHubWebhookSignature(
        input.rawBody,
        input.signatureHeader,
        secret,
      );
    } catch {
      return false;
    }
  });

  if (!matchedConnection) {
    throw new ServiceError("Invalid webhook signature", 401);
  }

  if (event === "ping") {
    return { ok: true, event, handled: true };
  }

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(input.rawBody) as Record<string, unknown>;
  } catch {
    throw new ServiceError("Invalid JSON payload", 400);
  }

  const repoPayload = payload.repository as { full_name?: string } | undefined;
  const fullName = repoPayload?.full_name;
  if (!fullName) {
    return { ok: true, event, handled: false };
  }

  const repos = await prisma.projectRepository.findMany({
    where: {
      connectionId: matchedConnection.id,
      fullName: { equals: fullName, mode: "insensitive" },
    },
  });
  if (repos.length === 0) {
    return { ok: true, event, handled: false };
  }

  if (event === "create" && payload.ref_type === "branch") {
    const branchName = String(payload.ref ?? "");
    const codes = extractTaskCodes(branchName);
    for (const repo of repos) {
      if (!repo.autoLinkPrs || codes.length === 0) continue;
      const tasks = await prisma.task.findMany({
        where: { projectId: repo.projectId, code: { in: codes } },
        select: { id: true },
      });
      for (const task of tasks) {
        await prisma.taskGitLink.upsert({
          where: {
            taskId_repositoryId_branchName: {
              taskId: task.id,
              repositoryId: repo.id,
              branchName,
            },
          },
          create: {
            taskId: task.id,
            repositoryId: repo.id,
            branchName,
            baseBranch: repo.defaultBranch,
            branchUrl: `https://github.com/${repo.fullName}/tree/${branchName}`,
            lastSyncedAt: new Date(),
          },
          update: {
            branchDeleted: false,
            lastSyncedAt: new Date(),
          },
        });
        await applyGitTaskAutomation({
          taskId: task.id,
          event: "branch_created",
          repo,
          reason: `branch ${branchName} created on ${repo.fullName}`,
        });
      }
    }
    return { ok: true, event, handled: true };
  }

  if (event === "delete" && payload.ref_type === "branch") {
    const branchName = String(payload.ref ?? "");
    await prisma.taskGitLink.updateMany({
      where: {
        repositoryId: { in: repos.map((r) => r.id) },
        branchName,
      },
      data: { branchDeleted: true, lastSyncedAt: new Date() },
    });
    return { ok: true, event, handled: true };
  }

  if (event === "pull_request") {
    const action = String(payload.action ?? "");
    const pr = payload.pull_request as {
      number?: number;
      title?: string;
      body?: string | null;
      html_url?: string;
      state?: string;
      draft?: boolean;
      merged?: boolean;
      merged_at?: string | null;
      merged_by?: { login?: string } | null;
      head?: { ref?: string; sha?: string };
      base?: { ref?: string };
    };
    if (!pr?.number || !pr.head?.ref) {
      return { ok: true, event, handled: false };
    }
    const prState: GitPrState = pr.merged
      ? "MERGED"
      : pr.state === "closed"
        ? "CLOSED"
        : pr.draft
          ? "DRAFT"
          : "OPEN";
    const codes = extractTaskCodes(
      `${pr.head.ref} ${pr.title ?? ""} ${pr.body ?? ""}`,
    );

    for (const repo of repos) {
      const linkedRows = await prisma.taskGitLink.findMany({
        where: {
          repositoryId: repo.id,
          OR: [{ prNumber: pr.number }, { branchName: pr.head.ref }],
        },
        select: { taskId: true },
      });
      const taskIdSet = new Set(linkedRows.map((row) => row.taskId));

      if (repo.autoLinkPrs && codes.length > 0) {
        const matchedTasks = await prisma.task.findMany({
          where: { projectId: repo.projectId, code: { in: codes } },
          select: { id: true },
        });
        for (const task of matchedTasks) taskIdSet.add(task.id);
      }

      for (const taskId of taskIdSet) {
        const isSynchronize = action === "synchronize";
        await prisma.taskGitLink.upsert({
          where: {
            taskId_repositoryId_branchName: {
              taskId,
              repositoryId: repo.id,
              branchName: pr.head.ref,
            },
          },
          create: {
            taskId,
            repositoryId: repo.id,
            branchName: pr.head.ref,
            baseBranch: pr.base?.ref ?? repo.defaultBranch,
            branchUrl: `https://github.com/${repo.fullName}/tree/${pr.head.ref}`,
            prNumber: pr.number,
            prTitle: pr.title ?? null,
            prUrl: pr.html_url ?? null,
            prState,
            headSha: pr.head.sha ?? null,
            ciState: isSynchronize ? "PENDING" : "NONE",
            mergedAt: pr.merged_at ? new Date(pr.merged_at) : null,
            mergedBy: pr.merged_by?.login ?? null,
            lastSyncedAt: new Date(),
          },
          update: {
            baseBranch: pr.base?.ref ?? repo.defaultBranch,
            prNumber: pr.number,
            prTitle: pr.title ?? null,
            prUrl: pr.html_url ?? null,
            prState,
            headSha: pr.head.sha ?? null,
            ...(isSynchronize ? { ciState: "PENDING", ciSummary: "" } : {}),
            mergedAt: pr.merged_at ? new Date(pr.merged_at) : null,
            mergedBy: pr.merged_by?.login ?? null,
            lastSyncedAt: new Date(),
          },
        });

        if (prState === "MERGED" && action === "closed") {
          await applyGitTaskAutomation({
            taskId,
            event: "pr_merged",
            repo,
            reason: `PR #${pr.number} merged in ${repo.fullName}`,
          });
        } else if (
          (action === "opened" || action === "reopened" || action === "ready_for_review") &&
          (prState === "OPEN" || prState === "DRAFT")
        ) {
          await applyGitTaskAutomation({
            taskId,
            event: "pr_opened",
            repo,
            reason: `PR #${pr.number} opened in ${repo.fullName}`,
          });
        }
      }
    }
    return { ok: true, event, handled: true };
  }

  if (event === "pull_request_review") {
    const pr = payload.pull_request as { number?: number } | undefined;
    const review = payload.review as { state?: string } | undefined;
    if (!pr?.number || !review?.state) {
      return { ok: true, event, handled: false };
    }
    const upper = review.state.toUpperCase();
    // Ignore COMMENTED reviews so they do not overwrite an existing APPROVED / CHANGES_REQUESTED state.
    if (upper === "COMMENTED") {
      return { ok: true, event, handled: true };
    }

    const links = await prisma.taskGitLink.findMany({
      where: {
        repositoryId: { in: repos.map((r) => r.id) },
        prNumber: pr.number,
      },
      select: {
        id: true,
        taskId: true,
        repository: { select: { owner: true, name: true } },
        task: { select: { projectId: true, sprintId: true } },
      },
    });
    if (links.length > 0) {
      let reviewState: GitReviewState =
        upper === "APPROVED"
          ? "APPROVED"
          : upper === "CHANGES_REQUESTED"
            ? "CHANGES_REQUESTED"
            : "PENDING";

      const sampleRepo = links[0].repository;
      try {
        const snapshot = await getPullRequestSnapshot(matchedConnection, {
          owner: sampleRepo.owner,
          repo: sampleRepo.name,
          prNumber: pr.number,
        });
        reviewState = snapshot.reviewState;
      } catch {
        // Fallback to single-review state if GitHub API is unreachable.
      }

      await prisma.taskGitLink.updateMany({
        where: { id: { in: links.map((l) => l.id) } },
        data: { reviewState, lastSyncedAt: new Date() },
      });
      for (const link of links) {
        revalidateTaskAndBoard(
          link.task.projectId,
          link.task.sprintId,
          link.taskId,
        );
      }
    }
    return { ok: true, event, handled: true };
  }

  if (event === "check_suite" || event === "check_run" || event === "status") {
    const sha =
      event === "status"
        ? String(payload.sha ?? "")
        : event === "check_suite"
          ? String(
              (payload.check_suite as { head_sha?: string } | undefined)
                ?.head_sha ?? "",
            )
          : String(
              (payload.check_run as { head_sha?: string } | undefined)
                ?.head_sha ?? "",
            );
    if (!sha) return { ok: true, event, handled: false };

    let ciState: GitCiState = "PENDING";
    let ciSummary = "";

    if (event === "status") {
      const result = deriveCiState({
        checkRuns: [],
        commitStatusState: String(payload.state ?? ""),
        commitStatusCount: 1,
      });
      ciState = result.ciState;
      ciSummary = result.ciSummary;
    } else if (event === "check_suite") {
      const suite = payload.check_suite as {
        status?: string;
        conclusion?: string | null;
      };
      const result = deriveCiState({
        checkRuns: [
          { status: suite.status ?? "queued", conclusion: suite.conclusion ?? null },
        ],
      });
      ciState = result.ciState;
      ciSummary = result.ciSummary;
    } else {
      const run = payload.check_run as {
        status?: string;
        conclusion?: string | null;
      };
      const result = deriveCiState({
        checkRuns: [
          { status: run.status ?? "queued", conclusion: run.conclusion ?? null },
        ],
      });
      ciState = result.ciState;
      ciSummary = result.ciSummary;
    }

    const links = await prisma.taskGitLink.findMany({
      where: {
        repositoryId: { in: repos.map((r) => r.id) },
        headSha: sha,
      },
      select: {
        id: true,
        taskId: true,
        prNumber: true,
        repository: { select: { owner: true, name: true } },
        task: { select: { projectId: true, sprintId: true } },
      },
    });
    if (links.length > 0) {
      const prLink = links.find((l) => l.prNumber != null);
      if (prLink?.prNumber) {
        try {
          const snapshot = await getPullRequestSnapshot(matchedConnection, {
            owner: prLink.repository.owner,
            repo: prLink.repository.name,
            prNumber: prLink.prNumber,
          });
          ciState = snapshot.ciState;
          ciSummary = snapshot.ciSummary;
        } catch {
          // Fallback to single check/status payload if GitHub API is unreachable.
        }
      }
      await prisma.taskGitLink.updateMany({
        where: { id: { in: links.map((l) => l.id) } },
        data: { ciState, ciSummary, lastSyncedAt: new Date() },
      });
      for (const link of links) {
        revalidateTaskAndBoard(
          link.task.projectId,
          link.task.sprintId,
          link.taskId,
        );
      }
    }
    return { ok: true, event, handled: true };
  }

  return { ok: true, event, handled: false };
}
