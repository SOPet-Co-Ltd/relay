export const SPRINT_SORT_VALUES = [
  "start_asc",
  "start_desc",
  "end_asc",
  "end_desc",
  "number_asc",
  "number_desc",
  "items_desc",
  "state",
] as const;

export type SprintSort = (typeof SPRINT_SORT_VALUES)[number];

export const DEFAULT_SPRINT_SORT: SprintSort = "start_asc";

const STATE_ORDER: Record<string, number> = {
  ACTIVE: 0,
  PLANNED: 1,
  CLOSED: 2,
};

export type SortableSprintLike = {
  startDate: string | null;
  endDate: string | null;
  number: number;
  name: string;
  state: string;
  itemCount: number;
};

export function parseSprintSort(
  value: string | string[] | null | undefined,
): SprintSort {
  const raw = Array.isArray(value) ? value[0] : value;
  if (raw && (SPRINT_SORT_VALUES as readonly string[]).includes(raw)) {
    return raw as SprintSort;
  }
  return DEFAULT_SPRINT_SORT;
}

function compareNullableDates(
  a: string | null,
  b: string | null,
  direction: "asc" | "desc",
): number {
  if (a === b) return 0;
  if (a === null) return direction === "asc" ? 1 : -1;
  if (b === null) return direction === "asc" ? -1 : 1;
  return direction === "asc" ? a.localeCompare(b) : b.localeCompare(a);
}

function compareTieBreaker(
  a: SortableSprintLike,
  b: SortableSprintLike,
): number {
  const dateCmp = compareNullableDates(a.startDate, b.startDate, "asc");
  if (dateCmp !== 0) return dateCmp;
  if (a.number !== b.number) return a.number - b.number;
  return a.name.localeCompare(b.name);
}

export function sortSprints<T extends SortableSprintLike>(
  sprints: ReadonlyArray<T>,
  sort: SprintSort = DEFAULT_SPRINT_SORT,
): T[] {
  const copy = [...sprints];
  copy.sort((a, b) => {
    switch (sort) {
      case "start_desc": {
        const cmp = compareNullableDates(a.startDate, b.startDate, "desc");
        return cmp !== 0 ? cmp : compareTieBreaker(a, b);
      }
      case "end_asc": {
        const cmp = compareNullableDates(a.endDate, b.endDate, "asc");
        return cmp !== 0 ? cmp : compareTieBreaker(a, b);
      }
      case "end_desc": {
        const cmp = compareNullableDates(a.endDate, b.endDate, "desc");
        return cmp !== 0 ? cmp : compareTieBreaker(a, b);
      }
      case "number_asc": {
        if (a.number !== b.number) return a.number - b.number;
        return compareTieBreaker(a, b);
      }
      case "number_desc": {
        if (a.number !== b.number) return b.number - a.number;
        return compareTieBreaker(a, b);
      }
      case "items_desc": {
        if (a.itemCount !== b.itemCount) return b.itemCount - a.itemCount;
        return compareTieBreaker(a, b);
      }
      case "state": {
        const rankA = STATE_ORDER[a.state] ?? 99;
        const rankB = STATE_ORDER[b.state] ?? 99;
        if (rankA !== rankB) return rankA - rankB;
        return compareTieBreaker(a, b);
      }
      case "start_asc":
      default:
        return compareTieBreaker(a, b);
    }
  });
  return copy;
}

export function sprintListHref(
  projectId: string,
  params: { state?: string; sort?: SprintSort } = {},
): string {
  const q = new URLSearchParams();
  if (params.state && params.state !== "all") {
    q.set("state", params.state);
  }
  if (params.sort && params.sort !== DEFAULT_SPRINT_SORT) {
    q.set("sort", params.sort);
  }
  const qs = q.toString();
  return `/projects/${projectId}/sprints${qs ? `?${qs}` : ""}`;
}
