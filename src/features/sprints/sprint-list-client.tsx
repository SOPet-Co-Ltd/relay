"use client";

import { useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { toast } from "sonner";
import { HoverPrefetchLink } from "@/components/hover-prefetch-link";
import { ProjectSubNav } from "@/components/project-sub-nav";
import {
  ProjectSwitcher,
  type ProjectSwitcherOption,
} from "@/components/project-switcher";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { DateRangePicker } from "@/components/ui/date-range-picker";
import { EmptyState } from "@/components/ui/empty-state";
import { Label } from "@/components/ui/label";
import { NumberInput } from "@/components/ui/number-input";
import { PageHeader } from "@/components/ui/page-header";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useT } from "@/i18n/locale-provider";
import { mapApiError } from "@/i18n/labels";
import {
  defaultPermissionsForRole,
  hasPermission,
  type IamPermission,
} from "@/lib/iam";
import { snapSprintHorizon } from "@/lib/sprint-schedule";
import {
  DEFAULT_SPRINT_SORT,
  SPRINT_SORT_VALUES,
  sortSprints,
  sprintListHref,
  type SprintSort,
} from "@/lib/sprint-sort";
import { cn } from "@/lib/utils";
import type { AppRole } from "@/lib/types";
import type {
  SprintCadence,
  SprintDefaults,
  SprintListItem,
  SprintProject,
} from "./sprint-types";
import type { SprintState } from "@/lib/sprint-rules";

type StateFilter = "all" | SprintState;

const SORT_LABEL_KEY: Record<SprintSort, string> = {
  start_asc: "sprints.sortStartAsc",
  start_desc: "sprints.sortStartDesc",
  end_asc: "sprints.sortEndAsc",
  end_desc: "sprints.sortEndDesc",
  number_asc: "sprints.sortNumberAsc",
  number_desc: "sprints.sortNumberDesc",
  items_desc: "sprints.sortItemsDesc",
  state: "sprints.sortState",
};

function addCalendarDays(isoDate: string, days: number): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  const next = new Date(Date.UTC(year, month - 1, day + days));
  const y = next.getUTCFullYear();
  const m = String(next.getUTCMonth() + 1).padStart(2, "0");
  const d = String(next.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function SprintListClient({
  project,
  projects = [],
  sprints,
  cadence,
  defaults,
  stateFilter,
  sort = DEFAULT_SPRINT_SORT,
  userRole,
  permissions,
}: {
  project: SprintProject;
  projects?: ProjectSwitcherOption[];
  sprints: SprintListItem[];
  cadence: SprintCadence | null;
  defaults: SprintDefaults;
  stateFilter: StateFilter;
  sort?: SprintSort;
  userRole: AppRole;
  permissions?: IamPermission[];
}) {
  const t = useT();
  const router = useRouter();
  const effectivePermissions =
    permissions ?? defaultPermissionsForRole(userRole);
  const canPlan = hasPermission(effectivePermissions, "sprints.manage");
  const seed = cadence ?? defaults;
  const [startNumber, setStartNumber] = useState(String(seed.startNumber));
  const [startDate, setStartDate] = useState(seed.startDate ?? "");
  const [endDate, setEndDate] = useState(
    seed.horizonEndDate ?? seed.endDate ?? "",
  );
  const [repeatEveryDays, setRepeatEveryDays] = useState(
    String(seed.repeatEveryDays),
  );
  const [showCadence, setShowCadence] = useState(false);
  const [pending, setPending] = useState(false);
  const activeSort = sort;
  const sortedSprints = useMemo(
    () => sortSprints(sprints, activeSort),
    [sprints, activeSort],
  );

  function setSort(nextSort: SprintSort) {
    router.push(
      sprintListHref(project.id, { state: stateFilter, sort: nextSort }),
    );
  }

  function renderSortIcon(kind: "name" | "dates" | "items" | "state") {
    if (kind === "name") {
      if (activeSort === "number_asc") {
        return <ArrowUp className="h-3 w-3 text-[var(--primary)]" aria-hidden="true" />;
      }
      if (activeSort === "number_desc") {
        return <ArrowDown className="h-3 w-3 text-[var(--primary)]" aria-hidden="true" />;
      }
      return <ArrowUpDown className="h-3 w-3 opacity-50" aria-hidden="true" />;
    }
    if (kind === "dates") {
      if (activeSort === "start_asc" || activeSort === "end_asc") {
        return <ArrowUp className="h-3 w-3 text-[var(--primary)]" aria-hidden="true" />;
      }
      if (activeSort === "start_desc" || activeSort === "end_desc") {
        return <ArrowDown className="h-3 w-3 text-[var(--primary)]" aria-hidden="true" />;
      }
      return <ArrowUpDown className="h-3 w-3 opacity-50" aria-hidden="true" />;
    }
    if (kind === "items") {
      if (activeSort === "items_desc") {
        return <ArrowDown className="h-3 w-3 text-[var(--primary)]" aria-hidden="true" />;
      }
      return <ArrowUpDown className="h-3 w-3 opacity-50" aria-hidden="true" />;
    }
    if (activeSort === "state") {
      return <ArrowUp className="h-3 w-3 text-[var(--primary)]" aria-hidden="true" />;
    }
    return <ArrowUpDown className="h-3 w-3 opacity-50" aria-hidden="true" />;
  }
  const repeatDays = Number(repeatEveryDays);
  const rangeLengthDays =
    Number.isInteger(repeatDays) && repeatDays >= 1 && repeatDays <= 366
      ? repeatDays
      : 14;

  function applyHorizon(nextStart: string, nextEnd: string, lengthDays: number) {
    const snapped = snapSprintHorizon(nextStart, nextEnd, lengthDays);
    if (!snapped) {
      setStartDate(nextStart);
      setEndDate(nextEnd);
      return;
    }
    setStartDate(snapped.start);
    setEndDate(snapped.end);
  }

  const filters: Array<{ key: StateFilter; label: string }> = [
    { key: "all", label: t("sprints.filterAll") },
    { key: "PLANNED", label: t("sprintStatus.PLANNED_label") },
    { key: "ACTIVE", label: t("sprintStatus.ACTIVE_label") },
    { key: "CLOSED", label: t("sprintStatus.CLOSED_label") },
  ];

  const preview = useMemo(() => {
    const number = Number(startNumber);
    const repeat = Number(repeatEveryDays);
    const snapped =
      startDate && endDate
        ? snapSprintHorizon(startDate, endDate, repeat)
        : null;
    if (
      !Number.isInteger(number) ||
      number < 1 ||
      !snapped ||
      !Number.isInteger(repeat) ||
      repeat < 1
    ) {
      return null;
    }
    return {
      current: {
        number,
        start: snapped.start,
        end: snapped.firstSprintEnd,
      },
      last: {
        number: number + snapped.sprintCount - 1,
        start: addCalendarDays(
          snapped.start,
          (snapped.sprintCount - 1) * repeat,
        ),
        end: snapped.end,
      },
      count: snapped.sprintCount,
    };
  }, [startNumber, startDate, endDate, repeatEveryDays]);

  async function onSaveCadence(e: FormEvent) {
    e.preventDefault();
    if (!startDate || !endDate) return;
    setPending(true);
    try {
      const res = await fetch(`/api/projects/${project.id}/sprint-cadence`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          startNumber: Number(startNumber),
          startDate,
          endDate,
          repeatEveryDays: Number(repeatEveryDays),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(
          mapApiError(
            typeof data.error === "string"
              ? data.error
              : t("errors.failedToSaveSprintCadence"),
            t,
          ),
        );
        return;
      }
      toast.success(t("toasts.sprintCadenceSaved"));
      setShowCadence(false);
      router.refresh();
    } catch {
      toast.error(t("errors.failedToSaveSprintCadence"));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow={project.key}
        title={t("sprints.title")}
        description={t("sprints.subtitle")}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <ProjectSwitcher
              projects={projects}
              currentProjectId={project.id}
              section="sprints"
            />
            {canPlan ? (
              <Button
                type="button"
                size="sm"
                variant={showCadence ? "secondary" : "default"}
                onClick={() => setShowCadence((prev) => !prev)}
              >
                {showCadence
                  ? t("common.cancel")
                  : t("sprints.configureCadence")}
              </Button>
            ) : null}
          </div>
        }
      />

      <ProjectSubNav projectId={project.id} active="sprints" />

      <div className="flex flex-col gap-2 border-b border-[var(--border)] sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-3">
        <div className="no-scrollbar flex flex-nowrap gap-1 overflow-x-auto overscroll-x-contain [-webkit-overflow-scrolling:touch]">
          {filters.map((item) => (
            <HoverPrefetchLink
              key={item.key}
              href={sprintListHref(project.id, {
                state: item.key,
                sort: activeSort,
              })}
              className={cn(
                "shrink-0 whitespace-nowrap border-b-2 px-2.5 py-2 text-[13px] transition-colors [@media(pointer:coarse)]:min-h-11",
                stateFilter === item.key
                  ? "border-[var(--primary)] font-medium text-[var(--primary)]"
                  : "border-transparent text-[var(--muted)] hover:border-[var(--border-strong)] hover:text-[var(--ink)]",
              )}
            >
              {item.label}
            </HoverPrefetchLink>
          ))}
        </div>
        <div className="flex w-full flex-col gap-2 pb-1.5 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
          {cadence ? (
            <p className="text-[12px] text-[var(--muted)]">
              {t("sprints.cadenceActive", {
                number: cadence.startNumber,
                start: cadence.startDate ?? "—",
                end: cadence.endDate ?? "—",
                days: cadence.repeatEveryDays,
              })}
            </p>
          ) : null}
          <Select
            value={activeSort}
            onValueChange={(value) => setSort(value as SprintSort)}
          >
            <SelectTrigger
              aria-label={t("sprints.sortBy")}
              className="h-[var(--control-h)] w-full bg-[var(--panel)] text-[12px] sm:h-8 sm:w-auto sm:min-w-[175px]"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SPRINT_SORT_VALUES.map((option) => (
                <SelectItem key={option} value={option}>
                  {t(SORT_LABEL_KEY[option])}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {canPlan && showCadence ? (
        <form
          onSubmit={onSaveCadence}
          className="max-w-xl space-y-3 rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--surface)] p-4"
        >
          <p className="text-[12px] text-[var(--muted)]">
            {cadence
              ? t("sprints.cadenceActive", {
                  number: cadence.startNumber,
                  start: cadence.startDate ?? "—",
                  end: cadence.endDate ?? "—",
                  days: cadence.repeatEveryDays,
                })
              : t("sprints.cadenceHint")}
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="sprint-start-number" required>
                {t("sprints.fieldStartNumber")}
              </Label>
              <NumberInput
                id="sprint-start-number"
                min={1}
                max={10000}
                value={startNumber}
                onChange={setStartNumber}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sprint-repeat-days" required>
                {t("sprints.fieldRepeatEvery")}
              </Label>
              <NumberInput
                id="sprint-repeat-days"
                min={1}
                max={366}
                value={repeatEveryDays}
                onChange={(next) => {
                  setRepeatEveryDays(next);
                  const nextRepeat = Number(next);
                  if (
                    startDate &&
                    endDate &&
                    Number.isInteger(nextRepeat) &&
                    nextRepeat >= 1 &&
                    nextRepeat <= 366
                  ) {
                    applyHorizon(startDate, endDate, nextRepeat);
                  }
                }}
                required
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="sprint-date-range" required>
                {t("sprints.fieldDateRange")}
              </Label>
              <DateRangePicker
                id="sprint-date-range"
                start={startDate}
                end={endDate}
                defaultLengthDays={rangeLengthDays}
                onChange={(next) => {
                  applyHorizon(next.start, next.end, rangeLengthDays);
                }}
              />
            </div>
          </div>
          {preview ? (
            <p className="text-[12px] text-[var(--muted)]">
              {t("sprints.cadencePreview", {
                count: preview.count,
                number: preview.current.number,
                start: preview.current.start,
                end: preview.current.end,
                lastNumber: preview.last.number,
                lastStart: preview.last.start,
                lastEnd: preview.last.end,
              })}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={pending}>
              {pending ? t("common.saving") : t("sprints.saveCadence")}
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={pending}
              onClick={() => setShowCadence(false)}
            >
              {t("common.cancel")}
            </Button>
          </div>
        </form>
      ) : null}

      {sprints.length === 0 ? (
        <EmptyState
          title={t("sprints.empty")}
          description={t("sprints.emptyHint")}
          action={
            canPlan && !showCadence ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setShowCadence(true)}
              >
                {t("sprints.configureCadence")}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="overflow-x-auto rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--panel)]">
          <table className="min-w-full text-left text-[13px]">
            <thead className="bg-[var(--surface)]">
              <tr className="border-b border-[var(--border)] text-[11px] font-semibold text-[var(--muted)]">
                <th
                  className="px-4 py-2.5"
                  aria-sort={
                    activeSort === "number_asc"
                      ? "ascending"
                      : activeSort === "number_desc"
                        ? "descending"
                        : "none"
                  }
                >
                  <button
                    type="button"
                    onClick={() =>
                      setSort(
                        activeSort === "number_asc"
                          ? "number_desc"
                          : "number_asc",
                      )
                    }
                    className="inline-flex items-center gap-1 transition-colors hover:text-[var(--ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)]"
                  >
                    {t("sprints.colName")}
                    {renderSortIcon("name")}
                  </button>
                </th>
                <th
                  className="hidden px-3 py-2.5 sm:table-cell"
                  aria-sort={
                    activeSort === "start_asc" || activeSort === "end_asc"
                      ? "ascending"
                      : activeSort === "start_desc" || activeSort === "end_desc"
                        ? "descending"
                        : "none"
                  }
                >
                  <button
                    type="button"
                    onClick={() =>
                      setSort(
                        activeSort === "start_asc" ? "start_desc" : "start_asc",
                      )
                    }
                    className="inline-flex items-center gap-1 transition-colors hover:text-[var(--ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)]"
                  >
                    {t("sprints.colDates")}
                    {renderSortIcon("dates")}
                  </button>
                </th>
                <th
                  className="hidden px-3 py-2.5 md:table-cell"
                  aria-sort={
                    activeSort === "items_desc" ? "descending" : "none"
                  }
                >
                  <button
                    type="button"
                    onClick={() => setSort("items_desc")}
                    className="inline-flex items-center gap-1 transition-colors hover:text-[var(--ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)]"
                  >
                    {t("sprints.colItems")}
                    {renderSortIcon("items")}
                  </button>
                </th>
                <th
                  className="px-4 py-2.5 text-right"
                  aria-sort={activeSort === "state" ? "ascending" : "none"}
                >
                  <button
                    type="button"
                    onClick={() => setSort("state")}
                    className="inline-flex items-center gap-1 transition-colors hover:text-[var(--ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)]"
                  >
                    {t("sprints.colState")}
                    {renderSortIcon("state")}
                  </button>
                </th>
              </tr>
            </thead>
            <tbody>
              {sortedSprints.map((sprint) => (
                <tr
                  key={sprint.id}
                  className="border-b border-[var(--border)] last:border-b-0 hover:bg-[var(--hover)]"
                >
                  <td className="px-3 py-2.5 sm:px-4">
                    <HoverPrefetchLink
                      href={`/sprints/${sprint.id}`}
                      className="font-medium text-[var(--ink)] hover:underline"
                    >
                      {sprint.name}
                    </HoverPrefetchLink>
                    {sprint.goal ? (
                      <p className="mt-0.5 line-clamp-1 text-[12px] text-[var(--muted)]">
                        {sprint.goal}
                      </p>
                    ) : null}
                    <p className="mt-1 text-[11px] tabular-nums text-[var(--muted)] sm:hidden">
                      {sprint.startDate} → {sprint.endDate} · {sprint.itemCount}{" "}
                      {t("projects.unitItems")}
                    </p>
                  </td>
                  <td className="hidden px-3 py-2.5 text-[var(--muted)] tabular-nums sm:table-cell">
                    {sprint.startDate} → {sprint.endDate}
                  </td>
                  <td className="hidden px-3 py-2.5 text-[var(--muted)] tabular-nums md:table-cell">
                    {sprint.itemCount}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right sm:px-4">
                    <StatusBadge status={sprint.state} kind="sprint" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
