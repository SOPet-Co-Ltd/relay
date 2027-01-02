"use client";

import { FormEvent, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Check, Pencil, UserMinus, UserPlus, X } from "lucide-react";
import { toast } from "sonner";
import { HoverPrefetchLink } from "@/components/hover-prefetch-link";
import { ProjectContextSync } from "@/components/layout/active-project-context";
import { SeverityBadge } from "@/components/severity-badge";
import { StatusBadge } from "@/components/status-badge";
import { TestCaseSearchSelect } from "@/components/test-case-search-select";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Button, buttonVariants } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  DetailCard,
  DetailLayout,
  DetailRow,
} from "@/components/ui/detail-layout";
import {
  FormCardBody,
  FormCardFooter,
  FormCardHeader,
  formCardClassName,
} from "@/components/ui/form-card";
import { Input } from "@/components/ui/input";
import { NumberInput } from "@/components/ui/number-input";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/ui/page-header";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { TicketUserOption } from "@/lib/services/ticket-users";
import { useT } from "@/i18n/locale-provider";
import { mapApiError } from "@/i18n/labels";
import {
  canSendBackToBugOwner,
  defaultTaskDetails,
  visibleTaskTitle,
} from "@/lib/create-task";
import {
  defaultPermissionsForRole,
  hasPermission,
  type IamPermission,
} from "@/lib/iam";
import {
  canAssignTaskWithIam,
  canClaimTaskWithIam,
  canDeleteTaskWithIam,
  canEditTaskEffortWithIam,
  canEditWorkLogEffortWithIam,
  canHandoffToQaWithIam,
  canManageTaskGitWithIam,
  canReleaseTaskWithIam,
  canUpdateTaskWithIam,
} from "@/lib/permissions";
import { isQaWorkLogEntry } from "@/lib/task-work-log";
import type { ProjectRepositoryView } from "@/lib/services/github";
import type { AppRole } from "@/lib/types";
import { cn } from "@/lib/utils";
import type { TaskDetail, TaskLinkedTestCase } from "./task-types";
import { TaskGivenInfo } from "./task-given-info";
import { TaskGitPanel } from "./task-git-panel";

const NONE = "__none__";

export function TaskDetailClient({
  task,
  users = [],
  userId,
  userRole,
  permissions,
  repositories = [],
  releases = [],
  chatSlot,
}: {
  task: TaskDetail;
  users?: TicketUserOption[];
  userId: string;
  userRole: AppRole;
  permissions?: IamPermission[];
  repositories?: ProjectRepositoryView[];
  releases?: Array<{
    id: string;
    name: string;
    releaseDate: string | null;
    status: string;
  }>;
  chatSlot?: ReactNode;
}) {
  const t = useT();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [linking, setLinking] = useState(false);
  const [devEffortMinutes, setDevEffortMinutes] = useState(
    task.effortMinutes != null ? String(task.effortMinutes) : "30",
  );
  const [qaEffortMinutes, setQaEffortMinutes] = useState(
    task.effortMinutes != null ? String(task.effortMinutes) : "30",
  );
  const [qaNote, setQaNote] = useState("");
  const [qaFailConfirmOpen, setQaFailConfirmOpen] = useState(false);
  const [qaTargetDevTaskId, setQaTargetDevTaskId] = useState<string | null>(
    null,
  );
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editingLogId, setEditingLogId] = useState<string | null>(null);
  const [editingLogMinutes, setEditingLogMinutes] = useState("");
  const [editingSidebarField, setEditingSidebarField] = useState<
    "dev" | "qa" | null
  >(null);
  const [editingSidebarMinutes, setEditingSidebarMinutes] = useState("");
  const [effortSaving, setEffortSaving] = useState(false);
  const [title, setTitle] = useState(task.title ?? "");
  const [details, setDetails] = useState(task.description ?? "");
  const [relatedLinks, setRelatedLinks] = useState(
    (task.relatedLinks ?? []).join("\n"),
  );

  const effectivePermissions =
    permissions ?? defaultPermissionsForRole(userRole);
  const canResult = hasPermission(effectivePermissions, "tasks.qa_review");
  const canPull = hasPermission(effectivePermissions, "tasks.create");
  const isEvaluating = task.status === "EVALUATING";
  const isLockedByQa =
    isEvaluating && task.kind !== "QA" && userRole !== "ADMIN";
  const canEdit =
    !isLockedByQa &&
    canUpdateTaskWithIam(effectivePermissions, task.ownerId, userId);
  const canDelete =
    !isLockedByQa &&
    canDeleteTaskWithIam(effectivePermissions, task.ownerId, userId);
  const checkItems = task.qaCheckItems ?? [];
  const unresolvedCheckItems = checkItems.filter(
    (item) => item.status === "PENDING" || item.status === "EVALUATING",
  );
  const isMultiCheckQa = task.kind === "QA" && unresolvedCheckItems.length > 1;
  const linkedQaTasksMap = new Map<string, { id: string; code: string }>();
  for (const ft of task.followUpTasks ?? []) {
    linkedQaTasksMap.set(ft.id, { id: ft.id, code: ft.code });
  }
  for (const target of task.qaCheckTargets ?? []) {
    linkedQaTasksMap.set(target.qaTask.id, {
      id: target.qaTask.id,
      code: target.qaTask.code,
    });
  }
  const linkedQaTasks = [...linkedQaTasksMap.values()];
  const qaReadyToClaim =
    task.kind !== "QA" ||
    (task.status === "IN_QA" &&
      (checkItems.length > 0
        ? checkItems.every((item) => item.devTask.status === "IN_QA")
        : task.sourceTask == null || task.sourceTask.status === "IN_QA"));
  const canClaim =
    qaReadyToClaim && canClaimTaskWithIam(effectivePermissions, task.ownerId);
  const canRelease =
    !isLockedByQa &&
    canReleaseTaskWithIam(effectivePermissions, task.ownerId, userId);
  const canAssign =
    !isLockedByQa &&
    canAssignTaskWithIam(effectivePermissions, task.ownerId, userId);
  const canLinkCases =
    hasPermission(effectivePermissions, "test_cases.edit") ||
    hasPermission(effectivePermissions, "test_cases.create");
  const canManageGit =
    !isLockedByQa &&
    canManageTaskGitWithIam(effectivePermissions, task.ownerId, userId);
  const canSyncGit = hasPermission(effectivePermissions, "git.sync_task");
  const canManageReleases = hasPermission(
    effectivePermissions,
    "releases.manage",
  );
  const effectiveRelease = task.release ?? task.backlogItem.release ?? null;
  const releaseLocked = effectiveRelease?.status === "SHIPPED";
  const releaseOptions =
    effectiveRelease && !releases.some((r) => r.id === effectiveRelease.id)
      ? [effectiveRelease, ...releases]
      : releases;
  const canHandoffQa = canHandoffToQaWithIam(
    effectivePermissions,
    task.ownerId,
    userId,
  );
  const showUatPending =
    task.kind !== "QA" && task.status === "DEPLOY_UAT_PENDING";
  const isBugBackToOwner = canSendBackToBugOwner({
    backlogItemKind: task.backlogItem.kind,
    createdByRole: task.backlogItem.createdBy?.role,
    createdById: task.backlogItem.createdById ?? task.backlogItem.createdBy?.id,
  });
  const missingQaTestCases =
    task.kind === "QA" && task.testCases.length === 0;
  const hasNotRunTestCases =
    task.kind === "QA" &&
    task.testCases.some((tc) => tc.status === "NOT_RUN");
  const showComplete =
    canEdit &&
    task.kind !== "QA" &&
    (task.status === "IN_PROGRESS" || task.status === "TODO");
  const defaultCopiedDetails = defaultTaskDetails({
    ...task.backlogItem,
    description: task.backlogItem.description ?? "",
  }).trim();
  const hasCustomDetails =
    task.description.trim().length > 0 &&
    task.description.trim() !== defaultCopiedDetails;
  const hasLinks = (task.relatedLinks ?? []).length > 0;
  const showResult =
    canResult &&
    (task.status === "EVALUATING" ||
      task.status === "IN_QA" ||
      (task.kind === "QA" && task.status === "IN_PROGRESS"));
  const showRePull =
    (canPull || task.ownerId === userId) && task.status === "FAILED_QA";

  async function postJson(
    url: string,
    body: unknown,
    successKey: string,
    fallback: string,
  ) {
    setPending(true);
    setError(null);
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    setPending(false);
    if (!res.ok) {
      setError(
        mapApiError(typeof data.error === "string" ? data.error : fallback, t),
      );
      return false;
    }
    toast.success(t(successKey));
    router.refresh();
    return true;
  }

  async function onSaveFields(e: FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    const links = relatedLinks
      .split("\n")
      .map((value) => value.trim())
      .filter(Boolean);
    const res = await fetch(`/api/tasks/${task.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title,
        description: details,
        relatedLinks: links,
      }),
    });
    const data = await res.json().catch(() => ({}));
    setPending(false);
    if (!res.ok) {
      setError(
        mapApiError(
          typeof data.error === "string"
            ? data.error
            : t("errors.updateFailed"),
          t,
        ),
      );
      return;
    }
    toast.success(t("toasts.taskUpdated"));
    setIsEditing(false);
    router.refresh();
  }

  function onToggleEdit() {
    if (isEditing) {
      setTitle(task.title ?? "");
      setDetails(task.description ?? "");
      setRelatedLinks((task.relatedLinks ?? []).join("\n"));
      setError(null);
      setIsEditing(false);
    } else {
      setIsEditing(true);
    }
  }

  async function onDeleteTask() {
    setPending(true);
    setError(null);
    const res = await fetch(`/api/tasks/${task.id}`, {
      method: "DELETE",
    });
    const data = await res.json().catch(() => ({}));
    setPending(false);
    setDeleteConfirmOpen(false);
    if (!res.ok) {
      setError(
        mapApiError(
          typeof data.error === "string"
            ? data.error
            : t("errors.failedToDeleteTask"),
          t,
        ),
      );
      return;
    }
    toast.success(t("toasts.taskDeleted"));
    router.push(`/backlog/${task.backlogItem.id}`);
    router.refresh();
  }

  async function onComplete(e: FormEvent) {
    e.preventDefault();
    const minutes = Number(devEffortMinutes);
    if (!Number.isInteger(minutes) || minutes <= 0) {
      setError(t("errors.qaEffortRequired"));
      return;
    }
    await postJson(
      `/api/tasks/${task.id}/complete`,
      { effortMinutes: minutes },
      "toasts.taskMarkedDeployPending",
      t("errors.failedToCompleteTask"),
    );
  }

  async function onClaim() {
    await postJson(
      `/api/tasks/${task.id}/claim`,
      {},
      "toasts.taskClaimed",
      t("errors.updateFailed"),
    );
  }

  async function onRelease() {
    setPending(true);
    setError(null);
    const res = await fetch(`/api/tasks/${task.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ownerId: null }),
    });
    const data = await res.json().catch(() => ({}));
    setPending(false);
    if (!res.ok) {
      setError(
        mapApiError(
          typeof data.error === "string"
            ? data.error
            : t("errors.updateFailed"),
          t,
        ),
      );
      return;
    }
    toast.success(t("toasts.taskReleased"));
    router.refresh();
  }

  async function onAssign(nextOwnerId: string) {
    if (nextOwnerId === (task.ownerId ?? NONE)) return;
    if (nextOwnerId === NONE) {
      await onRelease();
      return;
    }
    setPending(true);
    setError(null);
    const res = await fetch(`/api/tasks/${task.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ownerId: nextOwnerId }),
    });
    const data = await res.json().catch(() => ({}));
    setPending(false);
    if (!res.ok) {
      setError(
        mapApiError(
          typeof data.error === "string"
            ? data.error
            : t("errors.updateFailed"),
          t,
        ),
      );
      return;
    }
    toast.success(t("toasts.taskAssigned"));
    router.refresh();
  }

  async function onQaResult(
    result: "pass" | "fail",
    explicitTargetDevTaskId?: string | null,
  ) {
    const minutes = Number(qaEffortMinutes);
    if (!Number.isInteger(minutes) || minutes <= 0) {
      setError(t("errors.qaEffortRequired"));
      return;
    }
    if (missingQaTestCases) {
      setError(t("tasks.qaTestCaseRequired"));
      return;
    }
    if (result === "fail" && !qaNote.trim()) {
      setError(t("tasks.qaFailNoteRequired"));
      return;
    }
    const targetDevTaskId =
      explicitTargetDevTaskId ??
      qaTargetDevTaskId ??
      (unresolvedCheckItems.length === 1
        ? unresolvedCheckItems[0].devTaskId
        : undefined);
    setQaFailConfirmOpen(false);
    setQaTargetDevTaskId(null);
    if (result === "fail" && task.kind === "QA") {
      const ok = await postJson(
        `/api/tasks/${task.id}/resend-to-dev`,
        {
          qaEffortMinutes: minutes,
          note: qaNote.trim(),
          ...(targetDevTaskId ? { targetDevTaskId } : {}),
        },
        "toasts.taskResentToDev",
        t("errors.failedToRecordQa"),
      );
      if (ok) {
        setQaNote("");
      }
      return;
    }
    const ok = await postJson(
      `/api/tasks/${task.id}/qa-result`,
      {
        result,
        qaEffortMinutes: minutes,
        note: qaNote.trim() || undefined,
        ...(targetDevTaskId ? { targetDevTaskId } : {}),
      },
      result === "pass" ? "toasts.taskQaPassed" : "toasts.taskQaFailed",
      t("errors.failedToRecordQa"),
    );
    if (ok) {
      setQaNote("");
    }
  }

  async function saveWorkLogEffort(
    logTaskId: string,
    logId: string,
    rawMinutes: string,
  ) {
    const minutes = Number(rawMinutes);
    if (!Number.isInteger(minutes) || minutes <= 0 || minutes > 10_080) {
      const msg = t("errors.effortMustBePositive");
      setError(msg);
      toast.error(msg);
      return;
    }
    setEffortSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/tasks/${logTaskId}/work-logs/${logId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ effortMinutes: minutes }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = mapApiError(
          typeof data.error === "string"
            ? data.error
            : t("errors.updateFailed"),
          t,
        );
        setError(msg);
        toast.error(msg);
        return;
      }
      setEditingLogId(null);
      setEditingSidebarField(null);
      toast.success(t("toasts.effortUpdated"));
      router.refresh();
    } catch {
      const msg = t("errors.updateFailed");
      setError(msg);
      toast.error(msg);
    } finally {
      setEffortSaving(false);
    }
  }

  async function saveLegacyTaskEffort(rawMinutes: string) {
    const minutes = Number(rawMinutes);
    if (!Number.isInteger(minutes) || minutes <= 0 || minutes > 10_080) {
      const msg = t("errors.effortMustBePositive");
      setError(msg);
      toast.error(msg);
      return;
    }
    setEffortSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/tasks/${task.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ effortMinutes: minutes }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = mapApiError(
          typeof data.error === "string"
            ? data.error
            : t("errors.updateFailed"),
          t,
        );
        setError(msg);
        toast.error(msg);
        return;
      }
      setEditingSidebarField(null);
      toast.success(t("toasts.effortUpdated"));
      router.refresh();
    } catch {
      const msg = t("errors.updateFailed");
      setError(msg);
      toast.error(msg);
    } finally {
      setEffortSaving(false);
    }
  }

  const isProjectActive = task.project.status === "ACTIVE";

  function renderSidebarEffortRow(bucket: "dev" | "qa") {
    const rawMinutes =
      bucket === "dev"
        ? (task.developerEffort ??
          (task.developerEffortHours != null
            ? Math.round(task.developerEffortHours * 60)
            : null))
        : (task.qaEffort ??
          (task.qaEffortHours != null
            ? Math.round(task.qaEffortHours * 60)
            : null));
    if (rawMinutes == null) {
      return t("tasks.effortEmpty");
    }

    const taskLogs = (task.workLogs ?? []).filter(
      (log) =>
        log.taskId === task.id &&
        (bucket === "qa"
          ? isQaWorkLogEntry(log, task.kind)
          : !isQaWorkLogEntry(log, task.kind)),
    );
    const editableLogs = taskLogs.filter((log) =>
      canEditWorkLogEffortWithIam(effectivePermissions, log.actor.id, userId),
    );
    const canEditLegacy =
      taskLogs.length === 0 &&
      canEditTaskEffortWithIam(effectivePermissions, task.ownerId, userId) &&
      (bucket === "qa" ? task.kind === "QA" : task.kind !== "QA");
    const canEditBucket =
      isProjectActive && (editableLogs.length > 0 || canEditLegacy);

    if (editingSidebarField === bucket) {
      const targetLog =
        taskLogs.length === 1 && editableLogs.length === 1
          ? editableLogs[0]
          : null;
      return (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (targetLog) {
              void saveWorkLogEffort(
                targetLog.taskId,
                targetLog.id,
                editingSidebarMinutes,
              );
            } else {
              void saveLegacyTaskEffort(editingSidebarMinutes);
            }
          }}
          className="flex flex-wrap items-center gap-1.5"
        >
          <NumberInput
            className="w-24"
            min={1}
            max={10_080}
            step={1}
            value={editingSidebarMinutes}
            onChange={setEditingSidebarMinutes}
            aria-label={t("tasks.colEffort")}
            disabled={effortSaving}
          />
          <Button
            type="submit"
            size="icon"
            variant="secondary"
            className="h-8 w-8 shrink-0"
            disabled={effortSaving}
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
            disabled={effortSaving}
            aria-label={t("common.cancel")}
            title={t("common.cancel")}
            onClick={() => {
              setEditingSidebarField(null);
              setError(null);
            }}
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        </form>
      );
    }

    return (
      <span className="inline-flex items-center gap-1.5">
        <span className="tabular-nums">
          {t("tasks.effortMinutes", { minutes: rawMinutes })}
        </span>
        {canEditBucket ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-6 w-6 shrink-0 text-[var(--muted)] hover:text-[var(--ink)]"
            aria-label={t("tasks.editEffort")}
            title={t("tasks.editEffort")}
            onClick={() => {
              setError(null);
              if (taskLogs.length > 1 && editableLogs.length > 0) {
                const latest = editableLogs[editableLogs.length - 1];
                setEditingSidebarField(null);
                setEditingLogId(latest.id);
                setEditingLogMinutes(String(latest.effortMinutes));
                const el = document.getElementById("task-work-logs");
                if (el && typeof el.scrollIntoView === "function") {
                  el.scrollIntoView({ behavior: "smooth", block: "nearest" });
                }
                return;
              }
              setEditingLogId(null);
              setEditingSidebarField(bucket);
              setEditingSidebarMinutes(
                String(
                  taskLogs.length === 1 && editableLogs.length === 1
                    ? editableLogs[0].effortMinutes
                    : rawMinutes,
                ),
              );
            }}
          >
            <Pencil className="h-3 w-3" aria-hidden="true" />
          </Button>
        ) : null}
      </span>
    );
  }

  async function onRePull() {
    setPending(true);
    setError(null);
    const res = await fetch(`/api/backlog-items/${task.backlogItemId}/tasks`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sourceTaskId: task.id,
        kind: "DEV",
        status: "IN_PROGRESS",
        ownerId: userId,
        allowMultiple: true,
        title: `Fix ${task.backlogItem.code} (${task.code})`,
        description: task.latestQaFailNote
          ? `QA failed (${task.code}): ${task.latestQaFailNote}`
          : undefined,
      }),
    });
    const data = await res.json().catch(() => ({}));
    setPending(false);
    if (!res.ok) {
      setError(
        mapApiError(
          typeof data.error === "string"
            ? data.error
            : t("errors.failedToCreateTask"),
          t,
        ),
      );
      return;
    }
    toast.success(t("toasts.taskPulled"));
    const createdId =
      typeof data.task === "object" && data.task !== null
        ? (data.task as { id?: string }).id
        : undefined;
    if (createdId) {
      router.push(`/tasks/${createdId}`);
    } else {
      router.refresh();
    }
  }

  async function linkExistingTestCase(
    testCase: TaskLinkedTestCase | { id: string },
  ) {
    if (linking) return;
    setLinking(true);
    const res = await fetch(`/api/test-cases/${testCase.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        taskId: task.id,
        backlogItemId: task.backlogItemId,
      }),
    });
    setLinking(false);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      toast.error(
        mapApiError(
          typeof data.error === "string"
            ? data.error
            : "Could not link test case",
          t,
        ),
      );
      return;
    }
    toast.success(t("toasts.testCaseLinked"));
    router.refresh();
  }

  async function unlinkTestCase(testCase: TaskLinkedTestCase) {
    if (linking) return;
    setLinking(true);
    const res = await fetch(`/api/test-cases/${testCase.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        taskId: null,
        backlogItemId: null,
      }),
    });
    setLinking(false);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      toast.error(
        mapApiError(
          typeof data.error === "string"
            ? data.error
            : "Could not unlink test case",
          t,
        ),
      );
      return;
    }
    toast.success(t("toasts.testCaseUnlinked"));
    router.refresh();
  }

  return (
    <div className="space-y-4">
      <ProjectContextSync projectId={task.project.id} />
      <Breadcrumbs
        items={[
          {
            href: `/projects/${task.project.id}/board`,
            label: t("nav.board"),
          },
          ...(task.sprint
            ? [
                {
                  href: `/sprints/${task.sprint.id}`,
                  label: task.sprint.name,
                },
              ]
            : []),
          { label: task.code || t("tasks.entityLabel") },
        ]}
      />

      <PageHeader
        eyebrow={`${t("tasks.entityLabel")} · ${task.project.key} · ${task.code}`}
        title={visibleTaskTitle(
          task.title,
          task.backlogItem.title,
          t("tasks.entityLabel"),
        )}
        description={
          <div className="mt-1 flex flex-wrap items-center gap-2 text-[12px]">
            <span className="rounded-[var(--radius-chip)] border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 font-mono text-[11px] font-medium text-[var(--ink)]">
              {task.kind} · {t("tasks.entityLabel")}
            </span>
            <StatusBadge status={task.status} kind="task" />
            <span className="text-[var(--muted)]">
              {task.owner?.name ?? t("common.unassigned")}
            </span>
          </div>
        }
        actions={
          canEdit || canDelete ? (
            <div className="flex flex-wrap items-center gap-2">
              {canEdit ? (
                <Button
                  type="button"
                  size="sm"
                  variant={isEditing ? "secondary" : "outline"}
                  disabled={pending}
                  onClick={onToggleEdit}
                >
                  {isEditing ? t("common.cancel") : t("tasks.editTask")}
                </Button>
              ) : null}
              {canDelete ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="text-[var(--danger)] hover:text-[var(--danger)]"
                  disabled={pending}
                  onClick={() => setDeleteConfirmOpen(true)}
                >
                  {t("tasks.deleteTask")}
                </Button>
              ) : null}
            </div>
          ) : null
        }
      />

      <ConfirmDialog
        open={deleteConfirmOpen}
        title={t("tasks.deleteConfirmTitle")}
        description={t("tasks.deleteConfirmBody", {
          code: task.code || t("tasks.entityLabel"),
        })}
        confirmLabel={t("tasks.deleteTask")}
        cancelLabel={t("common.cancel")}
        danger
        pending={pending}
        onOpenChange={setDeleteConfirmOpen}
        onConfirm={() => void onDeleteTask()}
      />

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-[13px]">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="text-[12px] text-[var(--muted)]">
            {t("tasks.parentBanner")}
          </span>
          <span className="rounded-[var(--radius-chip)] border border-[var(--border)] bg-[var(--panel)] px-1.5 py-0.5 font-mono text-[11px] font-medium text-[var(--muted)]">
            {task.backlogItem.kind}
          </span>
          <span className="font-mono text-[12px] font-medium text-[var(--ink)]">
            {task.backlogItem.code}
          </span>
          <span className="min-w-0 truncate font-medium text-[var(--ink)]">
            {task.backlogItem.title}
          </span>
        </div>
        <HoverPrefetchLink
          href={`/backlog/${task.backlogItem.id}`}
          className="shrink-0 text-[12px] font-medium text-[var(--primary)] hover:underline"
        >
          {t("tasks.openBacklogSpec")}
        </HoverPrefetchLink>
      </div>

      <DetailLayout
        sidebar={
          <DetailCard title={t("tasks.detailsTitle")}>
            <DetailRow label={t("tasks.colStatus")}>
              <StatusBadge status={task.status} kind="task" />
            </DetailRow>
            <DetailRow label={t("tasks.colCode")}>
              <span className="font-mono text-[12px]">{task.code}</span>
            </DetailRow>
            <DetailRow label={t("tasks.fieldBacklog")}>
              <HoverPrefetchLink
                href={`/backlog/${task.backlogItem.id}`}
                className="font-mono text-[12px] font-medium text-[var(--primary)] hover:underline"
              >
                {task.backlogItem.code}
              </HoverPrefetchLink>
            </DetailRow>
            {task.backlogItem.severity ? (
              <DetailRow label={t("tickets.severity")}>
                <SeverityBadge severity={task.backlogItem.severity} />
              </DetailRow>
            ) : null}
            <DetailRow label={t("tasks.filterSprint")}>
              {task.sprint ? (
                <HoverPrefetchLink
                  href={`/sprints/${task.sprint.id}`}
                  className="hover:text-[var(--primary)] hover:underline"
                >
                  {task.sprint.name}
                </HoverPrefetchLink>
              ) : (
                <span className="text-[var(--muted)]">
                  {t("tasks.noSprint")}
                </span>
              )}
            </DetailRow>
            <DetailRow label={t("releases.fieldRelease")}>
              {canManageReleases &&
              !releaseLocked &&
              (releaseOptions.length > 0 || effectiveRelease) ? (
                <div className="space-y-1">
                  <Select
                    value={effectiveRelease?.id ?? NONE}
                    disabled={pending}
                    onValueChange={(value) => {
                      const nextId = value === NONE ? null : value;
                      void (async () => {
                        setPending(true);
                        const res = await fetch(
                          `/api/backlog-items/${task.backlogItemId}`,
                          {
                            method: "PATCH",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ releaseId: nextId }),
                          },
                        );
                        const data = await res.json().catch(() => ({}));
                        setPending(false);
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
                        toast.success(
                          nextId
                            ? t("toasts.releaseAssigned")
                            : t("toasts.releaseUnassigned"),
                        );
                        router.refresh();
                      })();
                    }}
                  >
                    <SelectTrigger className="h-8 text-[12px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>
                        {t("releases.noRelease")}
                      </SelectItem>
                      {releaseOptions.map((rel) => (
                        <SelectItem key={rel.id} value={rel.id}>
                          {rel.name}
                          {rel.releaseDate ? ` · ${rel.releaseDate}` : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {effectiveRelease ? (
                    <HoverPrefetchLink
                      href={`/releases/${effectiveRelease.id}`}
                      className="inline-block text-[11px] text-[var(--primary)] hover:underline"
                    >
                      {effectiveRelease.name}
                      {effectiveRelease.releaseDate
                        ? ` · ${effectiveRelease.releaseDate}`
                        : ""}
                    </HoverPrefetchLink>
                  ) : null}
                  <p className="text-[11px] text-[var(--muted)]">
                    {t("releases.sharedWithBacklog", {
                      code: task.backlogItem.code,
                    })}
                  </p>
                </div>
              ) : effectiveRelease ? (
                <HoverPrefetchLink
                  href={`/releases/${effectiveRelease.id}`}
                  className="text-[var(--primary)] hover:underline"
                >
                  {effectiveRelease.name}
                  {effectiveRelease.releaseDate
                    ? ` · ${effectiveRelease.releaseDate}`
                    : ""}
                </HoverPrefetchLink>
              ) : (
                <span className="text-[var(--muted)]">
                  {t("releases.noRelease")}
                </span>
              )}
            </DetailRow>
            <DetailRow label={t("tasks.colOwner")}>
              <div className="space-y-2">
                {canAssign && users.length > 0 ? (
                  <Select
                    value={task.ownerId ?? NONE}
                    onValueChange={(value) => void onAssign(value)}
                    disabled={pending}
                  >
                    <SelectTrigger
                      aria-label={t("tasks.assignTo")}
                      className="h-8 w-full min-w-0 justify-between px-2.5 text-[12px]"
                    >
                      <span className="flex min-w-0 items-center gap-2 truncate">
                        {task.owner ? (
                          <>
                            <span className="flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] text-[9.5px] font-semibold text-[var(--primary)]">
                              {task.owner.name.slice(0, 1).toUpperCase()}
                            </span>
                            <span className="truncate font-medium text-[var(--ink)]">
                              {task.owner.name}
                            </span>
                          </>
                        ) : (
                          <span className="text-[var(--muted)]">
                            {t("common.unassigned")}
                          </span>
                        )}
                      </span>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>
                        <span className="text-[var(--muted)]">
                          {t("common.unassigned")}
                        </span>
                      </SelectItem>
                      {users.map((u) => (
                        <SelectItem key={u.id} value={u.id}>
                          <span className="inline-flex items-center gap-2">
                            <span className="flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] text-[9.5px] font-semibold text-[var(--primary)]">
                              {u.name.slice(0, 1).toUpperCase()}
                            </span>
                            <span className="truncate">{u.name}</span>
                          </span>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : task.owner ? (
                  <span className="inline-flex min-w-0 items-center gap-2">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] text-[10px] font-semibold text-[var(--primary)]">
                      {task.owner.name.slice(0, 1).toUpperCase()}
                    </span>
                    <span className="truncate font-medium">
                      {task.owner.name}
                    </span>
                  </span>
                ) : (
                  <span className="text-[var(--muted)]">
                    {t("common.unassigned")}
                  </span>
                )}
                {canClaim || canRelease ? (
                  <div className="flex items-center gap-1.5">
                    {canClaim ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        className="h-7 w-full justify-center gap-1.5 bg-[var(--primary-soft)] text-[11.5px] font-medium text-[var(--primary)] hover:bg-[var(--primary-soft)]/80"
                        disabled={pending}
                        onClick={() => void onClaim()}
                      >
                        <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                        {t("tasks.claimTask")}
                      </Button>
                    ) : null}
                    {canRelease ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-6 px-1.5 text-[11.5px] font-medium text-[var(--muted)] hover:bg-[var(--surface)] hover:text-[var(--ink)]"
                        disabled={pending}
                        onClick={() => void onRelease()}
                      >
                        <UserMinus className="h-3 w-3" aria-hidden="true" />
                        {t("tasks.releaseTask")}
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </DetailRow>
            <DetailRow label={t("tasks.colKind")}>
              <span className="font-mono text-[12px]">{task.kind}</span>
            </DetailRow>
            {checkItems.length > 0 ? (
              <DetailRow label={t("tasks.sourceTaskLabel")}>
                <span className="flex flex-wrap gap-1.5">
                  {checkItems.map((item) => (
                    <HoverPrefetchLink
                      key={item.id}
                      href={`/tasks/${item.devTask.id}`}
                      className="font-mono text-[12px] text-[var(--primary)] hover:underline"
                    >
                      {item.devTask.code}
                    </HoverPrefetchLink>
                  ))}
                </span>
              </DetailRow>
            ) : task.sourceTask ? (
              <DetailRow label={t("tasks.sourceTaskLabel")}>
                <HoverPrefetchLink
                  href={`/tasks/${task.sourceTask.id}`}
                  className="font-mono text-[12px] text-[var(--primary)] hover:underline"
                >
                  {task.sourceTask.code}
                </HoverPrefetchLink>
              </DetailRow>
            ) : null}
            {linkedQaTasks.length > 0 ? (
              <DetailRow label={t("tasks.followUpTasksLabel")}>
                <span className="flex flex-wrap gap-1.5">
                  {linkedQaTasks.map((ft) => (
                    <HoverPrefetchLink
                      key={ft.id}
                      href={`/tasks/${ft.id}`}
                      className="font-mono text-[12px] text-[var(--primary)] hover:underline"
                    >
                      {ft.code}
                    </HoverPrefetchLink>
                  ))}
                </span>
              </DetailRow>
            ) : null}
            <DetailRow label={t("tasks.colCreated")}>
              {task.createdAt?.slice(0, 10) ?? "—"}
            </DetailRow>
            <DetailRow label={t("tasks.colStart")}>
              {task.startDate ?? "—"}
            </DetailRow>
            <DetailRow label={t("tasks.colDone")}>
              {task.endDate ?? "—"}
            </DetailRow>
            <DetailRow label={t("tasks.developerEffortLabel")}>
              {renderSidebarEffortRow("dev")}
            </DetailRow>
            <DetailRow label={t("tasks.qaEffortLabel")}>
              {renderSidebarEffortRow("qa")}
            </DetailRow>
          </DetailCard>
        }
        main={
          <>

      {canEdit && isEditing ? (
        <form onSubmit={onSaveFields} className={formCardClassName("max-w-3xl")}>
          <FormCardHeader title={t("tasks.editTask")} />
          <FormCardBody className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="task-title">{t("tasks.colTitle")}</Label>
              <Input
                id="task-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={160}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="task-details">{t("tasks.colDetails")}</Label>
              <Textarea
                id="task-details"
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                rows={6}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="task-links">{t("tasks.colLinks")}</Label>
              <Textarea
                id="task-links"
                value={relatedLinks}
                onChange={(e) => setRelatedLinks(e.target.value)}
                rows={2}
              />
            </div>
          </FormCardBody>
          <FormCardFooter>
            <Button
              type="button"
              variant="secondary"
              disabled={pending}
              onClick={onToggleEdit}
            >
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? t("common.saving") : t("tasks.saveTask")}
            </Button>
          </FormCardFooter>
        </form>
      ) : hasCustomDetails || hasLinks ? (
        <section className="max-w-3xl min-w-0 space-y-2 text-[13px]">
          <h2 className="font-semibold">{t("tasks.colDetails")}</h2>
          {hasCustomDetails ? (
            <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">
              {task.description}
            </p>
          ) : null}
          {hasLinks ? (
            <ul className="min-w-0 space-y-1">
              {task.relatedLinks.map((href) => (
                <li key={href} className="min-w-0">
                  <a
                    href={href}
                    className="break-all text-[var(--primary)] hover:underline [overflow-wrap:anywhere]"
                    target="_blank"
                    rel="noreferrer"
                  >
                    {href}
                  </a>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}

      {showUatPending ? (
        <section className="flex flex-col gap-3 rounded-[var(--radius-panel)] border border-[var(--mark-deploy)]/40 bg-[var(--mark-deploy)]/10 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-[var(--ink)]">
              {t("git.uatPendingTitle")}
            </h2>
            <p className="mt-0.5 text-xs text-[var(--muted)]">
              {t("git.uatPendingHint")}
            </p>
          </div>
          {canHandoffQa ? (
            <Button
              type="button"
              disabled={pending}
              onClick={async () => {
                const parsed = Number.parseInt(devEffortMinutes, 10);
                const effort =
                  Number.isFinite(parsed) && parsed > 0
                    ? parsed
                    : (task.effortMinutes ?? 30);
                setPending(true);
                setError(null);
                const res = await fetch(`/api/tasks/${task.id}/send-to-qa`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ effortMinutes: effort }),
                });
                const data = await res.json().catch(() => ({}));
                setPending(false);
                if (!res.ok) {
                  setError(
                    mapApiError(
                      typeof data.error === "string"
                        ? data.error
                        : "Failed to send task to QA",
                      t,
                    ),
                  );
                  return;
                }
                if (data.reusedQaTask && data.qaTask?.code) {
                  toast.success(
                    t("toasts.qaTaskAddedToExisting", {
                      code: data.qaTask.code,
                    }),
                  );
                } else {
                  toast.success(
                    t(
                      isBugBackToOwner
                        ? "toasts.taskSentToBugOwner"
                        : "toasts.qaTaskCreatedUnassigned",
                    ),
                  );
                }
                router.refresh();
              }}
              className="shrink-0"
            >
              {t("git.uatDeployedSendToQa")}
            </Button>
          ) : null}
        </section>
      ) : null}

      {isEvaluating && task.kind !== "QA" ? (
        <section
          role="status"
          className="max-w-3xl rounded-[var(--radius-panel)] border border-[var(--mark-ready)]/40 bg-[var(--mark-ready)]/10 px-4 py-3"
        >
          <h2 className="text-sm font-semibold text-[var(--ink)]">
            {t("tasks.lockedByQaTitle")}
          </h2>
          <p className="mt-0.5 text-xs text-[var(--muted)]">
            {t("tasks.lockedByQaHint")}
          </p>
        </section>
      ) : null}

      {task.status === "FAILED_QA" && task.latestQaFailNote ? (
        <section className="max-w-3xl rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
          <h2 className="text-sm font-semibold">
            {t("tasks.qaFailedNoteTitle")}
          </h2>
          <p className="mt-1 whitespace-pre-wrap text-[13px] text-[var(--ink)] [overflow-wrap:anywhere]">
            {task.latestQaFailNote}
          </p>
        </section>
      ) : null}

      {error ? (
        <p className="text-sm text-[var(--danger)]" role="alert">
          {error}
        </p>
      ) : null}

      {showComplete ? (
        <form onSubmit={onComplete} className={formCardClassName("max-w-3xl")}>
          <FormCardHeader
            title={t("tasks.completeTitle")}
            description={t("tasks.completeHint")}
          />
          <FormCardBody className="space-y-4">
            <div className="max-w-xs space-y-1.5">
              <Label htmlFor="dev-effort" required>
                {t("tasks.colEffort")}
              </Label>
              <NumberInput
                id="dev-effort"
                min={1}
                step={1}
                value={devEffortMinutes}
                onChange={setDevEffortMinutes}
                required
              />
            </div>
          </FormCardBody>
          <FormCardFooter>
            <Button type="submit" disabled={pending}>
              {t("tasks.markDone")}
            </Button>
          </FormCardFooter>
        </form>
      ) : null}

      {task.kind === "QA" && checkItems.length > 0 ? (
        <section className="max-w-3xl rounded-[var(--radius-panel)] border border-[var(--border)]">
          <div className="border-b border-[var(--border)] px-4 py-3">
            <h2 className="text-sm font-semibold">
              {t("tasks.qaCheckListTitle")} ({checkItems.length})
            </h2>
            <p className="mt-0.5 text-xs text-[var(--muted)]">
              {t("tasks.qaCheckListHint")}
            </p>
          </div>
          <ul className="divide-y divide-[var(--border)]">
            {checkItems.map((item) => {
              const statusLabel =
                item.status === "PASSED"
                  ? t("tasks.qaCheckStatusPassed")
                  : item.status === "FAILED"
                    ? t("tasks.qaCheckStatusFailed")
                    : item.status === "EVALUATING"
                      ? t("tasks.qaCheckStatusEvaluating")
                      : t("tasks.qaCheckStatusPending");
              const statusClass =
                item.status === "PASSED"
                  ? "text-[var(--mark-resolved)]"
                  : item.status === "FAILED"
                    ? "text-[var(--danger)]"
                    : item.status === "EVALUATING"
                      ? "text-[var(--mark-ready)]"
                      : "text-[var(--muted)]";
              const isItemUnresolved =
                item.status === "PENDING" || item.status === "EVALUATING";
              return (
                <li
                  key={item.id}
                  className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <HoverPrefetchLink
                        href={`/tasks/${item.devTask.id}`}
                        className="font-mono text-xs font-medium text-[var(--primary)] hover:underline"
                      >
                        {item.devTask.code}
                      </HoverPrefetchLink>
                      <span className="truncate text-[13px] font-medium text-[var(--ink)]">
                        {item.devTask.title}
                      </span>
                      <span
                        className={cn(
                          "rounded-[var(--radius-chip)] bg-[var(--surface)] px-1.5 py-0.5 text-[11px] font-medium",
                          statusClass,
                        )}
                      >
                        {statusLabel}
                      </span>
                    </div>
                    {item.devTask.owner ? (
                      <p className="text-xs text-[var(--muted)]">
                        {item.devTask.owner.name}
                      </p>
                    ) : null}
                    {item.note ? (
                      <p className="whitespace-pre-wrap text-xs text-[var(--muted)] [overflow-wrap:anywhere]">
                        {item.note}
                      </p>
                    ) : null}
                  </div>
                  {showResult && isMultiCheckQa && isItemUnresolved ? (
                    <div className="flex shrink-0 items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        disabled={pending || missingQaTestCases}
                        onClick={() => {
                          if (!qaNote.trim()) {
                            setError(t("tasks.qaFailNoteRequired"));
                            return;
                          }
                          setError(null);
                          setQaTargetDevTaskId(item.devTaskId);
                          setQaFailConfirmOpen(true);
                        }}
                      >
                        {t("tasks.resendToDev")}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        disabled={pending || missingQaTestCases}
                        onClick={() => void onQaResult("pass", item.devTaskId)}
                      >
                        {t("tasks.qaPass")}
                      </Button>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {showResult ? (
        <section className={formCardClassName("max-w-3xl")}>
          <FormCardHeader
            title={t("tasks.qaResultTitle")}
            description={t("tasks.qaResultHint")}
          />
          <FormCardBody className="space-y-4">
            {missingQaTestCases ? (
              <p
                role="status"
                className="rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs text-[var(--ink)]"
              >
                {t("tasks.qaTestCaseRequired")}
              </p>
            ) : hasNotRunTestCases ? (
              <p
                role="status"
                className="rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs text-[var(--ink)]"
              >
                {t("tasks.qaTestCasesNotRun")}
              </p>
            ) : null}
            <div className="max-w-xs space-y-1.5">
              <Label htmlFor="qa-effort" required>
                {t("tasks.colEffort")}
              </Label>
              <NumberInput
                id="qa-effort"
                min={1}
                step={1}
                value={qaEffortMinutes}
                onChange={setQaEffortMinutes}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="qa-note">{t("tasks.qaNote")}</Label>
              <Textarea
                id="qa-note"
                value={qaNote}
                onChange={(e) => setQaNote(e.target.value)}
                rows={2}
              />
            </div>
          </FormCardBody>
          <FormCardFooter>
            {task.kind === "QA" && task.backlogItem.kind === "PBI" ? (
              <HoverPrefetchLink
                href={`/issues/new?project=${task.projectId}`}
                className={cn(
                  buttonVariants({ variant: "outline", size: "default" }),
                )}
              >
                {t("tasks.createBugFromTest")}
              </HoverPrefetchLink>
            ) : null}
            {!isMultiCheckQa ? (
              <>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={pending || missingQaTestCases}
                  onClick={() => {
                    if (!qaNote.trim()) {
                      setError(t("tasks.qaFailNoteRequired"));
                      return;
                    }
                    setError(null);
                    setQaTargetDevTaskId(
                      unresolvedCheckItems[0]?.devTaskId ?? null,
                    );
                    setQaFailConfirmOpen(true);
                  }}
                >
                  {task.kind === "QA"
                    ? t("tasks.resendToDev")
                    : t("tasks.qaFail")}
                </Button>
                <Button
                  type="button"
                  disabled={pending || missingQaTestCases || hasNotRunTestCases}
                  onClick={() => void onQaResult("pass")}
                >
                  {t("tasks.qaPass")}
                </Button>
              </>
            ) : (
              <span className="text-xs text-[var(--muted)]">
                {t("tasks.selectTaskToReview")}
              </span>
            )}
          </FormCardFooter>
          <ConfirmDialog
            open={qaFailConfirmOpen}
            title={t("tasks.qaFailConfirmTitle")}
            description={t("tasks.qaFailConfirmBody")}
            confirmLabel={t("tasks.qaFail")}
            cancelLabel={t("common.cancel")}
            danger
            pending={pending}
            onOpenChange={(open) => {
              setQaFailConfirmOpen(open);
              if (!open) setQaTargetDevTaskId(null);
            }}
            onConfirm={() => void onQaResult("fail")}
          />
        </section>
      ) : null}

      {showRePull ? (
        <section className={formCardClassName("max-w-3xl")}>
          <FormCardHeader
            title={t("tasks.qaFailedTitle")}
            description={t("tasks.qaFailedHint")}
          />
          <FormCardFooter>
            <Button
              type="button"
              disabled={pending}
              onClick={() => void onRePull()}
            >
              {t("tasks.createFixTask")}
            </Button>
          </FormCardFooter>
        </section>
      ) : null}

      <TaskGitPanel
        taskId={task.id}
        taskCode={task.code}
        taskTitle={task.title}
        backlogCode={task.backlogItem.code}
        backlogTitle={task.backlogItem.title}
        backlogKind={task.backlogItem.kind}
        initialLinks={task.gitLinks ?? []}
        repositories={repositories}
        canManageGit={canManageGit}
        canSyncGit={canSyncGit}
      />

      <TaskGivenInfo task={task} />

      <section className="rounded-[var(--radius-panel)] border border-[var(--border)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] px-4 py-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold">
                {t("tasks.linkedTestCases")} ({task.testCases.length})
              </h2>
              {task.testCases.length > 0 ? (() => {
                const passCount = task.testCases.filter((tc) => tc.status === "PASS").length;
                const failCount = task.testCases.filter((tc) => tc.status === "FAIL").length;
                const warnCount = task.testCases.filter((tc) => tc.status === "WARNING").length;
                const notRunCount = task.testCases.filter((tc) => tc.status === "NOT_RUN").length;
                return (
                  <span className="flex flex-wrap items-center gap-1.5 text-[11px] tabular-nums text-[var(--muted)]">
                    {passCount > 0 ? (
                      <span className="rounded-[var(--radius-chip)] bg-[var(--surface)] px-1.5 py-0.5 text-[var(--mark-resolved)]">
                        {passCount} PASS
                      </span>
                    ) : null}
                    {failCount > 0 ? (
                      <span className="rounded-[var(--radius-chip)] bg-[var(--surface)] px-1.5 py-0.5 text-[var(--danger)]">
                        {failCount} FAIL
                      </span>
                    ) : null}
                    {warnCount > 0 ? (
                      <span className="rounded-[var(--radius-chip)] bg-[var(--surface)] px-1.5 py-0.5 text-[var(--ink)]">
                        {warnCount} WARN
                      </span>
                    ) : null}
                    {notRunCount > 0 ? (
                      <span className="rounded-[var(--radius-chip)] bg-[var(--surface)] px-1.5 py-0.5">
                        {notRunCount} NOT RUN
                      </span>
                    ) : null}
                  </span>
                );
              })() : null}
            </div>
            <p className="mt-0.5 text-xs text-[var(--muted)]">
              {t("tasks.linkedTestCasesHint")}
            </p>
          </div>
          {canLinkCases ? (
            <HoverPrefetchLink
              href={`/test-cases/new?taskId=${task.id}&backlogItemId=${task.backlogItemId}&returnTo=${encodeURIComponent(`/tasks/${task.id}`)}`}
              className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
            >
              {t("tasks.newTestCase")}
            </HoverPrefetchLink>
          ) : null}
        </div>
        <div className="space-y-4 px-4 py-4">
          {canLinkCases ? (
            <div className="space-y-1.5">
              <Label htmlFor="link-existing-test-case">
                {t("tasks.linkExistingTestCase")}
              </Label>
              <TestCaseSearchSelect
                id="link-existing-test-case"
                excludeIds={task.testCases.map((row) => row.id)}
                onSelect={(testCase) => void linkExistingTestCase(testCase)}
                disabled={linking}
              />
            </div>
          ) : null}
          {task.testCases.length === 0 ? (
            <p className="text-sm text-[var(--muted)]">
              {t("tasks.noLinkedTestCases")}
            </p>
          ) : (
            <ul className="divide-y divide-[var(--border)] rounded-[var(--radius-panel)] border border-[var(--border)]">
              {task.testCases.map((testCase) => (
                <li
                  key={testCase.id}
                  className="flex items-center justify-between gap-2 px-3 py-2.5 hover:bg-[var(--hover)]"
                >
                  <HoverPrefetchLink
                    href={`/test-cases/${testCase.id}`}
                    className="flex min-w-0 flex-1 flex-col gap-1"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <span className="font-mono text-[12px] text-[var(--muted)]">
                          {testCase.code}
                        </span>{" "}
                        <span className="text-sm font-medium text-[var(--ink)]">
                          {testCase.title}
                        </span>
                        {testCase.feature || testCase.page || testCase.suite ? (
                          <span className="ml-2 rounded-[var(--radius-chip)] bg-[var(--surface)] px-1.5 py-0.5 text-[11px] text-[var(--muted)]">
                            {testCase.feature && testCase.page
                              ? `${testCase.feature} · ${testCase.page}`
                              : testCase.suite}
                          </span>
                        ) : null}
                      </div>
                      <StatusBadge status={testCase.status} kind="testCase" />
                    </div>
                    {testCase.steps?.trim() || testCase.expectedResult?.trim() ? (
                      <div className="space-y-0.5 text-xs text-[var(--muted)]">
                        {testCase.steps?.trim() ? (
                          <p className="line-clamp-1">
                            <span className="font-medium text-[var(--ink)]/80">
                              {t("testCases.stepsLabel")}:
                            </span>{" "}
                            {testCase.steps.trim()}
                          </p>
                        ) : null}
                        {testCase.expectedResult?.trim() ? (
                          <p className="line-clamp-1">
                            <span className="font-medium text-[var(--ink)]/80">
                              {t("testCases.expectedResultLabel")}:
                            </span>{" "}
                            {testCase.expectedResult.trim()}
                          </p>
                        ) : null}
                      </div>
                    ) : null}
                  </HoverPrefetchLink>
                  {canLinkCases ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 shrink-0 text-[var(--muted)] hover:text-[var(--danger)]"
                      disabled={linking}
                      aria-label={t("tasks.unlinkTestCase")}
                      title={t("tasks.unlinkTestCase")}
                      onClick={() => void unlinkTestCase(testCase)}
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {(task.workLogs ?? []).length > 0 ? (
        <section
          id="task-work-logs"
          className="rounded-[var(--radius-panel)] border border-[var(--border)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold">
                {t("tasks.workLogTitle")}
              </h2>
              <p className="mt-0.5 text-xs text-[var(--muted)]">
                {t("tasks.workLogHint")}
              </p>
            </div>
            {task.workLogSummary ? (
              <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums text-[var(--muted)]">
                <span>
                  DEV:{" "}
                  <strong className="text-[var(--ink)]">
                    {task.workLogSummary.devMinutes}m
                  </strong>
                </span>
                <span>
                  QA:{" "}
                  <strong className="text-[var(--ink)]">
                    {task.workLogSummary.qaMinutes}m
                  </strong>
                </span>
                <span>
                  {t("tasks.workLogTotal")}:{" "}
                  <strong className="text-[var(--ink)]">
                    {task.workLogSummary.totalMinutes}m
                  </strong>
                </span>
              </div>
            ) : null}
          </div>
          <ul className="divide-y divide-[var(--border)]">
            {(task.workLogs ?? []).map((log) => {
              const canEditLog =
                isProjectActive &&
                canEditWorkLogEffortWithIam(
                  effectivePermissions,
                  log.actor.id,
                  userId,
                );
              const isEditingLog = editingLogId === log.id;
              return (
                <li
                  key={log.id}
                  className="flex flex-col gap-1 px-4 py-3 text-[13px]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-[var(--radius-chip)] bg-[var(--surface)] px-1.5 py-0.5 font-mono text-[11px] font-medium text-[var(--muted)]">
                        #{log.round}
                      </span>
                      <span className="font-medium text-[var(--ink)]">
                        {t(`tasks.workLogAction.${log.action}`)}
                      </span>
                      <span className="text-xs text-[var(--muted)]">
                        {log.actor.name}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums text-[var(--muted)]">
                      {isEditingLog ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            void saveWorkLogEffort(
                              log.taskId,
                              log.id,
                              editingLogMinutes,
                            );
                          }}
                          className="flex items-center gap-1.5"
                        >
                          <NumberInput
                            className="w-28"
                            min={1}
                            max={10_080}
                            step={1}
                            value={editingLogMinutes}
                            onChange={setEditingLogMinutes}
                            aria-label={t("tasks.colEffort")}
                            disabled={effortSaving}
                          />
                          <Button
                            type="submit"
                            size="sm"
                            variant="secondary"
                            className="h-8 px-2.5 text-xs"
                            disabled={effortSaving}
                          >
                            {t("common.save")}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-8 px-2 text-xs"
                            disabled={effortSaving}
                            onClick={() => {
                              setEditingLogId(null);
                              setError(null);
                            }}
                          >
                            {t("common.cancel")}
                          </Button>
                        </form>
                      ) : (
                        <>
                          <span className="font-medium text-[var(--ink)]">
                            {log.effortMinutes}m
                          </span>
                          {canEditLog ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 shrink-0 text-[var(--muted)] hover:text-[var(--ink)]"
                              aria-label={t("tasks.editEffort")}
                              title={t("tasks.editEffort")}
                              onClick={() => {
                                setError(null);
                                setEditingSidebarField(null);
                                setEditingLogId(log.id);
                                setEditingLogMinutes(String(log.effortMinutes));
                              }}
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            </Button>
                          ) : null}
                        </>
                      )}
                      <span>{log.createdAt.slice(0, 16).replace("T", " ")}</span>
                    </div>
                  </div>
                  {log.note ? (
                    <p className="whitespace-pre-wrap text-xs text-[var(--muted)] [overflow-wrap:anywhere]">
                      {log.note}
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {chatSlot ? <div>{chatSlot}</div> : null}
          </>
        }
      />
    </div>
  );
}
