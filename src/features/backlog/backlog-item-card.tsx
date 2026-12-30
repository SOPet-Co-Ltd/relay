"use client";

import { Bookmark, Bug, Clock } from "lucide-react";
import { HoverPrefetchLink } from "@/components/hover-prefetch-link";
import { PlanningBadge } from "@/components/planning-badge";
import { SeverityBadge } from "@/components/severity-badge";
import { StatusBadge } from "@/components/status-badge";
import { useT } from "@/i18n/locale-provider";
import { backlogPlanningState } from "@/lib/backlog-progress";
import { cn } from "@/lib/utils";
import type { BacklogKind, BacklogListItem } from "./backlog-types";

export function BacklogKindBadge({
  kind,
  label,
}: {
  kind: BacklogKind;
  label: string;
}) {
  const isPbi = kind === "PBI";
  const Icon = isPbi ? Bookmark : Bug;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-[var(--radius-chip)] px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap",
        isPbi
          ? "bg-[var(--primary-soft)] text-[var(--primary)]"
          : "bg-[var(--danger-soft)] text-[var(--danger)]",
      )}
    >
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      {label}
    </span>
  );
}

export function BacklogItemCard({
  item,
  compact = false,
  showPlanning = true,
  showRelease = true,
}: {
  item: BacklogListItem;
  compact?: boolean;
  showPlanning?: boolean;
  showRelease?: boolean;
}) {
  const t = useT();
  const planningState = backlogPlanningState({
    sprintId: item.sprintId,
    sprintCompletedId: item.sprintCompletedId,
    taskStatuses: item.taskStatuses ?? [],
    totalTaskCount: item.taskCount,
    status: item.status,
  });
  const isDone = planningState === "done";

  return (
    <article
      className={cn(
        "flex flex-col gap-2 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--panel)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--hover)]/60",
        compact ? "p-2.5" : "p-3",
        isDone && "bg-[var(--surface)]/55",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <HoverPrefetchLink
            href={`/backlog/${item.id}`}
            className="font-mono text-[11px] font-medium text-[var(--muted)] hover:text-[var(--primary)] hover:underline"
          >
            {item.code}
          </HoverPrefetchLink>
          <BacklogKindBadge
            kind={item.kind}
            label={
              item.kind === "PBI"
                ? t("backlog.filterPbi")
                : t("backlog.filterBug")
            }
          />
        </div>
        {item.kind === "PBI" && item.storyPoints != null ? (
          <span className="inline-flex min-w-6 shrink-0 items-center justify-center rounded-full bg-[var(--surface)] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--ink)]">
            {item.storyPoints}
          </span>
        ) : null}
      </div>

      <HoverPrefetchLink
        href={`/backlog/${item.id}`}
        className={cn(
          "line-clamp-2 text-[13px] leading-normal font-medium hover:text-[var(--primary)] hover:underline",
          isDone ? "text-[var(--muted)]" : "text-[var(--ink)]",
        )}
      >
        {item.title}
      </HoverPrefetchLink>

      <div className="flex flex-wrap items-center gap-1.5">
        <StatusBadge status={item.status} kind="issue" />
        {item.severity ? <SeverityBadge severity={item.severity} /> : null}
        {item.functionalRequirement ? (
          <HoverPrefetchLink
            href={`/projects/${item.projectId}/phases?fr=${item.functionalRequirement.id}`}
            title={[
              item.functionalRequirement.phase?.name,
              item.functionalRequirement.title,
            ]
              .filter(Boolean)
              .join(" · ")}
            className="inline-flex items-center rounded-[var(--radius-chip)] bg-[var(--primary-soft)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--primary)] hover:underline"
          >
            {item.functionalRequirement.funcReqId}
          </HoverPrefetchLink>
        ) : null}
        {item.epic ? (
          <span className="inline-flex max-w-[10rem] truncate rounded-[var(--radius-chip)] border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-[11px] text-[var(--ink)]">
            {item.epic.title}
          </span>
        ) : null}
        {showRelease && item.release ? (
          <HoverPrefetchLink
            href={`/releases/${item.release.id}`}
            className="inline-flex max-w-[10rem] truncate rounded-[var(--radius-chip)] border border-[var(--border)] bg-[var(--panel)] px-1.5 py-0.5 text-[11px] text-[var(--primary)] hover:underline"
          >
            {item.release.name}
          </HoverPrefetchLink>
        ) : null}
      </div>

      {!compact || showPlanning || (item.effortSummary?.totalMinutes ?? 0) > 0 ? (
        <div className="flex items-center justify-between gap-2 border-t border-[var(--border)]/70 pt-2 text-[11px] text-[var(--muted)]">
          <span className="inline-flex min-w-0 items-center gap-1 truncate tabular-nums">
            <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span className="truncate">
              {(item.effortSummary?.totalMinutes ?? 0) > 0
                ? t("tasks.effortMinutes", {
                    minutes: item.effortSummary!.totalMinutes,
                  })
                : t("backlog.noEffortLogged")}
            </span>
          </span>
          {showPlanning ? (
            <div className="inline-flex shrink-0 items-center gap-1.5">
              {planningState === "ready" && (item.taskCount ?? 0) > 0 ? (
                <span className="text-[11px] text-[var(--muted)] tabular-nums">
                  {t("backlog.plannedTasksCount", {
                    count: item.taskCount ?? 0,
                  })}
                </span>
              ) : null}
              <PlanningBadge
                state={planningState}
                sprintName={item.sprint?.name}
              />
            </div>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}
