/** Pure helpers for append-only task work log history (rounds & cumulative effort). */

export type TaskWorkLogEntry = {
  action: string;
  role: string;
  effortMinutes: number;
  round: number;
};

export type TaskWorkLogSummary = {
  rounds: number;
  devMinutes: number;
  qaMinutes: number;
  pmMinutes: number;
  totalMinutes: number;
};

export function nextWorkLogRound(existingCount: number): number {
  return Math.max(0, existingCount) + 1;
}

export function isQaWorkLogEntry(
  log: Pick<TaskWorkLogEntry, "action" | "role">,
  taskKind?: string,
): boolean {
  if (
    log.action === "QA_PASS" ||
    log.action === "QA_FAIL" ||
    log.action === "QA_RESEND_TO_DEV"
  ) {
    return true;
  }
  if (log.action === "DEV_HANDOFF" || log.action === "DEV_COMPLETE") {
    return false;
  }
  return log.role === "QA" || taskKind === "QA";
}

export function computeTaskEffortFromWorkLogs(
  taskKind: "DEV" | "QA" | "PM",
  logs: ReadonlyArray<Pick<TaskWorkLogEntry, "action" | "role" | "effortMinutes">>,
): {
  developerEffort: number | undefined;
  qaEffort: number | undefined;
  effort: number | undefined;
} {
  let devSum = 0;
  let qaSum = 0;
  let hasDev = false;
  let hasQa = false;
  for (const log of logs) {
    const mins = Math.max(0, log.effortMinutes);
    if (isQaWorkLogEntry(log, taskKind)) {
      hasQa = true;
      qaSum += mins;
    } else {
      hasDev = true;
      devSum += mins;
    }
  }
  const developerEffort = hasDev ? devSum : undefined;
  const qaEffort = hasQa ? qaSum : undefined;
  const effort =
    taskKind === "QA"
      ? (qaEffort ?? developerEffort)
      : (developerEffort ?? qaEffort);
  return { developerEffort, qaEffort, effort };
}

export function summarizeWorkLogs(
  logs: ReadonlyArray<Pick<TaskWorkLogEntry, "role" | "action" | "effortMinutes">>,
): TaskWorkLogSummary {
  let devMinutes = 0;
  let qaMinutes = 0;
  let pmMinutes = 0;
  for (const log of logs) {
    const mins = Math.max(0, log.effortMinutes);
    if (log.action.startsWith("QA_") || log.role === "QA") {
      qaMinutes += mins;
    } else if (log.role === "PM") {
      pmMinutes += mins;
    } else {
      devMinutes += mins;
    }
  }
  return {
    rounds: logs.length,
    devMinutes,
    qaMinutes,
    pmMinutes,
    totalMinutes: devMinutes + qaMinutes + pmMinutes,
  };
}
