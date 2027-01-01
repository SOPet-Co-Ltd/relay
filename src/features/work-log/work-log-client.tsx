"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Pencil, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { HoverPrefetchLink } from "@/components/hover-prefetch-link";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DateRangePicker } from "@/components/ui/date-range-picker";
import { EmptyState } from "@/components/ui/empty-state";
import { Label } from "@/components/ui/label";
import { NumberInput } from "@/components/ui/number-input";
import { PageHeader } from "@/components/ui/page-header";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/components/ui/segmented-control";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PersonalEffortDialog } from "@/features/work-log/personal-effort-dialog";
import { useT } from "@/i18n/locale-provider";
import { mapApiError, roleLabel } from "@/i18n/labels";
import type { PersonalEffortRow } from "@/lib/services/personal-efforts";
import type {
  WorkLogDetailRow,
  WorkLogReportResult,
} from "@/lib/services/work-logs";
import { PERSONAL_EFFORT_CATEGORIES } from "@/lib/validators";
import {
  PERSONAL_EFFORT_NO_PROJECT,
  formatMinutesAsHours,
} from "@/lib/work-log-report";
import { cn } from "@/lib/utils";
import type { AppRole } from "@/lib/types";

const ALL = "__all__";
const ROLE_OPTIONS: AppRole[] = ["DEVELOPER", "QA", "PM", "ADMIN"];

type WorkLogTab = "all" | "personal" | "tasks";

type WorkLogFilters = {
  from: string;
  to: string;
  projectId: string;
  actorId: string;
  role: string;
  category: string;
  tab: WorkLogTab;
};

function buildHref(
  filters: Partial<WorkLogFilters> & { page?: number; pPage?: number },
): string {
  const q = new URLSearchParams();
  if (filters.from) q.set("from", filters.from);
  if (filters.to) q.set("to", filters.to);
  if (filters.projectId) q.set("project", filters.projectId);
  if (filters.actorId) q.set("actor", filters.actorId);
  if (filters.role) q.set("role", filters.role);
  if (filters.category) q.set("category", filters.category);
  if (filters.tab && filters.tab !== "all") q.set("tab", filters.tab);
  if (filters.page && filters.page > 1) q.set("page", String(filters.page));
  if (filters.pPage && filters.pPage > 1) q.set("pPage", String(filters.pPage));
  const s = q.toString();
  return s ? `/work-log?${s}` : "/work-log";
}

export function WorkLogClient({
  report,
  currentUserId,
  currentUserRole,
  todayBangkok,
  editOwnProjectIds = [],
  editAnyProjectIds = [],
  filters,
}: {
  report: WorkLogReportResult;
  currentUserId: string;
  currentUserRole: AppRole;
  todayBangkok: string;
  editOwnProjectIds?: string[] | null;
  editAnyProjectIds?: string[] | null;
  filters: WorkLogFilters;
}) {
  const t = useT();
  const router = useRouter();
  const [editingLogId, setEditingLogId] = useState<string | null>(null);
  const [editingMinutes, setEditingMinutes] = useState("");
  const [saving, setSaving] = useState(false);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingPersonal, setEditingPersonal] =
    useState<PersonalEffortRow | null>(null);
  const [dialogKey, setDialogKey] = useState(0);

  const [deletingPersonal, setDeletingPersonal] =
    useState<PersonalEffortRow | null>(null);
  const [deleting, setDeleting] = useState(false);

  function openCreateDialog() {
    setEditingPersonal(null);
    setDialogKey((k) => k + 1);
    setDialogOpen(true);
  }

  function openEditDialog(entry: PersonalEffortRow) {
    setEditingPersonal(entry);
    setDialogKey((k) => k + 1);
    setDialogOpen(true);
  }

  function canEditTaskRow(log: WorkLogDetailRow): boolean {
    if (log.projectStatus !== "ACTIVE") return false;
    if (editAnyProjectIds === null || editAnyProjectIds.includes(log.projectId)) {
      return true;
    }
    return (
      log.actorId === currentUserId &&
      (editOwnProjectIds === null || editOwnProjectIds.includes(log.projectId))
    );
  }

  function canManagePersonalRow(entry: PersonalEffortRow): boolean {
    return entry.userId === currentUserId || currentUserRole === "ADMIN";
  }

  async function saveEffort(log: WorkLogDetailRow) {
    const minutes = Number(editingMinutes);
    if (!Number.isInteger(minutes) || minutes <= 0 || minutes > 10_080) {
      toast.error(t("errors.effortMustBePositive"));
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`/api/tasks/${log.taskId}/work-logs/${log.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ effortMinutes: minutes }),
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
      setEditingLogId(null);
      toast.success(t("toasts.effortUpdated"));
      router.refresh();
    } catch {
      toast.error(t("errors.updateFailed"));
    } finally {
      setSaving(false);
    }
  }

  async function confirmDeletePersonal() {
    if (!deletingPersonal) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/personal-efforts/${deletingPersonal.id}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(
          mapApiError(
            typeof data.error === "string"
              ? data.error
              : t("errors.deleteFailed"),
            t,
          ),
        );
        return;
      }
      toast.success(t("toasts.personalEffortDeleted"));
      setDeletingPersonal(null);
      router.refresh();
    } catch {
      toast.error(t("errors.deleteFailed"));
    } finally {
      setDeleting(false);
    }
  }

  const hasFilters = Boolean(
    filters.from ||
      filters.to ||
      filters.projectId ||
      filters.actorId ||
      filters.role ||
      filters.category,
  );
  const isMineOnly = filters.actorId === currentUserId;
  const effectiveTab: WorkLogTab = report.canViewTeam
    ? filters.tab
    : "personal";
  const showPersonalSection =
    effectiveTab === "all" || effectiveTab === "personal";
  const showTaskSection =
    report.canViewTeam && (effectiveTab === "all" || effectiveTab === "tasks");

  const projectOptions = report.canViewTeam ? report.projects : report.myProjects;

  function apply(next: Partial<WorkLogFilters>) {
    router.push(buildHref({ ...filters, ...next }));
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title={t("workLog.title")}
        description={t("workLog.subtitle")}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" onClick={openCreateDialog}>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              {t("workLog.logPersonalEffort")}
            </Button>
            {report.canViewTeam ? (
              <div className="inline-flex items-center gap-0.5 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--panel)] p-0.5">
                <HoverPrefetchLink
                  href={buildHref({ ...filters, actorId: "" })}
                  className={cn(
                    "rounded-[calc(var(--radius-control)-2px)] px-3 py-1 text-[12px] font-medium transition-colors",
                    !isMineOnly
                      ? "bg-[var(--primary-soft)] text-[var(--primary)]"
                      : "text-[var(--muted)] hover:text-[var(--ink)]",
                  )}
                >
                  {t("workLog.everyone")}
                </HoverPrefetchLink>
                <HoverPrefetchLink
                  href={buildHref({ ...filters, actorId: currentUserId })}
                  className={cn(
                    "rounded-[calc(var(--radius-control)-2px)] px-3 py-1 text-[12px] font-medium transition-colors",
                    isMineOnly
                      ? "bg-[var(--primary-soft)] text-[var(--primary)]"
                      : "text-[var(--muted)] hover:text-[var(--ink)]",
                  )}
                >
                  {t("workLog.myTime")}
                </HoverPrefetchLink>
              </div>
            ) : null}
          </div>
        }
      />

      {/* Filter toolbar */}
      <div className="grid grid-cols-1 gap-3 rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--surface)] p-3.5 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-end">
        <div className="w-full space-y-1 lg:w-[240px]">
          <Label htmlFor="wl-date-range" className="text-[11px]">
            {t("workLog.fromDate")} – {t("workLog.toDate")}
          </Label>
          <DateRangePicker
            id="wl-date-range"
            start={filters.from}
            end={filters.to}
            onChange={({ start, end }) => apply({ from: start, to: end })}
          />
        </div>
        <div className="w-full space-y-1 lg:w-auto">
          <Label htmlFor="wl-project" className="text-[11px]">
            {t("tickets.project")}
          </Label>
          <Select
            value={filters.projectId || ALL}
            onValueChange={(v) => apply({ projectId: v === ALL ? "" : v })}
          >
            <SelectTrigger
              id="wl-project"
              className="h-[var(--control-h)] w-full bg-[var(--panel)] text-[13px] lg:h-8 lg:w-[175px]"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>{t("workLog.allProjects")}</SelectItem>
              <SelectItem value={PERSONAL_EFFORT_NO_PROJECT}>
                {t("workLog.noProject")}
              </SelectItem>
              {projectOptions.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.key} · {p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="w-full space-y-1 lg:w-auto">
          <Label htmlFor="wl-category" className="text-[11px]">
            {t("workLog.category")}
          </Label>
          <Select
            value={filters.category || ALL}
            onValueChange={(v) => apply({ category: v === ALL ? "" : v })}
          >
            <SelectTrigger
              id="wl-category"
              className="h-[var(--control-h)] w-full bg-[var(--panel)] text-[13px] lg:h-8 lg:w-[155px]"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>{t("workLog.allCategories")}</SelectItem>
              {PERSONAL_EFFORT_CATEGORIES.map((cat) => (
                <SelectItem key={cat} value={cat}>
                  {t(`workLog.categories.${cat}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {report.canViewTeam ? (
          <>
            <div className="w-full space-y-1 lg:w-auto">
              <Label htmlFor="wl-person" className="text-[11px]">
                {t("workLog.person")}
              </Label>
              <Select
                value={filters.actorId || ALL}
                onValueChange={(v) => apply({ actorId: v === ALL ? "" : v })}
              >
                <SelectTrigger
                  id="wl-person"
                  className="h-[var(--control-h)] w-full bg-[var(--panel)] text-[13px] lg:h-8 lg:w-[165px]"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>{t("workLog.everyone")}</SelectItem>
                  {report.users.map((u) => (
                    <SelectItem key={u.id} value={u.id}>
                      {u.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="w-full space-y-1 lg:w-auto">
              <Label htmlFor="wl-role" className="text-[11px]">
                {t("workLog.role")}
              </Label>
              <Select
                value={filters.role || ALL}
                onValueChange={(v) => apply({ role: v === ALL ? "" : v })}
              >
                <SelectTrigger
                  id="wl-role"
                  className="h-[var(--control-h)] w-full bg-[var(--panel)] text-[13px] lg:h-8 lg:w-[135px]"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>{t("workLog.allRoles")}</SelectItem>
                  {ROLE_OPTIONS.map((r) => (
                    <SelectItem key={r} value={r}>
                      {roleLabel(r, t)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </>
        ) : null}
        {hasFilters ? (
          <HoverPrefetchLink
            href="/work-log"
            className="inline-flex h-[var(--control-h)] w-fit items-center gap-1 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--panel)] px-2.5 text-[12px] text-[var(--ink)] hover:bg-[var(--hover)] lg:h-8"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            {t("workLog.clear")}
          </HoverPrefetchLink>
        ) : null}
      </div>

      {/* Summary strip */}
      <dl className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
        <div className="rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--panel)] px-3.5 py-2.5">
          <dt className="text-[11px] font-medium text-[var(--muted)]">
            {t("workLog.totalTime")}
          </dt>
          <dd className="mt-0.5 text-[18px] font-semibold tabular-nums text-[var(--ink)]">
            {formatMinutesAsHours(report.totals.totalMinutes)}
          </dd>
          <dd className="text-[11px] tabular-nums text-[var(--muted)]">
            {report.totals.totalMinutes}m
          </dd>
        </div>
        <div className="rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--panel)] px-3.5 py-2.5">
          <dt className="text-[11px] font-medium text-[var(--muted)]">
            {t("workLog.myTime")}
          </dt>
          <dd className="mt-0.5 text-[18px] font-semibold tabular-nums text-[var(--primary)]">
            {formatMinutesAsHours(report.myTotalMinutes)}
          </dd>
          <dd className="text-[11px] tabular-nums text-[var(--muted)]">
            {report.myTotalMinutes}m
          </dd>
        </div>
        <div className="rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--panel)] px-3.5 py-2.5">
          <dt className="text-[11px] font-medium text-[var(--muted)]">DEV</dt>
          <dd className="mt-0.5 text-[18px] font-semibold tabular-nums text-[var(--ink)]">
            {formatMinutesAsHours(report.totals.devMinutes)}
          </dd>
          <dd className="text-[11px] tabular-nums text-[var(--muted)]">
            {report.totals.devMinutes}m
          </dd>
        </div>
        <div className="rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--panel)] px-3.5 py-2.5">
          <dt className="text-[11px] font-medium text-[var(--muted)]">QA</dt>
          <dd className="mt-0.5 text-[18px] font-semibold tabular-nums text-[var(--ink)]">
            {formatMinutesAsHours(report.totals.qaMinutes)}
          </dd>
          <dd className="text-[11px] tabular-nums text-[var(--muted)]">
            {report.totals.qaMinutes}m
          </dd>
        </div>
        <div className="rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--panel)] px-3.5 py-2.5">
          <dt className="text-[11px] font-medium text-[var(--muted)]">PM</dt>
          <dd className="mt-0.5 text-[18px] font-semibold tabular-nums text-[var(--ink)]">
            {formatMinutesAsHours(report.totals.pmMinutes)}
          </dd>
          <dd className="text-[11px] tabular-nums text-[var(--muted)]">
            {report.totals.pmMinutes}m
          </dd>
        </div>
        <div className="rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--panel)] px-3.5 py-2.5">
          <dt className="text-[11px] font-medium text-[var(--muted)]">
            {t("workLog.personal")}
          </dt>
          <dd className="mt-0.5 text-[18px] font-semibold tabular-nums text-[var(--ink)]">
            {formatMinutesAsHours(report.totals.personalMinutes)}
          </dd>
          <dd className="text-[11px] tabular-nums text-[var(--muted)]">
            {report.totals.personalMinutes}m
          </dd>
        </div>
      </dl>

      {/* View tab switcher */}
      {report.canViewTeam ? (
        <SegmentedControl
          value={effectiveTab}
          onValueChange={(v) => apply({ tab: v as WorkLogTab })}
          className="grid-cols-3"
          aria-label={t("workLog.title")}
        >
          <SegmentedControlItem value="all">
            {t("workLog.tabAll")}
          </SegmentedControlItem>
          <SegmentedControlItem value="personal">
            {t("workLog.tabPersonal")} ({report.totalPersonalLogs})
          </SegmentedControlItem>
          <SegmentedControlItem value="tasks">
            {t("workLog.tabTasks")} ({report.totalLogs})
          </SegmentedControlItem>
        </SegmentedControl>
      ) : null}

      {/* Totals by person */}
      {report.canViewTeam && effectiveTab === "all" ? (
        <section className="space-y-2.5">
          <h2 className="text-[13px] font-semibold text-[var(--ink)]">
            {t("workLog.byPersonTitle")}
          </h2>
          {report.byPerson.length === 0 ? (
            <EmptyState
              title={t("workLog.empty")}
              action={
                hasFilters ? (
                  <HoverPrefetchLink
                    href="/work-log"
                    className={buttonVariants({
                      variant: "secondary",
                      size: "sm",
                    })}
                  >
                    {t("workLog.clear")}
                  </HoverPrefetchLink>
                ) : undefined
              }
            />
          ) : (
            <div className="overflow-x-auto rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--panel)]">
              <table className="min-w-full text-left text-[13px]">
                <thead className="bg-[var(--surface)] text-[11px] font-semibold text-[var(--muted)]">
                  <tr className="border-b border-[var(--border)]">
                    <th className="px-3 py-2.5 sm:px-4">
                      {t("workLog.person")}
                    </th>
                    <th className="hidden px-3 py-2.5 sm:table-cell">
                      {t("workLog.role")}
                    </th>
                    <th className="hidden px-3 py-2.5 text-right md:table-cell">
                      {t("workLog.entriesCount")}
                    </th>
                    <th className="hidden px-3 py-2.5 text-right md:table-cell">
                      DEV
                    </th>
                    <th className="hidden px-3 py-2.5 text-right md:table-cell">
                      QA
                    </th>
                    <th className="hidden px-3 py-2.5 text-right md:table-cell">
                      PM
                    </th>
                    <th className="hidden px-3 py-2.5 text-right md:table-cell">
                      {t("workLog.personal")}
                    </th>
                    <th className="px-3 py-2.5 text-right sm:px-4">
                      {t("workLog.totalTime")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {report.byPerson.map((person) => (
                    <tr
                      key={person.actorId}
                      className={cn(
                        "border-b border-[var(--border)] last:border-b-0",
                        person.actorId === currentUserId &&
                          "bg-[var(--primary-soft)]/30",
                      )}
                    >
                      <td className="px-3 py-2.5 font-medium text-[var(--ink)] sm:px-4">
                        <div>
                          <HoverPrefetchLink
                            href={buildHref({
                              ...filters,
                              actorId: person.actorId,
                            })}
                            className="hover:text-[var(--primary)] hover:underline"
                          >
                            {person.actorName}
                          </HoverPrefetchLink>
                          {person.actorId === currentUserId ? (
                            <span className="ml-1.5 text-[11px] text-[var(--primary)]">
                              ({t("workLog.you")})
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-0.5 text-[11px] font-normal tabular-nums text-[var(--muted)] md:hidden">
                          <span className="sm:hidden">
                            {roleLabel(person.actorRole as AppRole, t)} ·{" "}
                          </span>
                          {person.rounds}×
                          {person.devMinutes > 0
                            ? ` · DEV ${formatMinutesAsHours(person.devMinutes)}`
                            : ""}
                          {person.qaMinutes > 0
                            ? ` · QA ${formatMinutesAsHours(person.qaMinutes)}`
                            : ""}
                          {person.pmMinutes > 0
                            ? ` · PM ${formatMinutesAsHours(person.pmMinutes)}`
                            : ""}
                          {person.personalMinutes > 0
                            ? ` · ${t("workLog.personal")} ${formatMinutesAsHours(person.personalMinutes)}`
                            : ""}
                        </p>
                      </td>
                      <td className="hidden px-3 py-2.5 text-[var(--muted)] sm:table-cell">
                        {roleLabel(person.actorRole as AppRole, t)}
                      </td>
                      <td className="hidden px-3 py-2.5 text-right tabular-nums text-[var(--muted)] md:table-cell">
                        {person.rounds}
                      </td>
                      <td className="hidden px-3 py-2.5 text-right tabular-nums md:table-cell">
                        {person.devMinutes > 0
                          ? formatMinutesAsHours(person.devMinutes)
                          : "—"}
                      </td>
                      <td className="hidden px-3 py-2.5 text-right tabular-nums md:table-cell">
                        {person.qaMinutes > 0
                          ? formatMinutesAsHours(person.qaMinutes)
                          : "—"}
                      </td>
                      <td className="hidden px-3 py-2.5 text-right tabular-nums md:table-cell">
                        {person.pmMinutes > 0
                          ? formatMinutesAsHours(person.pmMinutes)
                          : "—"}
                      </td>
                      <td className="hidden px-3 py-2.5 text-right tabular-nums md:table-cell">
                        {person.personalMinutes > 0
                          ? formatMinutesAsHours(person.personalMinutes)
                          : "—"}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold tabular-nums text-[var(--ink)] sm:px-4">
                        {formatMinutesAsHours(person.totalMinutes)}{" "}
                        <span className="text-[11px] font-normal text-[var(--muted)]">
                          ({person.totalMinutes}m)
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      {/* Personal effort logs */}
      {showPersonalSection ? (
        <section className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[13px] font-semibold text-[var(--ink)]">
              {t("workLog.personalTitle")}
            </h2>
          </div>
          {report.personalLogs.length === 0 ? (
            <EmptyState
              title={t("workLog.personalEmpty")}
              action={
                <Button type="button" size="sm" onClick={openCreateDialog}>
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  {t("workLog.logPersonalEffort")}
                </Button>
              }
            />
          ) : (
            <>
              <div className="overflow-x-auto rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--panel)]">
                <table className="min-w-full text-left text-[13px]">
                  <thead className="bg-[var(--surface)] text-[11px] font-semibold text-[var(--muted)]">
                    <tr className="border-b border-[var(--border)]">
                      <th className="hidden px-4 py-2.5 sm:table-cell">
                        {t("workLog.colDate")}
                      </th>
                      {report.canViewTeam ? (
                        <th className="hidden px-3 py-2.5 md:table-cell">
                          {t("workLog.person")}
                        </th>
                      ) : null}
                      <th className="hidden px-3 py-2.5 sm:table-cell">
                        {t("workLog.colCategory")}
                      </th>
                      <th className="px-3 py-2.5">
                        {t("workLog.colActivity")}
                      </th>
                      <th className="px-3 py-2.5 text-right sm:px-4">
                        {t("workLog.colDuration")}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.personalLogs.map((entry) => (
                      <tr
                        key={entry.id}
                        className="border-b border-[var(--border)] last:border-b-0 hover:bg-[var(--hover)]"
                      >
                        <td className="hidden whitespace-nowrap px-4 py-2.5 text-xs tabular-nums text-[var(--muted)] sm:table-cell">
                          {entry.workedOn}
                        </td>
                        {report.canViewTeam ? (
                          <td className="hidden whitespace-nowrap px-3 py-2.5 text-[var(--ink)] md:table-cell">
                            {entry.userName}
                          </td>
                        ) : null}
                        <td className="hidden whitespace-nowrap px-3 py-2.5 sm:table-cell">
                          <Badge>
                            {t(`workLog.categories.${entry.category}`)}
                          </Badge>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-medium text-[var(--ink)]">
                              {entry.title}
                            </span>
                            {entry.projectKey ? (
                              <span className="inline-flex shrink-0 items-center rounded-[var(--radius-chip)] bg-[var(--surface)] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--muted)]">
                                {entry.projectKey}
                              </span>
                            ) : null}
                          </div>
                          {entry.note ? (
                            <p className="mt-0.5 max-w-[34rem] truncate text-xs text-[var(--muted)]">
                              {entry.note}
                            </p>
                          ) : null}
                          <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-[var(--muted)] sm:hidden">
                            <span className="tabular-nums">
                              {entry.workedOn}
                            </span>
                            <span>·</span>
                            <span>
                              {t(`workLog.categories.${entry.category}`)}
                            </span>
                            {report.canViewTeam ? (
                              <>
                                <span>·</span>
                                <span>{entry.userName}</span>
                              </>
                            ) : null}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold tabular-nums text-[var(--ink)] sm:px-4">
                          <span className="inline-flex items-center justify-end gap-1">
                            <span>
                              {formatMinutesAsHours(entry.effortMinutes)}{" "}
                              <span className="text-[11px] font-normal text-[var(--muted)]">
                                ({entry.effortMinutes}m)
                              </span>
                            </span>
                            {canManagePersonalRow(entry) ? (
                              <>
                                <Button
                                  type="button"
                                  size="icon"
                                  variant="ghost"
                                  className="h-7 w-7 shrink-0 text-[var(--muted)] hover:text-[var(--ink)]"
                                  aria-label={t("workLog.editPersonalEffort")}
                                  title={t("workLog.editPersonalEffort")}
                                  onClick={() => openEditDialog(entry)}
                                >
                                  <Pencil
                                    className="h-3.5 w-3.5"
                                    aria-hidden="true"
                                  />
                                </Button>
                                <Button
                                  type="button"
                                  size="icon"
                                  variant="ghost"
                                  className="h-7 w-7 shrink-0 text-[var(--muted)] hover:text-[var(--danger)]"
                                  aria-label={t("workLog.deletePersonalEffort")}
                                  title={t("workLog.deletePersonalEffort")}
                                  onClick={() => setDeletingPersonal(entry)}
                                >
                                  <Trash2
                                    className="h-3.5 w-3.5"
                                    aria-hidden="true"
                                  />
                                </Button>
                              </>
                            ) : null}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {report.personalTotalPages > 1 ? (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-[var(--muted)]">
                  <span>
                    {t("common.showingRangeOf", {
                      from: (report.personalPage - 1) * report.pageSize + 1,
                      to: Math.min(
                        report.personalPage * report.pageSize,
                        report.totalPersonalLogs,
                      ),
                      total: report.totalPersonalLogs,
                    })}
                  </span>
                  <div className="flex items-center gap-2">
                    {report.personalPage > 1 ? (
                      <HoverPrefetchLink
                        href={buildHref({
                          ...filters,
                          pPage: report.personalPage - 1,
                        })}
                        className="rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--panel)] px-2.5 py-1 text-[var(--ink)] hover:bg-[var(--hover)]"
                      >
                        {t("common.previous")}
                      </HoverPrefetchLink>
                    ) : (
                      <span className="rounded-[var(--radius-control)] border border-[var(--border)] px-2.5 py-1 opacity-50">
                        {t("common.previous")}
                      </span>
                    )}
                    <span className="tabular-nums">
                      {t("common.pageOf", {
                        page: report.personalPage,
                        totalPages: report.personalTotalPages,
                      })}
                    </span>
                    {report.personalPage < report.personalTotalPages ? (
                      <HoverPrefetchLink
                        href={buildHref({
                          ...filters,
                          pPage: report.personalPage + 1,
                        })}
                        className="rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--panel)] px-2.5 py-1 text-[var(--ink)] hover:bg-[var(--hover)]"
                      >
                        {t("common.next")}
                      </HoverPrefetchLink>
                    ) : (
                      <span className="rounded-[var(--radius-control)] border border-[var(--border)] px-2.5 py-1 opacity-50">
                        {t("common.next")}
                      </span>
                    )}
                  </div>
                </div>
              ) : null}
            </>
          )}
        </section>
      ) : null}

      {/* Detailed task work log entries */}
      {showTaskSection && report.logs.length > 0 ? (
        <section className="space-y-2.5">
          <h2 className="text-[13px] font-semibold text-[var(--ink)]">
            {t("workLog.entriesTitle")}
          </h2>
          <div className="overflow-x-auto rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--panel)]">
            <table className="min-w-full text-left text-[13px]">
              <thead className="bg-[var(--surface)] text-[11px] font-semibold text-[var(--muted)]">
                <tr className="border-b border-[var(--border)]">
                  <th className="hidden px-4 py-2.5 md:table-cell">
                    {t("workLog.colDate")}
                  </th>
                  <th className="px-3 py-2.5">{t("workLog.person")}</th>
                  <th className="hidden px-3 py-2.5 sm:table-cell">
                    {t("workLog.colAction")}
                  </th>
                  <th className="hidden px-3 py-2.5 sm:table-cell">
                    {t("workLog.colTask")}
                  </th>
                  <th className="hidden px-3 py-2.5 md:table-cell">
                    {t("workLog.colNote")}
                  </th>
                  <th className="px-3 py-2.5 text-right sm:px-4">
                    {t("workLog.colDuration")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {report.logs.map((log) => (
                  <tr
                    key={log.id}
                    className="border-b border-[var(--border)] last:border-b-0 hover:bg-[var(--hover)]"
                  >
                    <td className="hidden whitespace-nowrap px-4 py-2.5 text-xs tabular-nums text-[var(--muted)] md:table-cell">
                      {log.createdAt.slice(0, 16).replace("T", " ")}
                    </td>
                    <td className="px-3 py-2.5 font-medium text-[var(--ink)] sm:whitespace-nowrap">
                      <div>{log.actorName}</div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] font-normal text-[var(--muted)] md:hidden">
                        <span className="tabular-nums">
                          {log.createdAt.slice(0, 16).replace("T", " ")}
                        </span>
                        <span className="sm:hidden">
                          · #{log.round} {t(`tasks.workLogAction.${log.action}`)}
                        </span>
                        <span className="font-mono sm:hidden">
                          ·{" "}
                          <HoverPrefetchLink
                            href={`/tasks/${log.taskId}`}
                            className="text-[var(--primary)] hover:underline"
                          >
                            {log.taskCode}
                          </HoverPrefetchLink>
                        </span>
                      </div>
                    </td>
                    <td className="hidden whitespace-nowrap px-3 py-2.5 text-xs sm:table-cell">
                      <span className="mr-1 font-mono text-[var(--muted)]">
                        #{log.round}
                      </span>
                      {t(`tasks.workLogAction.${log.action}`)}
                    </td>
                    <td className="hidden whitespace-nowrap px-3 py-2.5 font-mono text-xs sm:table-cell">
                      <HoverPrefetchLink
                        href={`/tasks/${log.taskId}`}
                        className="text-[var(--primary)] hover:underline"
                      >
                        {log.taskCode}
                      </HoverPrefetchLink>{" "}
                      <span className="text-[var(--muted)]">·</span>{" "}
                      <HoverPrefetchLink
                        href={`/backlog/${log.backlogItemId}`}
                        className="text-[var(--muted)] hover:text-[var(--ink)] hover:underline"
                      >
                        {log.backlogCode}
                      </HoverPrefetchLink>
                    </td>
                    <td className="hidden max-w-[18rem] truncate px-3 py-2.5 text-xs text-[var(--muted)] md:table-cell">
                      {log.note || "—"}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold tabular-nums text-[var(--ink)] sm:px-4">
                      {editingLogId === log.id ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            void saveEffort(log);
                          }}
                          className="inline-flex items-center justify-end gap-1"
                        >
                          <NumberInput
                            className="w-24"
                            min={1}
                            max={10_080}
                            step={1}
                            value={editingMinutes}
                            onChange={setEditingMinutes}
                            aria-label={t("workLog.colDuration")}
                            disabled={saving}
                          />
                          <Button
                            type="submit"
                            size="icon"
                            variant="secondary"
                            className="h-8 w-8 shrink-0"
                            disabled={saving}
                            aria-label={t("common.save")}
                            title={t("common.save")}
                          >
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8 shrink-0"
                            disabled={saving}
                            aria-label={t("common.cancel")}
                            title={t("common.cancel")}
                            onClick={() => setEditingLogId(null)}
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                          </Button>
                        </form>
                      ) : (
                        <span className="inline-flex items-center justify-end gap-1.5">
                          <span>{log.effortMinutes}m</span>
                          {canEditTaskRow(log) ? (
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="h-7 w-7 shrink-0 text-[var(--muted)] hover:text-[var(--ink)]"
                              aria-label={t("tasks.editEffort")}
                              title={t("tasks.editEffort")}
                              onClick={() => {
                                setEditingLogId(log.id);
                                setEditingMinutes(String(log.effortMinutes));
                              }}
                            >
                              <Pencil
                                className="h-3.5 w-3.5"
                                aria-hidden="true"
                              />
                            </Button>
                          ) : null}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {report.totalPages > 1 ? (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-[var(--muted)]">
              <span>
                {t("common.showingRangeOf", {
                  from: (report.page - 1) * report.pageSize + 1,
                  to: Math.min(
                    report.page * report.pageSize,
                    report.totalLogs,
                  ),
                  total: report.totalLogs,
                })}
              </span>
              <div className="flex items-center gap-2">
                {report.page > 1 ? (
                  <HoverPrefetchLink
                    href={buildHref({ ...filters, page: report.page - 1 })}
                    className="rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--panel)] px-2.5 py-1 text-[var(--ink)] hover:bg-[var(--hover)]"
                  >
                    {t("common.previous")}
                  </HoverPrefetchLink>
                ) : (
                  <span className="rounded-[var(--radius-control)] border border-[var(--border)] px-2.5 py-1 opacity-50">
                    {t("common.previous")}
                  </span>
                )}
                <span className="tabular-nums">
                  {t("common.pageOf", {
                    page: report.page,
                    totalPages: report.totalPages,
                  })}
                </span>
                {report.page < report.totalPages ? (
                  <HoverPrefetchLink
                    href={buildHref({ ...filters, page: report.page + 1 })}
                    className="rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--panel)] px-2.5 py-1 text-[var(--ink)] hover:bg-[var(--hover)]"
                  >
                    {t("common.next")}
                  </HoverPrefetchLink>
                ) : (
                  <span className="rounded-[var(--radius-control)] border border-[var(--border)] px-2.5 py-1 opacity-50">
                    {t("common.next")}
                  </span>
                )}
              </div>
            </div>
          ) : null}
        </section>
      ) : null}

      <PersonalEffortDialog
        key={dialogKey}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        entry={editingPersonal}
        defaultDate={todayBangkok}
        projects={report.myProjects}
        onSaved={() => router.refresh()}
      />

      <ConfirmDialog
        open={Boolean(deletingPersonal)}
        onOpenChange={(next) => {
          if (!next) setDeletingPersonal(null);
        }}
        title={t("workLog.deletePersonalEffort")}
        description={
          deletingPersonal
            ? t("workLog.deletePersonalEffortConfirm", {
                title: deletingPersonal.title,
              })
            : undefined
        }
        confirmLabel={t("common.delete")}
        cancelLabel={t("common.cancel")}
        danger
        pending={deleting}
        onConfirm={() => void confirmDeletePersonal()}
      />
    </div>
  );
}
