-- CreateTable
CREATE TABLE "_PhaseToSprint" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL,

    CONSTRAINT "_PhaseToSprint_AB_pkey" PRIMARY KEY ("A","B")
);

-- CreateIndex
CREATE INDEX "_PhaseToSprint_B_index" ON "_PhaseToSprint"("B");

-- AddForeignKey
ALTER TABLE "_PhaseToSprint" ADD CONSTRAINT "_PhaseToSprint_A_fkey" FOREIGN KEY ("A") REFERENCES "Phase"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_PhaseToSprint" ADD CONSTRAINT "_PhaseToSprint_B_fkey" FOREIGN KEY ("B") REFERENCES "Sprint"("id") ON DELETE CASCADE ON UPDATE CASCADE;
