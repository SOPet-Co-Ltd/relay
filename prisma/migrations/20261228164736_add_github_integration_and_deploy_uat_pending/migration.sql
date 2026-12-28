-- CreateEnum
CREATE TYPE "GitAuthMode" AS ENUM ('GITHUB_APP', 'PAT');

-- CreateEnum
CREATE TYPE "GitPrState" AS ENUM ('NONE', 'DRAFT', 'OPEN', 'MERGED', 'CLOSED');

-- CreateEnum
CREATE TYPE "GitReviewState" AS ENUM ('NONE', 'PENDING', 'APPROVED', 'CHANGES_REQUESTED');

-- CreateEnum
CREATE TYPE "GitCiState" AS ENUM ('NONE', 'PENDING', 'SUCCESS', 'FAILURE');

-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'TASK_PR_MERGED';

-- AlterEnum
ALTER TYPE "TaskStatus" ADD VALUE 'DEPLOY_UAT_PENDING';

-- CreateTable
CREATE TABLE "GitHubConnection" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT 'GitHub',
    "authMode" "GitAuthMode" NOT NULL DEFAULT 'GITHUB_APP',
    "appId" TEXT,
    "installationId" TEXT,
    "appSlug" TEXT,
    "accountLogin" TEXT NOT NULL DEFAULT '',
    "privateKeyEnc" TEXT,
    "webhookSecretEnc" TEXT,
    "accessTokenEnc" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "lastVerifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GitHubConnection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectRepository" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "connectionId" TEXT NOT NULL,
    "owner" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "defaultBranch" TEXT NOT NULL DEFAULT 'main',
    "branchTemplate" TEXT NOT NULL DEFAULT '{type}/{code}-{slug}',
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "autoMoveOnBranch" BOOLEAN NOT NULL DEFAULT true,
    "autoMoveOnPrOpen" BOOLEAN NOT NULL DEFAULT true,
    "autoMoveOnPrMerge" BOOLEAN NOT NULL DEFAULT true,
    "autoLinkPrs" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProjectRepository_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TaskGitLink" (
    "id" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "repositoryId" TEXT NOT NULL,
    "branchName" TEXT NOT NULL,
    "baseBranch" TEXT NOT NULL DEFAULT 'main',
    "branchUrl" TEXT,
    "branchDeleted" BOOLEAN NOT NULL DEFAULT false,
    "prNumber" INTEGER,
    "prTitle" TEXT,
    "prUrl" TEXT,
    "prState" "GitPrState" NOT NULL DEFAULT 'NONE',
    "reviewState" "GitReviewState" NOT NULL DEFAULT 'NONE',
    "ciState" "GitCiState" NOT NULL DEFAULT 'NONE',
    "ciSummary" TEXT NOT NULL DEFAULT '',
    "headSha" TEXT,
    "mergedAt" TIMESTAMP(3),
    "mergedBy" TEXT,
    "lastSyncedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TaskGitLink_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "GitHubConnection_workspaceId_idx" ON "GitHubConnection"("workspaceId");

-- CreateIndex
CREATE INDEX "ProjectRepository_projectId_idx" ON "ProjectRepository"("projectId");

-- CreateIndex
CREATE INDEX "ProjectRepository_fullName_idx" ON "ProjectRepository"("fullName");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectRepository_projectId_fullName_key" ON "ProjectRepository"("projectId", "fullName");

-- CreateIndex
CREATE INDEX "TaskGitLink_taskId_idx" ON "TaskGitLink"("taskId");

-- CreateIndex
CREATE INDEX "TaskGitLink_repositoryId_prNumber_idx" ON "TaskGitLink"("repositoryId", "prNumber");

-- CreateIndex
CREATE INDEX "TaskGitLink_repositoryId_branchName_idx" ON "TaskGitLink"("repositoryId", "branchName");

-- CreateIndex
CREATE INDEX "TaskGitLink_repositoryId_headSha_idx" ON "TaskGitLink"("repositoryId", "headSha");

-- CreateIndex
CREATE UNIQUE INDEX "TaskGitLink_taskId_repositoryId_branchName_key" ON "TaskGitLink"("taskId", "repositoryId", "branchName");

-- AddForeignKey
ALTER TABLE "GitHubConnection" ADD CONSTRAINT "GitHubConnection_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectRepository" ADD CONSTRAINT "ProjectRepository_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectRepository" ADD CONSTRAINT "ProjectRepository_connectionId_fkey" FOREIGN KEY ("connectionId") REFERENCES "GitHubConnection"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskGitLink" ADD CONSTRAINT "TaskGitLink_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskGitLink" ADD CONSTRAINT "TaskGitLink_repositoryId_fkey" FOREIGN KEY ("repositoryId") REFERENCES "ProjectRepository"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskGitLink" ADD CONSTRAINT "TaskGitLink_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
