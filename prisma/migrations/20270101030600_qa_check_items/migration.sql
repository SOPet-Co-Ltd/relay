-- CreateEnum
CREATE TYPE "QaCheckStatus" AS ENUM ('PENDING', 'EVALUATING', 'PASSED', 'FAILED');

-- CreateTable
CREATE TABLE "QaCheckItem" (
    "id" TEXT NOT NULL,
    "qaTaskId" TEXT NOT NULL,
    "devTaskId" TEXT NOT NULL,
    "status" "QaCheckStatus" NOT NULL DEFAULT 'PENDING',
    "note" TEXT NOT NULL DEFAULT '',
    "reviewedAt" TIMESTAMP(3),
    "reviewedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "QaCheckItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "QaCheckItem_qaTaskId_status_idx" ON "QaCheckItem"("qaTaskId", "status");

-- CreateIndex
CREATE INDEX "QaCheckItem_devTaskId_idx" ON "QaCheckItem"("devTaskId");

-- CreateIndex
CREATE UNIQUE INDEX "QaCheckItem_qaTaskId_devTaskId_key" ON "QaCheckItem"("qaTaskId", "devTaskId");

-- AddForeignKey
ALTER TABLE "QaCheckItem" ADD CONSTRAINT "QaCheckItem_qaTaskId_fkey" FOREIGN KEY ("qaTaskId") REFERENCES "Task"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QaCheckItem" ADD CONSTRAINT "QaCheckItem_devTaskId_fkey" FOREIGN KEY ("devTaskId") REFERENCES "Task"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QaCheckItem" ADD CONSTRAINT "QaCheckItem_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
