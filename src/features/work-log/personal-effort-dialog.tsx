"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NumberInput } from "@/components/ui/number-input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/i18n/locale-provider";
import { mapApiError } from "@/i18n/labels";
import type { PersonalEffortRow } from "@/lib/services/personal-efforts";
import type { LinkableTaskOption } from "@/lib/services/work-logs";
import {
  PERSONAL_EFFORT_CATEGORIES,
  type PersonalEffortCategory,
} from "@/lib/validators";
import {
  PERSONAL_EFFORT_NO_PROJECT,
  PERSONAL_EFFORT_NO_TASK,
} from "@/lib/work-log-report";

const QUICK_DURATIONS = [
  { label: "15m", minutes: 15 },
  { label: "30m", minutes: 30 },
  { label: "1h", minutes: 60 },
  { label: "2h", minutes: 120 },
] as const;

type PersonalEffortDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  entry?: PersonalEffortRow | null;
  defaultDate: string;
  projects: Array<{ id: string; key: string; name: string }>;
  tasks?: LinkableTaskOption[];
  defaultTaskId?: string | null;
  defaultProjectId?: string | null;
  defaultTitle?: string;
  onSaved: () => void;
};

export function PersonalEffortDialog({
  open,
  onOpenChange,
  entry,
  defaultDate,
  projects,
  tasks = [],
  defaultTaskId = null,
  defaultProjectId = null,
  defaultTitle = "",
  onSaved,
}: PersonalEffortDialogProps) {
  const t = useT();
  const isEdit = Boolean(entry);

  const initialTaskId = entry?.taskId ?? defaultTaskId ?? null;
  const matchedInitialTask = initialTaskId
    ? tasks.find((task) => task.id === initialTaskId)
    : undefined;

  const [title, setTitle] = useState(entry?.title ?? defaultTitle);
  const [category, setCategory] = useState<PersonalEffortCategory>(
    entry?.category ?? "OTHER",
  );
  const [effortMinutes, setEffortMinutes] = useState(
    entry ? String(entry.effortMinutes) : "30",
  );
  const [workedOn, setWorkedOn] = useState(entry?.workedOn ?? defaultDate);
  const [taskId, setTaskId] = useState<string>(
    initialTaskId ?? PERSONAL_EFFORT_NO_TASK,
  );
  const [projectId, setProjectId] = useState(
    entry?.projectId ??
      matchedInitialTask?.projectId ??
      defaultProjectId ??
      PERSONAL_EFFORT_NO_PROJECT,
  );
  const [note, setNote] = useState(entry?.note ?? "");
  const [submitting, setSubmitting] = useState(false);

  const selectedTask =
    taskId !== PERSONAL_EFFORT_NO_TASK
      ? tasks.find((task) => task.id === taskId)
      : undefined;
  const fallbackEntryTask =
    entry?.taskId &&
    entry.taskCode &&
    !tasks.some((task) => task.id === entry.taskId)
      ? {
          id: entry.taskId,
          code: entry.taskCode,
          title: entry.taskTitle ?? "",
          projectId: entry.projectId,
        }
      : null;
  const isLinkedTaskLocked = Boolean(
    selectedTask || (fallbackEntryTask && taskId === fallbackEntryTask.id),
  );
  const myTasks = tasks.filter((task) => task.isMine);
  const otherTasks = tasks.filter((task) => !task.isMine);

  function handleTaskChange(nextTaskId: string) {
    setTaskId(nextTaskId);
    if (nextTaskId !== PERSONAL_EFFORT_NO_TASK) {
      const picked = tasks.find((task) => task.id === nextTaskId);
      if (picked) {
        setProjectId(picked.projectId);
      } else if (
        fallbackEntryTask &&
        nextTaskId === fallbackEntryTask.id &&
        fallbackEntryTask.projectId
      ) {
        setProjectId(fallbackEntryTask.projectId);
      }
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      toast.error(t("errors.activityRequired"));
      return;
    }
    const minutes = Number(effortMinutes);
    if (!Number.isInteger(minutes) || minutes <= 0 || minutes > 10_080) {
      toast.error(t("errors.effortMustBePositive"));
      return;
    }

    const payload = {
      title: trimmedTitle,
      category,
      effortMinutes: minutes,
      workedOn: workedOn || defaultDate,
      taskId: taskId === PERSONAL_EFFORT_NO_TASK ? null : taskId,
      projectId: projectId === PERSONAL_EFFORT_NO_PROJECT ? null : projectId,
      note: note.trim(),
    };

    setSubmitting(true);
    try {
      const url = entry
        ? `/api/personal-efforts/${entry.id}`
        : "/api/personal-efforts";
      const res = await fetch(url, {
        method: entry ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(
          mapApiError(
            typeof data.error === "string"
              ? data.error
              : t(entry ? "errors.updateFailed" : "errors.createFailed"),
            t,
          ),
        );
        return;
      }
      toast.success(
        t(
          entry
            ? "toasts.personalEffortUpdated"
            : "toasts.personalEffortCreated",
        ),
      );
      onOpenChange(false);
      onSaved();
    } catch {
      toast.error(t(entry ? "errors.updateFailed" : "errors.createFailed"));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(32rem,calc(100vw-2rem))]">
        <DialogTitle>
          {isEdit
            ? t("workLog.editPersonalEffort")
            : t("workLog.addPersonalEffort")}
        </DialogTitle>
        <DialogDescription>
          {t("workLog.personalDialogDescription")}
        </DialogDescription>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="pe-title">{t("workLog.activity")}</Label>
            <Input
              id="pe-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t("workLog.activityPlaceholder")}
              maxLength={160}
              required
              disabled={submitting}
              autoFocus
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="pe-category">{t("workLog.category")}</Label>
              <Select
                value={category}
                onValueChange={(v) => setCategory(v as PersonalEffortCategory)}
                disabled={submitting}
              >
                <SelectTrigger id="pe-category">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PERSONAL_EFFORT_CATEGORIES.map((cat) => (
                    <SelectItem key={cat} value={cat}>
                      {t(`workLog.categories.${cat}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pe-worked-on">{t("workLog.workedOn")}</Label>
              <DatePicker
                id="pe-worked-on"
                value={workedOn}
                onChange={setWorkedOn}
                clearable={false}
                disabled={submitting}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="pe-duration">{t("workLog.durationMinutes")}</Label>
            <div className="flex flex-wrap items-center gap-2">
              <NumberInput
                id="pe-duration"
                className="w-36"
                min={1}
                max={10_080}
                step={5}
                value={effortMinutes}
                onChange={setEffortMinutes}
                disabled={submitting}
                required
              />
              <div className="flex items-center gap-1">
                {QUICK_DURATIONS.map((preset) => (
                  <Button
                    key={preset.minutes}
                    type="button"
                    size="sm"
                    variant={
                      effortMinutes === String(preset.minutes)
                        ? "secondary"
                        : "outline"
                    }
                    className="h-8 px-2.5 text-[12px] tabular-nums"
                    disabled={submitting}
                    onClick={() => setEffortMinutes(String(preset.minutes))}
                  >
                    {preset.label}
                  </Button>
                ))}
              </div>
            </div>
          </div>

          {tasks.length > 0 || fallbackEntryTask ? (
            <div className="space-y-1.5">
              <Label htmlFor="pe-task">
                {t("workLog.relatedTask")}{" "}
                <span className="font-normal text-[var(--muted)]">
                  ({t("common.optional")})
                </span>
              </Label>
              <Select
                value={taskId}
                onValueChange={handleTaskChange}
                disabled={submitting}
              >
                <SelectTrigger id="pe-task">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={PERSONAL_EFFORT_NO_TASK}>
                    {t("workLog.noTask")}
                  </SelectItem>
                  {fallbackEntryTask ? (
                    <SelectItem value={fallbackEntryTask.id}>
                      {fallbackEntryTask.code}
                      {fallbackEntryTask.title
                        ? ` · ${fallbackEntryTask.title}`
                        : ""}
                    </SelectItem>
                  ) : null}
                  {myTasks.length > 0 ? (
                    <SelectGroup>
                      <SelectLabel>
                        {t("workLog.assignedToMeGroup")}
                      </SelectLabel>
                      {myTasks.map((task) => (
                        <SelectItem key={task.id} value={task.id}>
                          {task.code} · {task.title}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  ) : null}
                  {otherTasks.length > 0 ? (
                    <SelectGroup>
                      <SelectLabel>
                        {t("workLog.otherIncompleteGroup")}
                      </SelectLabel>
                      {otherTasks.map((task) => (
                        <SelectItem key={task.id} value={task.id}>
                          {task.code} · {task.title}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  ) : null}
                </SelectContent>
              </Select>
            </div>
          ) : null}

          <div className="space-y-1.5">
            <Label htmlFor="pe-project">
              {t("tickets.project")}{" "}
              <span className="font-normal text-[var(--muted)]">
                ({t("common.optional")})
              </span>
            </Label>
            <Select
              value={projectId}
              onValueChange={setProjectId}
              disabled={submitting || isLinkedTaskLocked}
            >
              <SelectTrigger id="pe-project">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={PERSONAL_EFFORT_NO_PROJECT}>
                  {t("workLog.noProject")}
                </SelectItem>
                {projects.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.key} · {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="pe-note">
              {t("workLog.colNote")}{" "}
              <span className="font-normal text-[var(--muted)]">
                ({t("common.optional")})
              </span>
            </Label>
            <Textarea
              id="pe-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t("workLog.notePlaceholder")}
              maxLength={4000}
              rows={3}
              disabled={submitting}
            />
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting
                ? isEdit
                  ? t("common.updating")
                  : t("common.saving")
                : isEdit
                  ? t("common.saveChanges")
                  : t("workLog.logPersonalEffort")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
