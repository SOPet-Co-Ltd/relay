import { effortMinutesToHours } from "@/lib/ticket-workflow";

export type BacklogEffortTaskLike = {
  status?: string | null;
  effort?: number | null;
  developerEffort?: number | null;
  qaEffort?: number | null;
};

export type BacklogEffortSummary = {
  devMinutes: number;
  qaMinutes: number;
  otherMinutes: number;
  totalMinutes: number;
  totalHours: number;
  loggedTaskCount: number;
};

export function taskEffortBreakdown(task: BacklogEffortTaskLike): {
  devMinutes: number;
  qaMinutes: number;
  otherMinutes: number;
  totalMinutes: number;
} {
  const hasSplit = task.developerEffort != null || task.qaEffort != null;
  if (hasSplit) {
    const devMinutes = Math.max(0, task.developerEffort ?? 0);
    const qaMinutes = Math.max(0, task.qaEffort ?? 0);
    return {
      devMinutes,
      qaMinutes,
      otherMinutes: 0,
      totalMinutes: devMinutes + qaMinutes,
    };
  }
  const otherMinutes = Math.max(0, task.effort ?? 0);
  return {
    devMinutes: 0,
    qaMinutes: 0,
    otherMinutes,
    totalMinutes: otherMinutes,
  };
}

/**
 * Summarizes effort stored on a backlog item's child tasks.
 * Backlog items do not store their own manual effort; they only aggregate task effort.
 */
export function summarizeBacklogTaskEffort(
  tasks: ReadonlyArray<BacklogEffortTaskLike>,
): BacklogEffortSummary {
  let devMinutes = 0;
  let qaMinutes = 0;
  let otherMinutes = 0;
  let loggedTaskCount = 0;

  for (const task of tasks) {
    if (task.status === "CANCELLED") continue;
    const part = taskEffortBreakdown(task);
    if (part.totalMinutes > 0) {
      loggedTaskCount += 1;
    }
    devMinutes += part.devMinutes;
    qaMinutes += part.qaMinutes;
    otherMinutes += part.otherMinutes;
  }

  const totalMinutes = devMinutes + qaMinutes + otherMinutes;
  return {
    devMinutes,
    qaMinutes,
    otherMinutes,
    totalMinutes,
    totalHours: totalMinutes === 0 ? 0 : effortMinutesToHours(totalMinutes),
    loggedTaskCount,
  };
}
