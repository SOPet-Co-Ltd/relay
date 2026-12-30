/*
  Warnings:

  - You are about to drop the column `backlogItemId` on the `FunctionalRequirement` table. All the data in the column will be lost.

*/
-- DropForeignKey
ALTER TABLE "FunctionalRequirement" DROP CONSTRAINT "FunctionalRequirement_backlogItemId_fkey";

-- DropIndex
DROP INDEX "FunctionalRequirement_backlogItemId_idx";

-- AlterTable
ALTER TABLE "BacklogItem" ADD COLUMN     "functionalRequirementId" TEXT;

-- Backfill existing PBI -> FR links into the new parent column before dropping backlogItemId.
-- If a PBI had multiple FR rows pointing at it, keep the earliest FR (lowest seq) on the PBI.
UPDATE "BacklogItem" AS b
SET "functionalRequirementId" = picked.fr_id
FROM (
  SELECT DISTINCT ON ("backlogItemId")
    "backlogItemId" AS backlog_item_id,
    "id" AS fr_id
  FROM "FunctionalRequirement"
  WHERE "backlogItemId" IS NOT NULL
  ORDER BY "backlogItemId", "seq" ASC, "createdAt" ASC
) AS picked
WHERE b."id" = picked.backlog_item_id;

-- AlterTable
ALTER TABLE "FunctionalRequirement" DROP COLUMN "backlogItemId";

-- CreateIndex
CREATE INDEX "BacklogItem_functionalRequirementId_idx" ON "BacklogItem"("functionalRequirementId");

-- AddForeignKey
ALTER TABLE "BacklogItem" ADD CONSTRAINT "BacklogItem_functionalRequirementId_fkey" FOREIGN KEY ("functionalRequirementId") REFERENCES "FunctionalRequirement"("id") ON DELETE SET NULL ON UPDATE CASCADE;
