import { summarizeBacklogTaskEffort } from "@/lib/backlog-effort";

export type PhaseSprintRef = {
  id: string;
  number: number;
  name: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  state: string;
};

export type PhaseTaskRef = {
  id: string;
  code: string;
  title: string;
  status: string;
  kind: string;
  effort: number | null;
  developerEffort: number | null;
  qaEffort: number | null;
  sprint: PhaseSprintRef | null;
};

export type PhaseBacklogItemRef = {
  id: string;
  code: string;
  title: string;
  kind: string;
  status: string;
  storyPoints: number | null;
  effortEstimate: number | null;
  sprint: PhaseSprintRef | null;
  sprintCompleted: PhaseSprintRef | null;
  tasks: PhaseTaskRef[];
};

export type PhaseRequirementRef = {
  id: string;
  funcReqId: string;
  pageModule: string;
  title: string;
  workItemType: string;
  backlogItems: PhaseBacklogItemRef[];
};

export type PhaseSprintLinkSource = "both" | "derived" | "pinned";

export type PhaseRollup = {
  frCount: number;
  pbiCount: number;
  taskCount: number;
  doneTaskCount: number;
  storyPoints: number;
  estimatedMinutes: number;
  devMinutes: number;
  qaMinutes: number;
  otherMinutes: number;
  totalMinutes: number;
  totalHours: number;
  linkedSprints: Array<
    PhaseSprintRef & {
      pbiCount: number;
      taskCount: number;
      overrunDays: number | null;
      source: PhaseSprintLinkSource;
    }
  >;
  actualSprintStart: string | null;
  actualSprintEnd: string | null;
  /** Positive = actual sprint ends after planned phase end date (slippage). */
  endDateDiffDays: number | null;
  /** Positive = actual sprint starts before planned phase start date. */
  startDateDiffDays: number | null;
};

const MS_PER_DAY = 86_400_000;

export function calendarDaysDiff(
  fromDate: string,
  toDate: string,
): number | null {
  const a = Date.parse(`${fromDate}T00:00:00Z`);
  const b = Date.parse(`${toDate}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.round((b - a) / MS_PER_DAY);
}

/**
 * Aggregates FRs -> PBIs -> Tasks -> Effort -> Linked Sprints for a Phase.
 * Compares the latest linked Sprint end date against the planned Phase end date.
 */
export function computePhaseRollup(input: {
  startDate: string | null;
  endDate: string | null;
  requirements: ReadonlyArray<PhaseRequirementRef>;
  pinnedSprints?: ReadonlyArray<PhaseSprintRef>;
}): PhaseRollup {
  const pbiById = new Map<string, PhaseBacklogItemRef>();
  const taskById = new Map<string, PhaseTaskRef>();
  const sprintMeta = new Map<
    string,
    {
      sprint: PhaseSprintRef;
      pbiIds: Set<string>;
      taskIds: Set<string>;
      derived: boolean;
      pinned: boolean;
    }
  >();

  const registerSprint = (
    sprint: PhaseSprintRef | null,
    origin: "derived" | "pinned",
  ) => {
    if (!sprint) return null;
    let entry = sprintMeta.get(sprint.id);
    if (!entry) {
      entry = {
        sprint,
        pbiIds: new Set(),
        taskIds: new Set(),
        derived: origin === "derived",
        pinned: origin === "pinned",
      };
      sprintMeta.set(sprint.id, entry);
    } else if (origin === "derived") {
      entry.derived = true;
    } else {
      entry.pinned = true;
    }
    return entry;
  };

  for (const pinned of input.pinnedSprints ?? []) {
    registerSprint(pinned, "pinned");
  }

  for (const fr of input.requirements) {
    for (const pbi of fr.backlogItems) {
      if (!pbiById.has(pbi.id)) {
        pbiById.set(pbi.id, pbi);
      }
      const pbiSprint = registerSprint(pbi.sprint, "derived");
      pbiSprint?.pbiIds.add(pbi.id);
      const completedSprint = registerSprint(pbi.sprintCompleted, "derived");
      completedSprint?.pbiIds.add(pbi.id);

      for (const task of pbi.tasks) {
        if (!taskById.has(task.id)) {
          taskById.set(task.id, task);
        }
        const taskSprint = registerSprint(task.sprint, "derived");
        if (taskSprint) {
          taskSprint.taskIds.add(task.id);
          taskSprint.pbiIds.add(pbi.id);
        }
      }
    }
  }

  const uniquePbis = [...pbiById.values()];
  const uniqueTasks = [...taskById.values()];
  const effort = summarizeBacklogTaskEffort(uniqueTasks);
  const activeTasks = uniqueTasks.filter((t) => t.status !== "CANCELLED");
  const doneTaskCount = activeTasks.filter((t) => t.status === "DONE").length;

  let storyPoints = 0;
  let estimatedMinutes = 0;
  for (const pbi of uniquePbis) {
    if (pbi.storyPoints != null && pbi.storyPoints > 0) {
      storyPoints += pbi.storyPoints;
    }
    if (pbi.effortEstimate != null && pbi.effortEstimate > 0) {
      estimatedMinutes += pbi.effortEstimate;
    }
  }

  const linkedSprints = [...sprintMeta.values()]
    .sort((a, b) => {
      const dateCmp = a.sprint.startDate.localeCompare(b.sprint.startDate);
      if (dateCmp !== 0) return dateCmp;
      return a.sprint.number - b.sprint.number;
    })
    .map(({ sprint, pbiIds, taskIds, derived, pinned }) => ({
      ...sprint,
      pbiCount: pbiIds.size,
      taskCount: taskIds.size,
      overrunDays: input.endDate
        ? calendarDaysDiff(input.endDate, sprint.endDate)
        : null,
      source:
        derived && pinned
          ? ("both" as const)
          : pinned
            ? ("pinned" as const)
            : ("derived" as const),
    }));

  let actualSprintStart: string | null = null;
  let actualSprintEnd: string | null = null;
  for (const s of linkedSprints) {
    if (!actualSprintStart || s.startDate < actualSprintStart) {
      actualSprintStart = s.startDate;
    }
    if (!actualSprintEnd || s.endDate > actualSprintEnd) {
      actualSprintEnd = s.endDate;
    }
  }

  const endDateDiffDays =
    input.endDate && actualSprintEnd
      ? calendarDaysDiff(input.endDate, actualSprintEnd)
      : null;

  const startDateDiffDays =
    input.startDate && actualSprintStart
      ? calendarDaysDiff(actualSprintStart, input.startDate)
      : null;

  return {
    frCount: input.requirements.length,
    pbiCount: uniquePbis.length,
    taskCount: activeTasks.length,
    doneTaskCount,
    storyPoints,
    estimatedMinutes,
    devMinutes: effort.devMinutes,
    qaMinutes: effort.qaMinutes,
    otherMinutes: effort.otherMinutes,
    totalMinutes: effort.totalMinutes,
    totalHours: effort.totalHours,
    linkedSprints,
    actualSprintStart,
    actualSprintEnd,
    endDateDiffDays,
    startDateDiffDays,
  };
}

export type TimelineBounds = {
  minDate: string;
  maxDate: string;
  totalDays: number;
};

/**
 * Computes percentage position & width for a [startDate, endDate] bar within TimelineBounds.
 */
export function timelineBarGeometry(
  startDate: string,
  endDate: string,
  bounds: TimelineBounds,
): { leftPct: number; widthPct: number } {
  const safeTotal = Math.max(1, bounds.totalDays);
  const startOffset = calendarDaysDiff(bounds.minDate, startDate) ?? 0;
  const duration = Math.max(1, (calendarDaysDiff(startDate, endDate) ?? 0) + 1);
  const leftPct = Math.max(0, Math.min(100, (startOffset / safeTotal) * 100));
  const widthPct = Math.max(
    1.5,
    Math.min(100 - leftPct, (duration / safeTotal) * 100),
  );
  return { leftPct, widthPct };
}

export function computePhaseTimelineBounds(
  phases: ReadonlyArray<{
    startDate: string | null;
    endDate: string | null;
    rollup: Pick<PhaseRollup, "linkedSprints">;
  }>,
): TimelineBounds | null {
  let minDate: string | null = null;
  let maxDate: string | null = null;

  const include = (d: string | null) => {
    if (!d) return;
    if (!minDate || d < minDate) minDate = d;
    if (!maxDate || d > maxDate) maxDate = d;
  };

  for (const phase of phases) {
    include(phase.startDate);
    include(phase.endDate);
    for (const s of phase.rollup.linkedSprints) {
      include(s.startDate);
      include(s.endDate);
    }
  }

  if (!minDate || !maxDate) return null;
  const totalDays = Math.max(1, (calendarDaysDiff(minDate, maxDate) ?? 0) + 1);
  return { minDate, maxDate, totalDays };
}

export function formatPhaseHours(minutes: number): string {
  if (minutes <= 0) return "0h";
  const hours = minutes / 60;
  if (Number.isInteger(hours)) return `${hours}h`;
  return `${hours.toFixed(1)}h`;
}
