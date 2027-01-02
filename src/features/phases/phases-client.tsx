"use client";

import { useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CalendarRange,
  ChevronDown,
  ChevronRight,
  GanttChartSquare,
  List,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { HoverPrefetchLink } from "@/components/hover-prefetch-link";
import { ProjectSubNav } from "@/components/project-sub-nav";
import { Badge } from "@/components/ui/badge";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DateRangePicker } from "@/components/ui/date-range-picker";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { SearchInput } from "@/components/ui/search-input";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/ui/page-header";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/i18n/locale-provider";
import { mapApiError } from "@/i18n/labels";
import {
  computePhaseTimelineBounds,
  formatPhaseHours,
  timelineBarGeometry,
} from "@/lib/phase-planning";
import type { SerializedPhase } from "@/lib/services/phases";
import { cn } from "@/lib/utils";

type PhaseRequirementOption = {
  id: string;
  seq: number;
  funcReqId: string;
  pageModule: string;
  title: string;
  phaseId: string | null;
};

function formatDateRange(start: string | null, end: string | null): string {
  if (start && end) return `${start} – ${end}`;
  if (start) return `${start} – …`;
  if (end) return `… – ${end}`;
  return "—";
}

function monthTicks(minDate: string, maxDate: string) {
  const start = new Date(`${minDate}T00:00:00Z`);
  const end = new Date(`${maxDate}T00:00:00Z`);
  const ticks: Array<{ label: string; date: string }> = [];
  const cursor = new Date(
    Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1),
  );
  const fmt = new Intl.DateTimeFormat("en-US", {
    month: "short",
    year: "2-digit",
    timeZone: "UTC",
  });
  let guard = 0;
  while (cursor <= end && guard < 36) {
    const iso = cursor.toISOString().slice(0, 10);
    ticks.push({ label: fmt.format(cursor), date: iso >= minDate ? iso : minDate });
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    guard += 1;
  }
  return ticks;
}

export function PhasesClient({
  project,
  phases,
  requirements,
  canManage,
}: {
  project: { id: string; key: string; name: string; status: string };
  phases: SerializedPhase[];
  requirements: PhaseRequirementOption[];
  canManage: boolean;
}) {
  const t = useT();
  const router = useRouter();
  const [view, setView] = useState<"list" | "timeline">("list");
  const [expandedIds, setExpandedIds] = useState<string[]>(() =>
    phases.length > 0 ? [phases[0].id] : [],
  );
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<SerializedPhase | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SerializedPhase | null>(null);
  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Form fields
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [frIds, setFrIds] = useState<string[]>([]);
  const [frSearch, setFrSearch] = useState("");

  const phaseNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of phases) map.set(p.id, p.name);
    return map;
  }, [phases]);

  const summary = useMemo(() => {
    let linkedFrs = 0;
    let totalMinutes = 0;
    let overrunCount = 0;
    for (const p of phases) {
      linkedFrs += p.rollup.frCount;
      totalMinutes += p.rollup.totalMinutes;
      if ((p.rollup.endDateDiffDays ?? 0) > 0) overrunCount += 1;
    }
    return {
      total: phases.length,
      linkedFrs,
      totalMinutes,
      overrunCount,
    };
  }, [phases]);

  const timelineBounds = useMemo(
    () => computePhaseTimelineBounds(phases),
    [phases],
  );

  const ticks = useMemo(
    () =>
      timelineBounds
        ? monthTicks(timelineBounds.minDate, timelineBounds.maxDate)
        : [],
    [timelineBounds],
  );

  const filteredFrOptions = useMemo(() => {
    const q = frSearch.trim().toLowerCase();
    if (!q) return requirements;
    return requirements.filter(
      (fr) =>
        fr.funcReqId.toLowerCase().includes(q) ||
        fr.title.toLowerCase().includes(q) ||
        fr.pageModule.toLowerCase().includes(q),
    );
  }, [requirements, frSearch]);

  function toggleExpand(id: string) {
    setExpandedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  function toggleFr(id: string) {
    setFrIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  function openCreate() {
    setEditing(null);
    setFormError(null);
    setName("");
    setDescription("");
    setStartDate("");
    setEndDate("");
    setFrIds([]);
    setFrSearch("");
    setDialogOpen(true);
  }

  function openEdit(phase: SerializedPhase) {
    setEditing(phase);
    setFormError(null);
    setName(phase.name);
    setDescription(phase.description);
    setStartDate(phase.startDate ?? "");
    setEndDate(phase.endDate ?? "");
    setFrIds(phase.functionalRequirements.map((fr) => fr.id));
    setFrSearch("");
    setDialogOpen(true);
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (name.trim().length < 2) return;
    if (startDate && endDate && endDate < startDate) {
      setFormError(t("phases.dateRangeInvalid"));
      return;
    }
    setPending(true);
    setFormError(null);
    const payload = {
      name: name.trim(),
      description: description.trim(),
      startDate: startDate || null,
      endDate: endDate || null,
      functionalRequirementIds: frIds,
    };

    try {
      const res = await fetch(
        editing
          ? `/api/phases/${editing.id}`
          : `/api/projects/${project.id}/phases`,
        {
          method: editing ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFormError(
          mapApiError(
            typeof data.error === "string"
              ? data.error
              : t("errors.updateFailed"),
            t,
          ),
        );
        return;
      }
      toast.success(editing ? t("phases.updatedToast") : t("phases.createdToast"));
      setDialogOpen(false);
      router.refresh();
    } catch {
      setFormError(t("errors.updateFailed"));
    } finally {
      setPending(false);
    }
  }

  async function onConfirmDelete() {
    if (!deleteTarget) return;
    setPending(true);
    try {
      const res = await fetch(`/api/phases/${deleteTarget.id}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(
          mapApiError(
            typeof data.error === "string"
              ? data.error
              : t("errors.updateFailed"),
            t,
          ),
        );
        return;
      }
      toast.success(t("phases.deletedToast"));
      setDeleteTarget(null);
      router.refresh();
    } catch {
      toast.error(t("errors.updateFailed"));
    } finally {
      setPending(false);
    }
  }

  function renderDiffBadge(diffDays: number | null) {
    if (diffDays === null) return null;
    if (diffDays > 0) {
      return (
        <span className="inline-flex items-center gap-1 rounded-[var(--radius-chip)] bg-[color-mix(in_srgb,var(--danger)_12%,var(--panel))] px-2 py-0.5 text-[11px] font-medium tabular-nums text-[var(--danger)]">
          <AlertTriangle className="h-3 w-3" aria-hidden="true" />
          {t("phases.diffLate", { days: diffDays })}
        </span>
      );
    }
    if (diffDays < 0) {
      return (
        <span className="inline-flex items-center rounded-[var(--radius-chip)] bg-[color-mix(in_srgb,var(--success)_12%,var(--panel))] px-2 py-0.5 text-[11px] font-medium tabular-nums text-[var(--success)]">
          {t("phases.diffEarly", { days: Math.abs(diffDays) })}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center rounded-[var(--radius-chip)] bg-[var(--surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--muted)]">
        {t("phases.diffOnTime")}
      </span>
    );
  }

  return (
    <div className="space-y-4">
      <Breadcrumbs
        items={[
          { href: `/projects/${project.id}`, label: project.key },
          { label: t("phases.title") },
        ]}
      />
      <PageHeader
        eyebrow={project.key}
        title={t("phases.title")}
        description={t("phases.subtitle")}
        actions={
          canManage ? (
            <Button type="button" size="sm" onClick={openCreate}>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              {t("phases.newPhase")}
            </Button>
          ) : null
        }
      />

      <ProjectSubNav projectId={project.id} active="phases" />

      {/* Summary strip */}
      <dl className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <div className="rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--panel)] px-3.5 py-2.5">
          <dt className="text-[11px] font-medium text-[var(--muted)]">
            {t("phases.summaryTotal")}
          </dt>
          <dd className="mt-0.5 text-[18px] font-semibold tabular-nums text-[var(--ink)]">
            {summary.total}
          </dd>
        </div>
        <div className="rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--panel)] px-3.5 py-2.5">
          <dt className="text-[11px] font-medium text-[var(--muted)]">
            {t("phases.summaryFrs")}
          </dt>
          <dd className="mt-0.5 text-[18px] font-semibold tabular-nums text-[var(--primary)]">
            {summary.linkedFrs}
          </dd>
        </div>
        <div className="rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--panel)] px-3.5 py-2.5">
          <dt className="text-[11px] font-medium text-[var(--muted)]">
            {t("phases.summaryEffort")}
          </dt>
          <dd className="mt-0.5 text-[18px] font-semibold tabular-nums text-[var(--ink)]">
            {formatPhaseHours(summary.totalMinutes)}
          </dd>
        </div>
        <div className="rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--panel)] px-3.5 py-2.5">
          <dt className="text-[11px] font-medium text-[var(--muted)]">
            {t("phases.summaryOverrun")}
          </dt>
          <dd
            className={cn(
              "mt-0.5 text-[18px] font-semibold tabular-nums",
              summary.overrunCount > 0
                ? "text-[var(--danger)]"
                : "text-[var(--muted)]",
            )}
          >
            {summary.overrunCount}
          </dd>
        </div>
      </dl>

      {/* View toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2">
        <div
          className="inline-flex items-center gap-0.5 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--panel)] p-0.5"
          role="tablist"
        >
          <button
            type="button"
            role="tab"
            aria-selected={view === "list"}
            onClick={() => setView("list")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-[calc(var(--radius-control)-2px)] px-3 py-1 text-[12px] font-medium transition-colors",
              view === "list"
                ? "bg-[var(--primary-soft)] text-[var(--primary)]"
                : "text-[var(--muted)] hover:text-[var(--ink)]",
            )}
          >
            <List className="h-3.5 w-3.5" aria-hidden="true" />
            {t("phases.viewList")}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === "timeline"}
            onClick={() => setView("timeline")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-[calc(var(--radius-control)-2px)] px-3 py-1 text-[12px] font-medium transition-colors",
              view === "timeline"
                ? "bg-[var(--primary-soft)] text-[var(--primary)]"
                : "text-[var(--muted)] hover:text-[var(--ink)]",
            )}
          >
            <GanttChartSquare className="h-3.5 w-3.5" aria-hidden="true" />
            {t("phases.viewTimeline")}
          </button>
        </div>

        <HoverPrefetchLink
          href={`/projects/${project.id}/requirements`}
          className="text-[12px] font-medium text-[var(--primary)] hover:underline"
        >
          {t("phases.manageRequirementsLink")}
        </HoverPrefetchLink>
      </div>

      {phases.length === 0 ? (
        <EmptyState
          title={t("phases.empty")}
          action={
            canManage ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={openCreate}
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                {t("phases.newPhase")}
              </Button>
            ) : undefined
          }
        />
      ) : view === "timeline" ? (
        <section className="overflow-x-auto rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--panel)]">
          {!timelineBounds ? (
            <div className="p-6 text-center text-[13px] text-[var(--muted)]">
              {t("phases.timelineNoDates")}
            </div>
          ) : (
            <div className="min-w-[680px]">
              {/* Legend */}
              <div className="flex flex-wrap items-center gap-4 border-b border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-[11px] text-[var(--muted)]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-4 rounded-[var(--radius-chip)] bg-[var(--primary)] opacity-85" />
                  {t("phases.legendPlanned")}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-4 rounded-[var(--radius-chip)] bg-[var(--muted)] opacity-55" />
                  {t("phases.legendSprint")}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-4 rounded-[var(--radius-chip)] bg-[var(--danger)]" />
                  {t("phases.legendOverrun")}
                </span>
                <span className="ml-auto font-mono text-[11px]">
                  {timelineBounds.minDate} – {timelineBounds.maxDate}
                </span>
              </div>

              {/* Header ticks */}
              <div className="grid grid-cols-[9.5rem_minmax(0,1fr)] border-b border-[var(--border)] bg-[var(--surface)] sm:grid-cols-[14rem_minmax(0,1fr)]">
                <div className="sticky left-0 z-10 bg-[var(--surface)] px-3 py-2 text-[11px] font-semibold text-[var(--muted)] sm:px-4">
                  {t("phases.colPhase")}
                </div>
                <div className="relative h-8 pr-4">
                  {ticks.map((tick) => {
                    const pos = timelineBarGeometry(
                      tick.date,
                      tick.date,
                      timelineBounds,
                    );
                    return (
                      <span
                        key={tick.date}
                        style={{ left: `${pos.leftPct}%` }}
                        className="absolute top-1/2 -translate-y-1/2 whitespace-nowrap text-[11px] text-[var(--muted)]"
                      >
                        {tick.label}
                      </span>
                    );
                  })}
                </div>
              </div>

              {/* Phase rows */}
              <div className="divide-y divide-[var(--border)]">
                {phases.map((phase) => {
                  const plannedGeom =
                    phase.startDate && phase.endDate
                      ? timelineBarGeometry(
                          phase.startDate,
                          phase.endDate,
                          timelineBounds,
                        )
                      : null;

                  return (
                    <div key={phase.id} className="py-3 pr-3 sm:pr-4">
                      {/* Planned phase row */}
                      <div className="grid grid-cols-[9.5rem_minmax(0,1fr)] items-center gap-2 sm:grid-cols-[14rem_minmax(0,1fr)] sm:gap-3">
                        <div className="sticky left-0 z-10 min-w-0 bg-[var(--panel)] pl-3 pr-2 sm:pl-4">
                          <div className="truncate text-[13px] font-semibold text-[var(--ink)]">
                            {phase.name}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--muted)] tabular-nums">
                            <span>
                              {formatDateRange(phase.startDate, phase.endDate)}
                            </span>
                            {renderDiffBadge(phase.rollup.endDateDiffDays)}
                          </div>
                        </div>
                        <div className="relative h-7 rounded-[var(--radius-control)] bg-[var(--surface)]">
                          {plannedGeom ? (
                            <div
                              style={{
                                left: `${plannedGeom.leftPct}%`,
                                width: `${plannedGeom.widthPct}%`,
                              }}
                              title={`${phase.name}: ${phase.startDate} – ${phase.endDate}`}
                              className="absolute top-1 bottom-1 rounded-[var(--radius-chip)] bg-[var(--primary)] px-2 text-[11px] leading-5 font-medium text-[var(--primary-fg)] truncate"
                            >
                              {phase.name}
                            </div>
                          ) : (
                            <span className="px-2 text-[11px] leading-7 text-[var(--muted)]">
                              {t("phases.noPeriodSet")}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Linked sprint rows */}
                      {phase.rollup.linkedSprints.length > 0 ? (
                        <div className="mt-2 space-y-1.5">
                          {phase.rollup.linkedSprints.map((sprint) => {
                            const sGeom = timelineBarGeometry(
                              sprint.startDate,
                              sprint.endDate,
                              timelineBounds,
                            );
                            const isLate =
                              phase.endDate !== null &&
                              sprint.endDate > phase.endDate;
                            const normalEnd =
                              isLate && phase.endDate ? phase.endDate : sprint.endDate;
                            const inBoundsGeom =
                              isLate &&
                              phase.endDate &&
                              sprint.startDate <= phase.endDate
                                ? timelineBarGeometry(
                                    sprint.startDate,
                                    normalEnd,
                                    timelineBounds,
                                  )
                                : null;

                            return (
                              <div
                                key={sprint.id}
                                className="grid grid-cols-[9.5rem_minmax(0,1fr)] items-center gap-2 sm:grid-cols-[14rem_minmax(0,1fr)] sm:gap-3"
                              >
                                <div className="sticky left-0 z-10 min-w-0 bg-[var(--panel)] pl-5 pr-2 sm:pl-8">
                                  <HoverPrefetchLink
                                    href={`/sprints/${sprint.id}`}
                                    className="truncate text-[12px] font-medium text-[var(--muted)] hover:text-[var(--primary)] hover:underline"
                                  >
                                    {sprint.name}
                                  </HoverPrefetchLink>
                                  <div className="text-[11px] text-[var(--muted)] tabular-nums">
                                    {sprint.startDate} – {sprint.endDate}
                                  </div>
                                </div>
                                <div className="relative h-5 rounded-[var(--radius-chip)] bg-[var(--surface)]">
                                  {isLate && inBoundsGeom ? (
                                    <>
                                      <div
                                        style={{
                                          left: `${inBoundsGeom.leftPct}%`,
                                          width: `${inBoundsGeom.widthPct}%`,
                                        }}
                                        className="absolute top-0.5 bottom-0.5 rounded-l-[var(--radius-chip)] bg-[var(--muted)] opacity-45"
                                      />
                                      <div
                                        style={{
                                          left: `${inBoundsGeom.leftPct + inBoundsGeom.widthPct}%`,
                                          width: `${Math.max(
                                            1,
                                            sGeom.leftPct +
                                              sGeom.widthPct -
                                              (inBoundsGeom.leftPct +
                                                inBoundsGeom.widthPct),
                                          )}%`,
                                        }}
                                        title={t("phases.diffLate", {
                                          days: sprint.overrunDays ?? 0,
                                        })}
                                        className="absolute top-0.5 bottom-0.5 rounded-r-[var(--radius-chip)] bg-[var(--danger)]"
                                      />
                                    </>
                                  ) : (
                                    <div
                                      style={{
                                        left: `${sGeom.leftPct}%`,
                                        width: `${sGeom.widthPct}%`,
                                      }}
                                      title={`${sprint.name}: ${sprint.startDate} – ${sprint.endDate}`}
                                      className={cn(
                                        "absolute top-0.5 bottom-0.5 rounded-[var(--radius-chip)]",
                                        isLate
                                          ? "bg-[var(--danger)]"
                                          : "bg-[var(--muted)] opacity-50",
                                      )}
                                    />
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      ) : (
        <div className="space-y-3">
          {phases.map((phase) => {
            const expanded = expandedIds.includes(phase.id);
            const { rollup } = phase;
            return (
              <section
                key={phase.id}
                className="overflow-hidden rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--panel)]"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 px-4 py-3.5">
                  <button
                    type="button"
                    onClick={() => toggleExpand(phase.id)}
                    aria-expanded={expanded}
                    className="flex min-w-0 flex-1 items-start gap-2.5 text-left"
                  >
                    {expanded ? (
                      <ChevronDown
                        className="mt-0.5 h-4 w-4 shrink-0 text-[var(--muted)]"
                        aria-hidden="true"
                      />
                    ) : (
                      <ChevronRight
                        className="mt-0.5 h-4 w-4 shrink-0 text-[var(--muted)]"
                        aria-hidden="true"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-[14px] font-semibold text-[var(--ink)]">
                          {phase.name}
                        </h2>
                        {renderDiffBadge(rollup.endDateDiffDays)}
                      </div>
                      {phase.description ? (
                        <p className="mt-0.5 text-[12px] text-[var(--muted)]">
                          {phase.description}
                        </p>
                      ) : null}
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-[var(--muted)] tabular-nums">
                        <span className="inline-flex items-center gap-1">
                          <CalendarRange
                            className="h-3.5 w-3.5"
                            aria-hidden="true"
                          />
                          {formatDateRange(phase.startDate, phase.endDate)}
                        </span>
                        <span>
                          {rollup.frCount} FR · {rollup.pbiCount} PBI ·{" "}
                          {rollup.doneTaskCount}/{rollup.taskCount}{" "}
                          {t("phases.tasksLabel")}
                        </span>
                        <span>
                          {t("phases.effortLabel")}{" "}
                          <strong className="font-semibold text-[var(--ink)]">
                            {formatPhaseHours(rollup.totalMinutes)}
                          </strong>
                        </span>
                        {rollup.storyPoints > 0 ? (
                          <span>{rollup.storyPoints} pts</span>
                        ) : null}
                      </div>
                    </div>
                  </button>

                  {canManage ? (
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        aria-label={t("phases.editPhase")}
                        onClick={() => openEdit(phase)}
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-[var(--muted)] hover:text-[var(--danger)]"
                        aria-label={t("common.delete")}
                        onClick={() => setDeleteTarget(phase)}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </Button>
                    </div>
                  ) : null}
                </div>

                {expanded ? (
                  <div className="space-y-4 border-t border-[var(--border)] bg-[var(--surface)] px-4 py-4">
                    {/* Linked Sprints */}
                    <div className="space-y-2">
                      <h3 className="text-[12px] font-semibold text-[var(--muted)]">
                        {t("phases.linkedSprintsTitle")} (
                        {rollup.linkedSprints.length})
                      </h3>
                      {rollup.linkedSprints.length === 0 ? (
                        <p className="text-[12px] text-[var(--muted)]">
                          {t("phases.noLinkedSprints")}
                        </p>
                      ) : (
                        <div className="flex flex-wrap gap-2">
                          {rollup.linkedSprints.map((sprint) => (
                            <HoverPrefetchLink
                              key={sprint.id}
                              href={`/sprints/${sprint.id}`}
                              className="inline-flex items-center gap-2 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--panel)] px-3 py-1.5 text-[12px] transition-colors hover:border-[var(--border-strong)]"
                            >
                              <span className="font-medium text-[var(--ink)]">
                                {sprint.name}
                              </span>
                              <span className="text-[var(--muted)] tabular-nums">
                                {sprint.startDate} – {sprint.endDate}
                              </span>
                              {sprint.overrunDays !== null &&
                              sprint.overrunDays > 0 ? (
                                <span className="font-medium tabular-nums text-[var(--danger)]">
                                  +{sprint.overrunDays}d
                                </span>
                              ) : null}
                            </HoverPrefetchLink>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Linked FRs -> PBIs -> Tasks */}
                    <div className="space-y-2">
                      <h3 className="text-[12px] font-semibold text-[var(--muted)]">
                        {t("phases.linkedFrsTitle")} (
                        {phase.functionalRequirements.length})
                      </h3>
                      {phase.functionalRequirements.length === 0 ? (
                        <p className="text-[12px] text-[var(--muted)]">
                          {t("phases.noLinkedFrs")}
                        </p>
                      ) : (
                        <ul className="divide-y divide-[var(--border)] rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--panel)]">
                          {phase.functionalRequirements.map((fr) => (
                            <li key={fr.id} className="px-3.5 py-3">
                              <div className="flex flex-wrap items-center gap-2 text-[13px]">
                                <span className="font-mono text-[12px] font-semibold text-[var(--primary)]">
                                  {fr.funcReqId}
                                </span>
                                <span className="font-medium text-[var(--ink)]">
                                  {fr.title}
                                </span>
                                {fr.pageModule ? (
                                  <Badge className="text-[11px] text-[var(--muted)]">
                                    {fr.pageModule}
                                  </Badge>
                                ) : null}
                              </div>
                              {fr.backlogItems.length > 0 ? (
                                <ul className="mt-2 space-y-1.5 border-l border-[var(--border)] pl-3">
                                  {fr.backlogItems.map((pbi) => {
                                    const activeTasks = pbi.tasks.filter(
                                      (tk) => tk.status !== "CANCELLED",
                                    );
                                    const doneCount = activeTasks.filter(
                                      (tk) => tk.status === "DONE",
                                    ).length;
                                    return (
                                      <li
                                        key={pbi.id}
                                        className="flex flex-wrap items-center justify-between gap-2 text-[12px]"
                                      >
                                        <div className="min-w-0">
                                          <HoverPrefetchLink
                                            href={`/backlog/${pbi.id}`}
                                            className="font-mono font-medium text-[var(--primary)] hover:underline"
                                          >
                                            {pbi.code}
                                          </HoverPrefetchLink>{" "}
                                          <span className="text-[var(--ink)]">
                                            {pbi.title}
                                          </span>
                                        </div>
                                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--muted)] tabular-nums">
                                          {pbi.sprint ? (
                                            <HoverPrefetchLink
                                              href={`/sprints/${pbi.sprint.id}`}
                                              className="hover:text-[var(--primary)] hover:underline"
                                            >
                                              {pbi.sprint.name}
                                            </HoverPrefetchLink>
                                          ) : null}
                                          <span>
                                            {doneCount}/{activeTasks.length}{" "}
                                            {t("phases.tasksLabel")}
                                          </span>
                                          {pbi.storyPoints ? (
                                            <span>{pbi.storyPoints} pts</span>
                                          ) : null}
                                        </div>
                                      </li>
                                    );
                                  })}
                                </ul>
                              ) : (
                                <p className="mt-1 pl-3 text-[12px] text-[var(--muted)]">
                                  {t("requirements.noPbi")}
                                </p>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                ) : null}
              </section>
            );
          })}
        </div>
      )}

      {/* Create / Edit Phase Dialog */}
      {canManage ? (
        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogContent className="flex max-h-[90dvh] w-[min(42rem,calc(100vw-2rem))] flex-col overflow-hidden p-0">
            <div className="border-b border-[var(--border)] px-5 py-4">
              <DialogTitle>
                {editing ? t("phases.editPhase") : t("phases.newPhase")}
              </DialogTitle>
              <DialogDescription>
                {t("phases.dialogSubtitle")}
              </DialogDescription>
            </div>
            <form
              onSubmit={onSubmit}
              className="flex min-h-0 flex-1 flex-col overflow-hidden"
            >
              <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
                <div className="space-y-1.5">
                  <Label htmlFor="phase-name" required>
                    {t("phases.fieldName")}
                  </Label>
                  <Input
                    id="phase-name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={t("phases.namePlaceholder")}
                    required
                    minLength={2}
                    maxLength={120}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="phase-desc">
                    {t("phases.fieldDetail")}
                  </Label>
                  <Textarea
                    id="phase-desc"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    rows={3}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="phase-period">
                    {t("phases.fieldPeriod")}
                  </Label>
                  <DateRangePicker
                    id="phase-period"
                    start={startDate}
                    end={endDate}
                    clearable
                    onChange={({ start, end }) => {
                      setStartDate(start);
                      setEndDate(end);
                    }}
                  />
                </div>

                <div className="space-y-2 border-t border-[var(--border)] pt-4">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="phase-fr-search">
                      {t("phases.fieldLinkedFrs")}
                    </Label>
                    {frIds.length > 0 ? (
                      <span className="text-[11px] font-medium text-[var(--primary)]">
                        {frIds.length}
                      </span>
                    ) : null}
                  </div>
                  {requirements.length === 0 ? (
                    <p className="text-[12px] text-[var(--muted)]">
                      {t("phases.noLinkedFrs")}
                    </p>
                  ) : (
                    <div className="space-y-2">
                      <SearchInput
                        id="phase-fr-search"
                        size="sm"
                        value={frSearch}
                        onValueChange={setFrSearch}
                        placeholder={t("requirements.searchPlaceholder")}
                        aria-label={t("requirements.searchPlaceholder")}
                        clearLabel={t("issues.clearSearch")}
                      />
                      <ul className="max-h-48 divide-y divide-[var(--border)] overflow-y-auto rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--panel)]">
                        {filteredFrOptions.map((fr) => {
                          const checked = frIds.includes(fr.id);
                          const otherPhase =
                            fr.phaseId && fr.phaseId !== editing?.id
                              ? phaseNameById.get(fr.phaseId)
                              : null;
                          return (
                            <li key={fr.id}>
                              <label className="flex cursor-pointer items-center gap-2.5 px-3 py-2 text-[13px] transition-colors hover:bg-[var(--hover)]">
                                <Checkbox
                                  checked={checked}
                                  onCheckedChange={() => toggleFr(fr.id)}
                                />
                                <span className="font-mono text-[11px] font-semibold whitespace-nowrap text-[var(--primary)]">
                                  {fr.funcReqId}
                                </span>
                                <span className="min-w-0 flex-1 truncate text-[var(--ink)]">
                                  {fr.title}
                                </span>
                                {otherPhase ? (
                                  <span className="shrink-0 text-[10px] text-[var(--muted)]">
                                    {otherPhase}
                                  </span>
                                ) : null}
                              </label>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  )}
                </div>

                {formError ? (
                  <p role="alert" className="text-[13px] text-[var(--danger)]">
                    {formError}
                  </p>
                ) : null}
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-[var(--border)] bg-[var(--surface)] px-5 py-3">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={pending}
                  onClick={() => setDialogOpen(false)}
                >
                  {t("common.cancel")}
                </Button>
                <Button type="submit" size="sm" disabled={pending}>
                  {pending
                    ? t("common.saving")
                    : editing
                      ? t("common.save")
                      : t("phases.newPhase")}
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      ) : null}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={t("phases.deleteTitle")}
        description={t("phases.deleteBody", {
          name: deleteTarget?.name ?? "",
        })}
        confirmLabel={t("common.delete")}
        cancelLabel={t("common.cancel")}
        danger
        pending={pending}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        onConfirm={onConfirmDelete}
      />
    </div>
  );
}
