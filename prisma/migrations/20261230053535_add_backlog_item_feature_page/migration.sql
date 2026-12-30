-- AlterTable
ALTER TABLE "BacklogItem" ADD COLUMN     "feature" TEXT,
ADD COLUMN     "page" TEXT;

-- CreateIndex
CREATE INDEX "BacklogItem_projectId_feature_page_idx" ON "BacklogItem"("projectId", "feature", "page");
