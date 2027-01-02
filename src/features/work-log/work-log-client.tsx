"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Check,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { HoverPrefetchLink } from "@/components/hover-prefetch-link";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DateRangePicker } from "@/components/ui/date-range-picker";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { mapApiError, roleLabel, taskStatusLabel } from "@/i18n/labels";
import type { TaskStatus } from "@/lib/pull-task";
import type { PersonalEffortRow } from "@/lib/services/personal-efforts";
import type {
  MyWorkQueueResult,
  WorkLogDetailRow,
  WorkLogReportResult,
  WorkQueueTaskRow,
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

function needsEffortPromptForMove(
  task: WorkQueueTaskRow,
  nextStatus: TaskStatus,
): "dev" | "qa" | null {
  if (nextStatus === "IN_QA" && task.kind === "DEV" && task.developerEffort == null) {
    return "dev";
  }
  if (
    (nextStatus === "DONE" || nextStatus === "FAILED_QA") &&
    task.qaEffort == null
  ) {
    return "qa";
  }
  return null;
}

export function WorkLogClient({
  report,
  workQueue,
  currentUserId,
  currentUserRole,
  todayBangkok,
  editOwnProjectIds = [],
  editAnyProjectIds = [],
  filters,
}: {
  report: WorkLogReportResult;
  workQueue: MyWorkQueueResult;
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
  const [dialogDefaults, setDialogDefaults] = useState<{
    taskId: string | null;
    projectId: string | null;
    title: string;
  }>({ taskId: null, projectId: null, title: "" });
  const [dialogKey, setDialogKey] = useState(0);

  const [deletingPersonal, setDeletingPersonal] =
    useState<PersonalEffortRow | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [claimingTaskId, setClaimingTaskId] = useState<string | null>(null);
  const [movingTaskId, setMovingTaskId] = useState<string | null>(null);
  const [taskView, setTaskView] = useState<"assigned" | "available">(
    workQueue.myIncompleteTasks.length === 0 &&
      workQueue.unassignedTasks.length > 0
      ? "available"
      : "assigned",
  );
  const [pendingStatusMove, setPendingStatusMove] = useState<{
    task: WorkQueueTaskRow;
    nextStatus: TaskStatus;
    effortType: "dev" | "qa";
  } | null>(null);
  const [statusMoveMinutes, setStatusMoveMinutes] = useState("30");

  function openCreateDialog(defaults?: {
    taskId?: string | null;
    projectId?: string | null;
    title?: string;
  }) {
    setEditingPersonal(null);
    setDialogDefaults({
      taskId: defaults?.taskId ?? null,
      projectId: defaults?.projectId ?? null,
      title: defaults?.title ?? "",
    });
    setDialogKey((k) => k + 1);
    setDialogOpen(true);
  }

  function openEditDialog(entry: PersonalEffortRow) {
    setEditingPersonal(entry);
    setDialogDefaults({
      taskId: entry.taskId,
      projectId: entry.projectId,
      title: entry.title,
    });
    setDialogKey((k) => k + 1);
    setDialogOpen(true);
  }

  async function acceptTask(task: WorkQueueTaskRow) {
    setClaimingTaskId(task.id);
    try {
      const res = await fetch(`/api/tasks/${task.id}/claim`, {
        method: "POST",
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
      toast.success(t("workLog.taskAccepted", { code: task.code }));
      router.refresh();
    } catch {
      toast.error(t("errors.updateFailed"));
    } finally {
      setClaimingTaskId(null);
    }
  }

  async function submitTaskStatus(
    task: WorkQueueTaskRow,
    nextStatus: TaskStatus,
    extra?: { effortMinutes?: number; qaEffortMinutes?: number },
  ) {
    setMovingTaskId(task.id);
    try {
      const res = await fetch(`/api/tasks/${task.id}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: nextStatus,
          ...(extra?.effortMinutes != null
            ? { effortMinutes: extra.effortMinutes }
            : {}),
          ...(extra?.qaEffortMinutes != null
            ? { qaEffortMinutes: extra.qaEffortMinutes }
            : {}),
        }),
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
      setPendingStatusMove(null);
      toast.success(
        t("workLog.taskStatusUpdated", {
          code: task.code,
          status: taskStatusLabel(nextStatus, t),
        }),
      );
      router.refresh();
    } catch {
      toast.error(t("errors.updateFailed"));
    } finally {
      setMovingTaskId(null);
    }
  }

  function handleStatusSelect(task: WorkQueueTaskRow, nextStatus: TaskStatus) {
    if (nextStatus === task.status) return;
    const effortType = needsEffortPromptForMove(task, nextStatus);
    if (effortType) {
      setStatusMoveMinutes("30");
      setPendingStatusMove({ task, nextStatus, effortType });
      return;
    }
    void submitTaskStatus(task, nextStatus);
  }

  async function confirmStatusMoveWithEffort(e: React.FormEvent) {
    e.preventDefault();
    if (!pendingStatusMove) return;
    const minutes = Number(statusMoveMinutes);
    if (!Number.isInteger(minutes) || minutes <= 0 || minutes > 10_080) {
      toast.error(t("errors.effortMustBePositive"));
      return;
    }
    await submitTaskStatus(
      pendingStatusMove.task,
      pendingStatusMove.nextStatus,
      pendingStatusMove.effortType === "qa"
        ? { qaEffortMinutes: minutes }
        : { effortMinutes: minutes },
    );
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
      {/* Header */}
      <PageHeader
        title={t("workLog.title")}
        description={t("workLog.subtitle")}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" onClick={() => openCreateDialog()}>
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

      {/* Single-row summary strip */}
      <dl className="grid grid-cols-3 gap-y-3 rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--panel)] px-4 py-3 sm:grid-cols-6 sm:divide-x sm:divide-[var(--border)]">
        <div className="sm:pr-3">
          <dt className="text-[11px] text-[var(--muted)]">
            {t("workLog.totalTime")}
          </dt>
          <dd className="mt-0.5 text-[16px] font-semibold tabular-nums text-[var(--ink)]">
            {formatMinutesAsHours(report.totals.totalMinutes)}
          </dd>
        </div>
        <div className="sm:px-3">
          <dt className="text-[11px] text-[var(--muted)]">
            {t("workLog.myTime")}
          </dt>
          <dd className="mt-0.5 text-[16px] font-semibold tabular-nums text-[var(--primary)]">
            {formatMinutesAsHours(report.myTotalMinutes)}
          </dd>
        </div>
        <div className="sm:px-3">
          <dt className="text-[11px] text-[var(--muted)]">DEV</dt>
          <dd className="mt-0.5 text-[16px] font-semibold tabular-nums text-[var(--ink)]">
            {formatMinutesAsHours(report.totals.devMinutes)}
          </dd>
        </div>
        <div className="sm:px-3">
          <dt className="text-[11px] text-[var(--muted)]">QA</dt>
          <dd className="mt-0.5 text-[16px] font-semibold tabular-nums text-[var(--ink)]">
            {formatMinutesAsHours(report.totals.qaMinutes)}
          </dd>
        </div>
        <div className="sm:px-3">
          <dt className="text-[11px] text-[var(--muted)]">PM</dt>
          <dd className="mt-0.5 text-[16px] font-semibold tabular-nums text-[var(--ink)]">
            {formatMinutesAsHours(report.totals.pmMinutes)}
          </dd>
        </div>
        <div className="sm:pl-3">
          <dt className="text-[11px] text-[var(--muted)]">
            {t("workLog.personal")}
          </dt>
          <dd className="mt-0.5 text-[16px] font-semibold tabular-nums text-[var(--ink)]">
            {formatMinutesAsHours(report.totals.personalMinutes)}
          </dd>
        </div>
      </dl>

      {/* Borderless filter row */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="w-full sm:w-[230px]">
          <DateRangePicker
            id="wl-date-range"
            start={filters.from}
            end={filters.to}
            onChange={({ start, end }) => apply({ from: start, to: end })}
          />
        </div>
        <Select
          value={filters.projectId || ALL}
          onValueChange={(v) => apply({ projectId: v === ALL ? "" : v })}
        >
          <SelectTrigger
            id="wl-project"
            aria-label={t("tickets.project")}
            className="h-8 w-full bg-[var(--panel)] text-[13px] sm:w-[165px]"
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
        <Select
          value={filters.category || ALL}
          onValueChange={(v) => apply({ category: v === ALL ? "" : v })}
        >
          <SelectTrigger
            id="wl-category"
            aria-label={t("workLog.category")}
            className="h-8 w-full bg-[var(--panel)] text-[13px] sm:w-[150px]"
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
        {report.canViewTeam ? (
          <>
            <Select
              value={filters.actorId || ALL}
              onValueChange={(v) => apply({ actorId: v === ALL ? "" : v })}
            >
              <SelectTrigger
                id="wl-person"
                aria-label={t("workLog.person")}
                className="h-8 w-full bg-[var(--panel)] text-[13px] sm:w-[155px]"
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
            <Select
              value={filters.role || ALL}
              onValueChange={(v) => apply({ role: v === ALL ? "" : v })}
            >
              <SelectTrigger
                id="wl-role"
                aria-label={t("workLog.role")}
                className="h-8 w-full bg-[var(--panel)] text-[13px] sm:w-[130px]"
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
          </>
        ) : null}
        {hasFilters ? (
          <HoverPrefetchLink
            href="/work-log"
            className="inline-flex h-8 items-center gap-1 rounded-[var(--radius-control)] px-2 text-[12px] text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            {t("workLog.clear")}
          </HoverPrefetchLink>
        ) : null}
      </div>

      {/* Action-first My Tasks queue */}
      {effectiveTab === "all" || effectiveTab === "personal" ? (
        <section className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-4 border-b border-transparent">
              <button
                type="button"
                onClick={() => setTaskView("assigned")}
                className={cn(
                  "text-[13px] font-semibold transition-colors",
                  taskView === "assigned"
                    ? "text-[var(--ink)]"
                    : "font-medium text-[var(--muted)] hover:text-[var(--ink)]",
                )}
              >
                {t("workLog.myTasksTitle")}
                <span className="ml-1.5 text-[11px] font-normal tabular-nums text-[var(--muted)]">
                  {workQueue.myIncompleteTasks.length}
                </span>
              </button>
              {workQueue.unassignedTasks.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setTaskView("available")}
                  className={cn(
                    "text-[13px] font-semibold transition-colors",
                    taskView === "available"
                      ? "text-[var(--ink)]"
                      : "font-medium text-[var(--muted)] hover:text-[var(--ink)]",
                  )}
                >
                  {t("workLog.unassignedTitle")}
                  <span className="ml-1.5 text-[11px] font-normal tabular-nums text-[var(--muted)]">
                    {workQueue.unassignedTasks.length}
                  </span>
                </button>
              ) : null}
            </div>
          </div>

          {taskView === "assigned" ? (
            workQueue.myIncompleteTasks.length === 0 ? (
              <EmptyState title={t("workLog.myTasksEmpty")} />
            ) : (
              <div className="overflow-x-auto rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--panel)]">
                <table className="min-w-full text-left text-[13px]">
                  <tbody>
                    {workQueue.myIncompleteTasks.map((task) => {
                      const isMoving = movingTaskId === task.id;
                      return (
                        <tr
                          key={task.id}
                          className="border-b border-[var(--border)] last:border-b-0 hover:bg-[var(--hover)]"
                        >
                          <td className="px-3.5 py-2.5 sm:px-4">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <HoverPrefetchLink
                                href={`/tasks/${task.id}`}
                                className="font-mono text-xs font-medium text-[var(--primary)] hover:underline"
                              >
                                {task.code}
                              </HoverPrefetchLink>
                              <span className="font-medium text-[var(--ink)]">
                                {task.title}
                              </span>
                            </div>
                            <p className="mt-0.5 text-[11px] text-[var(--muted)]">
                              {task.projectKey}
                              {task.sprintName ? ` · ${task.sprintName}` : ""}
                              {task.personalMinutes > 0
                                ? ` · ${formatMinutesAsHours(task.personalMinutes)} logged`
                                : ""}
                            </p>
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-right">
                            <div className="inline-flex items-center justify-end gap-2">
                              {task.allowedNextStatuses.length > 0 ? (
                                <Select
                                  value={task.status}
                                  onValueChange={(v) =>
                                    handleStatusSelect(task, v as TaskStatus)
                                  }
                                  disabled={isMoving}
                                >
                                  <SelectTrigger
                                    aria-label={t("workLog.moveStatus")}
                                    className="h-8 w-[148px] bg-[var(--panel)] text-[12px]"
                                  >
                                    <SelectValue />
                                  </SelectTrigger>
                                  <SelectContent>
                                    <SelectItem value={task.status}>
                                      {taskStatusLabel(task.status, t)}
                                    </SelectItem>
                                    {task.allowedNextStatuses.map(
                                      (nextStatus) => (
                                        <SelectItem
                                          key={nextStatus}
                                          value={nextStatus}
                                        >
                                          {taskStatusLabel(nextStatus, t)}
                                        </SelectItem>
                                      ),
                                    )}
                                  </SelectContent>
                                </Select>
                              ) : (
                                <Badge>{taskStatusLabel(task.status, t)}</Badge>
                              )}
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                className="h-8 px-2.5 text-[12px] text-[var(--muted)] hover:text-[var(--ink)]"
                                onClick={() =>
                                  openCreateDialog({
                                    taskId: task.id,
                                    projectId: task.projectId,
                                    title: task.title,
                                  })
                                }
                              >
                                <Plus
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                                {t("workLog.logEffortForTask")}
                              </Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )
          ) : (
            <div className="overflow-x-auto rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--panel)]">
              <table className="min-w-full text-left text-[13px]">
                <tbody>
                  {workQueue.unassignedTasks.map((task) => {
                    const isClaiming = claimingTaskId === task.id;
                    return (
                      <tr
                        key={task.id}
                        className="border-b border-[var(--border)] last:border-b-0 hover:bg-[var(--hover)]"
                      >
                        <td className="px-3.5 py-2.5 sm:px-4">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <HoverPrefetchLink
                              href={`/tasks/${task.id}`}
                              className="font-mono text-xs font-medium text-[var(--primary)] hover:underline"
                            >
                              {task.code}
                            </HoverPrefetchLink>
                            <span className="font-medium text-[var(--ink)]">
                              {task.title}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[11px] text-[var(--muted)]">
                            {task.projectKey} · {taskStatusLabel(task.status, t)}
                            {task.sprintName ? ` · ${task.sprintName}` : ""}
                          </p>
                        </td>
                        <td className="whitespace-nowrap px-3.5 py-2.5 text-right sm:px-4">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-8 text-[12px]"
                            disabled={isClaiming}
                            onClick={() => void acceptTask(task)}
                          >
                            {isClaiming
                              ? t("common.saving")
                              : t("workLog.acceptTask")}
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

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
                <Button
                  type="button"
                  size="sm"
                  onClick={() => openCreateDialog()}
                >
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
                            {entry.taskId && entry.taskCode ? (
                              <HoverPrefetchLink
                                href={`/tasks/${entry.taskId}`}
                                className="inline-flex shrink-0 items-center rounded-[var(--radius-chip)] bg-[var(--primary-soft)] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--primary)] hover:underline"
                                title={entry.taskTitle ?? entry.taskCode}
                              >
                                {entry.taskCode}
                              </HoverPrefetchLink>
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
        tasks={workQueue.linkableTasks}
        defaultTaskId={dialogDefaults.taskId}
        defaultProjectId={dialogDefaults.projectId}
        defaultTitle={dialogDefaults.title}
        onSaved={() => router.refresh()}
      />

      <Dialog
        open={Boolean(pendingStatusMove)}
        onOpenChange={(next) => {
          if (!next) setPendingStatusMove(null);
        }}
      >
        <DialogContent className="w-[min(26rem,calc(100vw-2rem))]">
          <DialogTitle>{t("workLog.statusMoveEffortTitle")}</DialogTitle>
          <DialogDescription>
            {pendingStatusMove
              ? t("workLog.statusMoveEffortDescription", {
                  code: pendingStatusMove.task.code,
                  status: taskStatusLabel(pendingStatusMove.nextStatus, t),
                })
              : ""}
          </DialogDescription>
          <form
            onSubmit={(e) => void confirmStatusMoveWithEffort(e)}
            className="mt-4 space-y-4"
          >
            <div className="space-y-1.5">
              <Label htmlFor="wl-move-effort">
                {t("workLog.durationMinutes")}
              </Label>
              <NumberInput
                id="wl-move-effort"
                min={1}
                max={10_080}
                step={5}
                value={statusMoveMinutes}
                onChange={setStatusMoveMinutes}
                disabled={Boolean(movingTaskId)}
                required
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setPendingStatusMove(null)}
                disabled={Boolean(movingTaskId)}
              >
                {t("common.cancel")}
              </Button>
              <Button type="submit" disabled={Boolean(movingTaskId)}>
                {movingTaskId ? t("common.updating") : t("common.save")}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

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
