-- AlterTable
ALTER TABLE "PersonalEffortLog" ADD COLUMN     "taskId" TEXT;

-- CreateIndex
CREATE INDEX "PersonalEffortLog_taskId_workedOn_idx" ON "PersonalEffortLog"("taskId", "workedOn");

-- AddForeignKey
ALTER TABLE "PersonalEffortLog" ADD CONSTRAINT "PersonalEffortLog_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE SET NULL ON UPDATE CASCADE;
