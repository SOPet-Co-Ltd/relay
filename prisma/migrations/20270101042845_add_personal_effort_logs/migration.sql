-- CreateEnum
CREATE TYPE "PersonalEffortCategory" AS ENUM ('RESEARCH', 'DEPLOYMENT', 'MEETING', 'REVIEW', 'SUPPORT', 'ADMIN', 'OTHER');

-- CreateTable
CREATE TABLE "PersonalEffortLog" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "projectId" TEXT,
    "title" TEXT NOT NULL,
    "category" "PersonalEffortCategory" NOT NULL DEFAULT 'OTHER',
    "effortMinutes" INTEGER NOT NULL,
    "workedOn" DATE NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PersonalEffortLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PersonalEffortLog_workspaceId_workedOn_idx" ON "PersonalEffortLog"("workspaceId", "workedOn");

-- CreateIndex
CREATE INDEX "PersonalEffortLog_userId_workedOn_idx" ON "PersonalEffortLog"("userId", "workedOn");

-- CreateIndex
CREATE INDEX "PersonalEffortLog_projectId_workedOn_idx" ON "PersonalEffortLog"("projectId", "workedOn");

-- CreateIndex
CREATE INDEX "PersonalEffortLog_workspaceId_userId_workedOn_idx" ON "PersonalEffortLog"("workspaceId", "userId", "workedOn");

-- AddForeignKey
ALTER TABLE "PersonalEffortLog" ADD CONSTRAINT "PersonalEffortLog_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PersonalEffortLog" ADD CONSTRAINT "PersonalEffortLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PersonalEffortLog" ADD CONSTRAINT "PersonalEffortLog_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;
