import {
  backlogPlanningState,
  type BacklogPlanningState,
} from "@/lib/backlog-progress";
import { SEVERITY_UNSET } from "@/lib/issue-list-filters";
import type { WorkSeverity } from "@/lib/severity";
import { ISSUE_STATUS_VALUES, type AppIssueStatus } from "@/lib/types";

export const BACKLOG_VIEW_VALUES = ["table", "board", "cards", "lanes"] as const;
export type BacklogViewMode = (typeof BACKLOG_VIEW_VALUES)[number];

export const BACKLOG_GROUP_VALUES = [
  "status",
  "planning",
  "phase",
  "fr",
  "severity",
  "epic",
  "kind",
  "none",
] as const;
export type BacklogGroupBy = (typeof BACKLOG_GROUP_VALUES)[number];

export const DEFAULT_BACKLOG_GROUP_BY: BacklogGroupBy = "status";

export const BACKLOG_BOARD_GROUP_VALUES = [
  "status",
  "planning",
  "severity",
] as const;
export type BacklogBoardGroupBy = (typeof BACKLOG_BOARD_GROUP_VALUES)[number];

export const BACKLOG_PLANNING_FILTER_VALUES = [
  "all",
  "unplanned",
  "in_sprint",
  "done",
] as const;
export type BacklogPlanningFilter =
  (typeof BACKLOG_PLANNING_FILTER_VALUES)[number];

export const BACKLOG_SORT_VALUES = [
  "rank",
  "code",
  "code_desc",
  "title",
  "status",
  "severity",
  "points",
  "points_asc",
  "effort",
  "updated",
  "created",
] as const;
export type BacklogSort = (typeof BACKLOG_SORT_VALUES)[number];

export const BACKLOG_LANE_BY_VALUES = ["sprint", "release"] as const;
export type BacklogLaneBy = (typeof BACKLOG_LANE_BY_VALUES)[number];

export const EPIC_NONE_KEY = "none";
export const RELEASE_NONE_KEY = "none";
export const SCOPE_NONE_KEY = "none";
export const FR_NONE_KEY = "none";
export const PHASE_NONE_KEY = "none";

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export function parseBacklogView(
  value: string | string[] | undefined,
): BacklogViewMode {
  const raw = firstParam(value);
  return (BACKLOG_VIEW_VALUES as readonly string[]).includes(raw ?? "")
    ? (raw as BacklogViewMode)
    : "table";
}

export function parseBacklogGroupBy(
  value: string | string[] | undefined,
  fallback: BacklogGroupBy = "none",
): BacklogGroupBy {
  const raw = firstParam(value);
  return (BACKLOG_GROUP_VALUES as readonly string[]).includes(raw ?? "")
    ? (raw as BacklogGroupBy)
    : fallback;
}

export function parseBacklogBoardGroupBy(
  value: string | string[] | undefined,
): BacklogBoardGroupBy {
  const raw = firstParam(value);
  return (BACKLOG_BOARD_GROUP_VALUES as readonly string[]).includes(raw ?? "")
    ? (raw as BacklogBoardGroupBy)
    : "status";
}

export function parseBacklogPlanningFilter(
  value: string | string[] | undefined,
): BacklogPlanningFilter | undefined {
  const raw = firstParam(value);
  return (BACKLOG_PLANNING_FILTER_VALUES as readonly string[]).includes(
    raw ?? "",
  )
    ? (raw as BacklogPlanningFilter)
    : undefined;
}

export function parseBacklogSort(
  value: string | string[] | undefined,
): BacklogSort {
  const raw = firstParam(value);
  return (BACKLOG_SORT_VALUES as readonly string[]).includes(raw ?? "")
    ? (raw as BacklogSort)
    : "rank";
}

export function parseBacklogLaneBy(
  value: string | string[] | undefined,
): BacklogLaneBy {
  const raw = firstParam(value);
  return (BACKLOG_LANE_BY_VALUES as readonly string[]).includes(raw ?? "")
    ? (raw as BacklogLaneBy)
    : "sprint";
}

/** Descending severity importance order (BLOCKER first, unset last). */
export const BACKLOG_SEVERITY_GROUP_ORDER: readonly (
  | WorkSeverity
  | typeof SEVERITY_UNSET
)[] = ["BLOCKER", "HIGH", "MEDIUM", "LOW", "COSMETIC", SEVERITY_UNSET];

export function severitySortWeight(
  severity: WorkSeverity | null | undefined,
): number {
  switch (severity) {
    case "BLOCKER":
      return 0;
    case "HIGH":
      return 1;
    case "MEDIUM":
      return 2;
    case "LOW":
      return 3;
    case "COSMETIC":
      return 4;
    default:
      return 5;
  }
}

export type SortableBacklogItem = {
  rank: number;
  code: string;
  title?: string;
  status?: AppIssueStatus;
  severity: WorkSeverity | null;
  storyPoints: number | null;
  effortMinutes?: number;
  createdAt: string | Date;
  updatedAt: string | Date;
};

function toTime(value: string | Date): number {
  return value instanceof Date ? value.getTime() : Date.parse(value) || 0;
}

export function compareBacklogItems(
  a: SortableBacklogItem,
  b: SortableBacklogItem,
  sort: BacklogSort,
): number {
  switch (sort) {
    case "updated": {
      const diff = toTime(b.updatedAt) - toTime(a.updatedAt);
      if (diff !== 0) return diff;
      break;
    }
    case "created": {
      const diff = toTime(b.createdAt) - toTime(a.createdAt);
      if (diff !== 0) return diff;
      break;
    }
    case "title": {
      const cmp = (a.title ?? "").localeCompare(b.title ?? "");
      if (cmp !== 0) return cmp;
      break;
    }
    case "status": {
      const rankA = a.status ? ISSUE_STATUS_VALUES.indexOf(a.status) : -1;
      const rankB = b.status ? ISSUE_STATUS_VALUES.indexOf(b.status) : -1;
      const normA = rankA < 0 ? 999 : rankA;
      const normB = rankB < 0 ? 999 : rankB;
      if (normA !== normB) return normA - normB;
      break;
    }
    case "severity": {
      const diff = severitySortWeight(a.severity) - severitySortWeight(b.severity);
      if (diff !== 0) return diff;
      break;
    }
    case "points": {
      const aHas = a.storyPoints != null;
      const bHas = b.storyPoints != null;
      if (aHas && !bHas) return -1;
      if (!aHas && bHas) return 1;
      if (aHas && bHas && a.storyPoints !== b.storyPoints) {
        return (b.storyPoints ?? 0) - (a.storyPoints ?? 0);
      }
      break;
    }
    case "points_asc": {
      const aHas = a.storyPoints != null;
      const bHas = b.storyPoints != null;
      if (aHas && !bHas) return -1;
      if (!aHas && bHas) return 1;
      if (aHas && bHas && a.storyPoints !== b.storyPoints) {
        return (a.storyPoints ?? 0) - (b.storyPoints ?? 0);
      }
      break;
    }
    case "effort": {
      const diff = (b.effortMinutes ?? 0) - (a.effortMinutes ?? 0);
      if (diff !== 0) return diff;
      break;
    }
    case "code": {
      const cmp = a.code.localeCompare(b.code);
      if (cmp !== 0) return cmp;
      break;
    }
    case "code_desc": {
      const cmp = b.code.localeCompare(a.code);
      if (cmp !== 0) return cmp;
      break;
    }
    case "rank":
    default:
      break;
  }
  if (a.rank !== b.rank) return a.rank - b.rank;
  return a.code.localeCompare(b.code);
}

export type GroupableBacklogItem = {
  kind: "PBI" | "BUG";
  status: AppIssueStatus;
  severity: WorkSeverity | null;
  storyPoints: number | null;
  epicId: string | null;
  functionalRequirement?: {
    id: string;
    funcReqId: string;
    title: string;
    phase?: { id: string; name: string } | null;
  } | null;
  sprintId: string | null;
  sprintCompletedId: string | null;
  release?: { id: string; name: string; releaseDate: string; status: string } | null;
  taskStatuses: string[];
  taskCount?: number;
};

export type BacklogPhaseOption = {
  id: string;
  name: string;
};

export type BacklogRequirementOption = {
  id: string;
  funcReqId: string;
  title: string;
  phaseId: string | null;
};

export type BacklogEpicOption = {
  id: string;
  title: string;
  status: "OPEN" | "CLOSED";
};

export type BacklogSprintOption = {
  id: string;
  name: string;
  number: number;
  state: string;
};

export type BacklogReleaseOption = {
  id: string;
  name: string;
  releaseDate: string | null;
  status: string;
};

export type BacklogGroup<T extends GroupableBacklogItem> = {
  key: string;
  label: string;
  isFallback?: boolean;
  items: T[];
  pointsSum: number;
  pbiCount: number;
  bugCount: number;
};

function summarizeGroup<T extends GroupableBacklogItem>(
  key: string,
  label: string,
  items: T[],
  isFallback = false,
): BacklogGroup<T> {
  let pointsSum = 0;
  let pbiCount = 0;
  let bugCount = 0;
  for (const item of items) {
    if (item.kind === "PBI") {
      pbiCount += 1;
      if (item.storyPoints != null) pointsSum += item.storyPoints;
    } else {
      bugCount += 1;
    }
  }
  return { key, label, isFallback, items, pointsSum, pbiCount, bugCount };
}

const PLANNING_ORDER: readonly BacklogPlanningState[] = [
  "unplanned",
  "ready",
  "in_sprint",
  "done",
];

export function groupBacklogItems<T extends GroupableBacklogItem>(
  items: readonly T[],
  groupBy: BacklogGroupBy,
  opts: {
    epics?: readonly BacklogEpicOption[];
    phases?: readonly BacklogPhaseOption[];
    requirements?: readonly BacklogRequirementOption[];
    includeEmptyBuckets?: boolean;
    labels?: {
      noEpic?: string;
      noPhase?: string;
      noFr?: string;
      kindPbi?: string;
      kindBug?: string;
      severityUnset?: string;
      planning?: Partial<Record<BacklogPlanningState, string>>;
      status?: Partial<Record<AppIssueStatus, string>>;
      severity?: Partial<Record<WorkSeverity, string>>;
    };
  } = {},
): BacklogGroup<T>[] {
  if (groupBy === "none") {
    return [summarizeGroup("all", "All", [...items])];
  }

  const includeEmpty = opts.includeEmptyBuckets ?? false;
  const buckets = new Map<string, T[]>();

  if (groupBy === "epic") {
    const orderedEpics = [...(opts.epics ?? [])].sort((a, b) => {
      if (a.status !== b.status) return a.status === "OPEN" ? -1 : 1;
      return a.title.localeCompare(b.title);
    });
    const epicById = new Map(orderedEpics.map((ep) => [ep.id, ep]));

    for (const item of items) {
      const key = item.epicId && epicById.has(item.epicId) ? item.epicId : EPIC_NONE_KEY;
      const list = buckets.get(key) ?? [];
      list.push(item);
      buckets.set(key, list);
    }

    const result: BacklogGroup<T>[] = [];
    for (const ep of orderedEpics) {
      const groupItems = buckets.get(ep.id) ?? [];
      if (groupItems.length > 0 || includeEmpty) {
        result.push(summarizeGroup(ep.id, ep.title, groupItems));
      }
    }
    const noneItems = buckets.get(EPIC_NONE_KEY) ?? [];
    if (noneItems.length > 0 || includeEmpty) {
      result.push(
        summarizeGroup(
          EPIC_NONE_KEY,
          opts.labels?.noEpic ?? "No epic",
          noneItems,
          true,
        ),
      );
    }
    return result;
  }

  if (groupBy === "planning") {
    for (const item of items) {
      const state = backlogPlanningState({
        sprintId: item.sprintId,
        sprintCompletedId: item.sprintCompletedId,
        taskStatuses: item.taskStatuses ?? [],
        totalTaskCount: item.taskCount,
        status: item.status,
      });
      const list = buckets.get(state) ?? [];
      list.push(item);
      buckets.set(state, list);
    }
    const result: BacklogGroup<T>[] = [];
    for (const state of PLANNING_ORDER) {
      const groupItems = buckets.get(state) ?? [];
      if (groupItems.length > 0 || includeEmpty) {
        result.push(
          summarizeGroup(
            state,
            opts.labels?.planning?.[state] ?? state,
            groupItems,
          ),
        );
      }
    }
    return result;
  }

  if (groupBy === "phase") {
    const orderedPhases = [...(opts.phases ?? [])];
    const phaseById = new Map(orderedPhases.map((p) => [p.id, p]));
    for (const item of items) {
      const phaseId = item.functionalRequirement?.phase?.id ?? null;
      const key = phaseId && phaseById.has(phaseId) ? phaseId : PHASE_NONE_KEY;
      const list = buckets.get(key) ?? [];
      list.push(item);
      buckets.set(key, list);
    }
    const result: BacklogGroup<T>[] = [];
    for (const phase of orderedPhases) {
      const groupItems = buckets.get(phase.id) ?? [];
      if (groupItems.length > 0 || includeEmpty) {
        result.push(summarizeGroup(phase.id, phase.name, groupItems));
      }
    }
    const noneItems = buckets.get(PHASE_NONE_KEY) ?? [];
    if (noneItems.length > 0 || includeEmpty) {
      result.push(
        summarizeGroup(
          PHASE_NONE_KEY,
          opts.labels?.noPhase ?? "No phase",
          noneItems,
          true,
        ),
      );
    }
    return result;
  }

  if (groupBy === "fr") {
    const orderedReqs = [...(opts.requirements ?? [])];
    const reqById = new Map(orderedReqs.map((r) => [r.id, r]));
    for (const item of items) {
      const frId = item.functionalRequirement?.id ?? null;
      const key = frId && reqById.has(frId) ? frId : FR_NONE_KEY;
      const list = buckets.get(key) ?? [];
      list.push(item);
      buckets.set(key, list);
    }
    const result: BacklogGroup<T>[] = [];
    for (const req of orderedReqs) {
      const groupItems = buckets.get(req.id) ?? [];
      if (groupItems.length > 0 || includeEmpty) {
        result.push(
          summarizeGroup(req.id, `${req.funcReqId} · ${req.title}`, groupItems),
        );
      }
    }
    const noneItems = buckets.get(FR_NONE_KEY) ?? [];
    if (noneItems.length > 0 || includeEmpty) {
      result.push(
        summarizeGroup(
          FR_NONE_KEY,
          opts.labels?.noFr ?? "No FR",
          noneItems,
          true,
        ),
      );
    }
    return result;
  }

  if (groupBy === "kind") {
    for (const item of items) {
      const list = buckets.get(item.kind) ?? [];
      list.push(item);
      buckets.set(item.kind, list);
    }
    const result: BacklogGroup<T>[] = [];
    for (const kind of ["PBI", "BUG"] as const) {
      const groupItems = buckets.get(kind) ?? [];
      if (groupItems.length > 0 || includeEmpty) {
        const label =
          kind === "PBI"
            ? (opts.labels?.kindPbi ?? "PBI")
            : (opts.labels?.kindBug ?? "Bug");
        result.push(summarizeGroup(kind, label, groupItems));
      }
    }
    return result;
  }

  if (groupBy === "status") {
    for (const item of items) {
      const list = buckets.get(item.status) ?? [];
      list.push(item);
      buckets.set(item.status, list);
    }
    const result: BacklogGroup<T>[] = [];
    for (const status of ISSUE_STATUS_VALUES) {
      const groupItems = buckets.get(status) ?? [];
      if (groupItems.length > 0 || includeEmpty) {
        result.push(
          summarizeGroup(
            status,
            opts.labels?.status?.[status] ?? status,
            groupItems,
          ),
        );
      }
    }
    return result;
  }

  // severity
  for (const item of items) {
    const key = item.severity ?? SEVERITY_UNSET;
    const list = buckets.get(key) ?? [];
    list.push(item);
    buckets.set(key, list);
  }
  const result: BacklogGroup<T>[] = [];
  for (const sev of BACKLOG_SEVERITY_GROUP_ORDER) {
    const groupItems = buckets.get(sev) ?? [];
    if (groupItems.length > 0 || includeEmpty) {
      const label =
        sev === SEVERITY_UNSET
          ? (opts.labels?.severityUnset ?? "Unset")
          : (opts.labels?.severity?.[sev] ?? sev);
      result.push(
        summarizeGroup(sev, label, groupItems, sev === SEVERITY_UNSET),
      );
    }
  }
  return result;
}

export type BacklogLane<T extends GroupableBacklogItem> = BacklogGroup<T> & {
  meta?: string;
  state?: string;
};

const SPRINT_STATE_RANK: Record<string, number> = {
  ACTIVE: 0,
  PLANNED: 1,
  CLOSED: 2,
};

export function buildBacklogLanes<T extends GroupableBacklogItem>(
  items: readonly T[],
  laneBy: BacklogLaneBy,
  opts: {
    sprints?: readonly BacklogSprintOption[];
    releases?: readonly BacklogReleaseOption[];
    labels?: {
      unplanned?: string;
      noRelease?: string;
    };
  } = {},
): BacklogLane<T>[] {
  const buckets = new Map<string, T[]>();

  if (laneBy === "sprint") {
    const orderedSprints = [...(opts.sprints ?? [])].sort((a, b) => {
      const rankA = SPRINT_STATE_RANK[a.state] ?? 9;
      const rankB = SPRINT_STATE_RANK[b.state] ?? 9;
      if (rankA !== rankB) return rankA - rankB;
      return b.number - a.number;
    });
    const knownIds = new Set(orderedSprints.map((s) => s.id));

    for (const item of items) {
      const key =
        item.sprintId && knownIds.has(item.sprintId) ? item.sprintId : "unplanned";
      const list = buckets.get(key) ?? [];
      list.push(item);
      buckets.set(key, list);
    }

    const lanes: BacklogLane<T>[] = [
      {
        ...summarizeGroup(
          "unplanned",
          opts.labels?.unplanned ?? "Unplanned",
          buckets.get("unplanned") ?? [],
          true,
        ),
        state: "UNPLANNED",
      },
    ];
    for (const sp of orderedSprints) {
      const laneItems = buckets.get(sp.id) ?? [];
      if (laneItems.length > 0 || sp.state === "ACTIVE" || sp.state === "PLANNED") {
        lanes.push({
          ...summarizeGroup(sp.id, sp.name, laneItems),
          meta: `#${sp.number}`,
          state: sp.state,
        });
      }
    }
    return lanes;
  }

  // release
  const orderedReleases = [...(opts.releases ?? [])].sort((a, b) => {
    const cmp = (a.releaseDate ?? "").localeCompare(b.releaseDate ?? "");
    if (cmp !== 0) return cmp;
    return a.name.localeCompare(b.name);
  });
  const knownIds = new Set(orderedReleases.map((r) => r.id));

  for (const item of items) {
    const releaseId = item.release?.id ?? null;
    const key = releaseId && knownIds.has(releaseId) ? releaseId : RELEASE_NONE_KEY;
    const list = buckets.get(key) ?? [];
    list.push(item);
    buckets.set(key, list);
  }

  const lanes: BacklogLane<T>[] = orderedReleases.map((rel) => ({
    ...summarizeGroup(rel.id, rel.name, buckets.get(rel.id) ?? []),
    meta: rel.releaseDate ?? undefined,
    state: rel.status,
  }));
  const noneItems = buckets.get(RELEASE_NONE_KEY) ?? [];
  if (noneItems.length > 0 || lanes.length === 0) {
    lanes.push({
      ...summarizeGroup(
        RELEASE_NONE_KEY,
        opts.labels?.noRelease ?? "No release",
        noneItems,
        true,
      ),
      state: "NONE",
    });
  }
  return lanes;
}
