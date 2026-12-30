-- AlterTable
ALTER TABLE "ProjectMember" ADD COLUMN     "iamRoleId" TEXT,
ADD COLUMN     "permissions" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "useCustomPermissions" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "IamRole" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "builtInKey" "Role",
    "baseRole" "Role" NOT NULL DEFAULT 'DEVELOPER',
    "permissions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IamRole_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "IamRole_workspaceId_idx" ON "IamRole"("workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "IamRole_workspaceId_slug_key" ON "IamRole"("workspaceId", "slug");

-- CreateIndex
CREATE UNIQUE INDEX "IamRole_workspaceId_builtInKey_key" ON "IamRole"("workspaceId", "builtInKey");

-- CreateIndex
CREATE INDEX "ProjectMember_iamRoleId_idx" ON "ProjectMember"("iamRoleId");

-- AddForeignKey
ALTER TABLE "IamRole" ADD CONSTRAINT "IamRole_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectMember" ADD CONSTRAINT "ProjectMember_iamRoleId_fkey" FOREIGN KEY ("iamRoleId") REFERENCES "IamRole"("id") ON DELETE SET NULL ON UPDATE CASCADE;
