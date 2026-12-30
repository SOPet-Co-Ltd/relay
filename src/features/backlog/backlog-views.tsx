"use client";

import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Bookmark,
  Bug,
  ChevronDown,
  ChevronRight,
  ChevronUp,
} from "lucide-react";
import { HoverPrefetchLink } from "@/components/hover-prefetch-link";
import { PlanningBadge } from "@/components/planning-badge";
import { SeverityBadge } from "@/components/severity-badge";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/locale-provider";
import {
  backlogPlanningState,
  type BacklogPlanningState,
} from "@/lib/backlog-progress";
import type { WorkSeverity } from "@/lib/severity";
import type { AppIssueStatus } from "@/lib/types";
import type {
  BacklogBoardGroupBy,
  BacklogGroup,
  BacklogGroupBy,
  BacklogLane,
  BacklogLaneBy,
  BacklogSort,
} from "@/lib/backlog-views";
import { cn } from "@/lib/utils";
import { BacklogItemCard, BacklogKindBadge } from "./backlog-item-card";
import type { BacklogListItem } from "./backlog-types";

function GroupBadge({
  group,
  groupBy,
}: {
  group: BacklogGroup<BacklogListItem>;
  groupBy?: BacklogGroupBy;
}) {
  if (groupBy === "status") {
    return <StatusBadge status={group.key as AppIssueStatus} kind="issue" />;
  }
  if (groupBy === "severity" && !group.isFallback) {
    return <SeverityBadge severity={group.key as WorkSeverity} />;
  }
  if (groupBy === "planning") {
    return <PlanningBadge state={group.key as BacklogPlanningState} />;
  }
  if (groupBy === "kind") {
    return (
      <BacklogKindBadge
        kind={group.key as "PBI" | "BUG"}
        label={group.label}
      />
    );
  }
  return (
    <span
      className={cn(
        "truncate text-[13px] font-semibold",
        group.isFallback ? "text-[var(--muted)]" : "text-[var(--ink)]",
      )}
    >
      {group.label}
    </span>
  );
}

export function BacklogGroupHeader({
  group,
  groupBy,
  collapsed,
  onToggle,
  controlsId,
}: {
  group: BacklogGroup<BacklogListItem>;
  groupBy?: BacklogGroupBy;
  collapsed: boolean;
  onToggle: () => void;
  controlsId?: string;
}) {
  const t = useT();

  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={!collapsed}
      aria-controls={controlsId}
      className="flex w-full items-center justify-between gap-3 rounded-[var(--radius-chip)] border-b border-[var(--border)] pb-2 text-left transition-colors hover:text-[var(--ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)]"
    >
      <span className="flex min-w-0 items-center gap-2">
        {collapsed ? (
          <ChevronRight
            className="h-4 w-4 shrink-0 text-[var(--muted)]"
            aria-hidden="true"
          />
        ) : (
          <ChevronDown
            className="h-4 w-4 shrink-0 text-[var(--muted)]"
            aria-hidden="true"
          />
        )}
        <GroupBadge group={group} groupBy={groupBy} />
        <span className="rounded-full bg-[var(--surface)] px-2 py-0.5 text-[11px] font-medium tabular-nums text-[var(--muted)]">
          {group.items.length}
        </span>
      </span>
      {group.pointsSum > 0 ? (
        <span className="shrink-0 font-mono text-[11px] font-medium tabular-nums text-[var(--muted)]">
          {t("backlog.pointsShort", { points: group.pointsSum })}
        </span>
      ) : null}
    </button>
  );
}

export function BacklogTableView({
  items,
  groups,
  groupBy,
  collapsedGroups,
  onToggleGroup,
  canReorder,
  pending,
  onMove,
  sort = "rank",
  onSortChange,
}: {
  items: BacklogListItem[];
  groups: BacklogGroup<BacklogListItem>[];
  groupBy: BacklogGroupBy;
  collapsedGroups: Set<string>;
  onToggleGroup: (key: string) => void;
  canReorder: boolean;
  pending: boolean;
  onMove: (item: BacklogListItem, direction: "up" | "down") => void;
  sort?: BacklogSort;
  onSortChange?: (next: BacklogSort) => void;
}) {
  const t = useT();
  const isGrouped = groupBy !== "none";
  const showRankCol = canReorder && !isGrouped;
  const showStatusCol = groupBy !== "status";
  const showSeverityCol = groupBy !== "severity";

  const colCount =
    4 + // Code, Title, Points, Planning
    (showRankCol ? 1 : 0) +
    (showSeverityCol ? 1 : 0) +
    1 + // Effort
    (showStatusCol ? 1 : 0);

  const renderSortIcon = (active: "asc" | "desc" | null) =>
    active === "asc" ? (
      <ArrowUp className="h-3 w-3 text-[var(--primary)]" aria-hidden="true" />
    ) : active === "desc" ? (
      <ArrowDown className="h-3 w-3 text-[var(--primary)]" aria-hidden="true" />
    ) : (
      <ArrowUpDown className="h-3 w-3 opacity-50" aria-hidden="true" />
    );

  const renderSortHeader = (
    label: string,
    activeDir: "asc" | "desc" | null,
    nextSort: BacklogSort,
  ) =>
    onSortChange ? (
      <button
        type="button"
        onClick={() => onSortChange(nextSort)}
        className="inline-flex items-center gap-1 transition-colors hover:text-[var(--ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)]"
      >
        {label}
        {renderSortIcon(activeDir)}
      </button>
    ) : (
      label
    );

  const renderRows = (rowItems: BacklogListItem[]) =>
    rowItems.map((item, index) => {
      const planningState = backlogPlanningState({
        sprintId: item.sprintId,
        sprintCompletedId: item.sprintCompletedId,
        taskStatuses: item.taskStatuses ?? [],
        totalTaskCount: item.taskCount,
        status: item.status,
      });
      const isDone = planningState === "done";
      const hasMeta =
        Boolean(item.functionalRequirement) ||
        Boolean(item.epic) ||
        Boolean(item.release);

      return (
        <tr
          key={item.id}
          className={cn(
            "border-b border-[var(--border)] transition-colors last:border-b-0 hover:bg-[var(--hover)]",
            isDone && "bg-[var(--surface)]/35",
          )}
        >
          {showRankCol ? (
            <td className="hidden px-3 py-2.5 sm:table-cell">
              <div className="flex items-center gap-0.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6"
                  disabled={
                    pending ||
                    index === 0 ||
                    item.sprintId !== null ||
                    rowItems[index - 1]?.sprintId !== null
                  }
                  aria-label={t("backlog.moveUp")}
                  onClick={() => onMove(item, "up")}
                >
                  <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6"
                  disabled={
                    pending ||
                    index === rowItems.length - 1 ||
                    item.sprintId !== null ||
                    rowItems[index + 1]?.sprintId !== null
                  }
                  aria-label={t("backlog.moveDown")}
                  onClick={() => onMove(item, "down")}
                >
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </div>
            </td>
          ) : null}
          <td
            className={cn(
              "py-2.5 pr-3 font-mono text-[12px] whitespace-nowrap text-[var(--muted)]",
              showRankCol ? "pl-3 sm:pl-2" : "pl-4",
            )}
          >
            <HoverPrefetchLink
              href={`/backlog/${item.id}`}
              className="inline-flex items-center gap-1.5 hover:text-[var(--primary)] hover:underline"
            >
              {item.kind === "BUG" ? (
                <Bug
                  className="h-3.5 w-3.5 shrink-0 text-[var(--mark-bug)]"
                  aria-hidden="true"
                />
              ) : (
                <Bookmark
                  className="h-3.5 w-3.5 shrink-0 text-[var(--primary)]"
                  aria-hidden="true"
                />
              )}
              <span className="sr-only">
                {item.kind === "BUG"
                  ? t("backlog.filterBug")
                  : t("backlog.filterPbi")}{" "}
              </span>
              <span>{item.code}</span>
            </HoverPrefetchLink>
          </td>
          <td className="px-3 py-2.5">
            <HoverPrefetchLink
              href={`/backlog/${item.id}`}
              className={cn(
                "block leading-[1.5] font-medium hover:text-[var(--primary)] hover:underline",
                isDone ? "text-[var(--muted)]" : "text-[var(--ink)]",
              )}
            >
              {item.title}
            </HoverPrefetchLink>
            {hasMeta || showStatusCol || showSeverityCol ? (
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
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
                {item.functionalRequirement?.phase ? (
                  <span className="text-[11px] leading-[1.4] text-[var(--muted)]">
                    {item.functionalRequirement.phase.name}
                  </span>
                ) : null}
                {item.epic ? (
                  <span className="rounded-[var(--radius-chip)] border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-[11px] leading-[1.3] text-[var(--muted)]">
                    {item.epic.title}
                  </span>
                ) : null}
                {item.release ? (
                  <HoverPrefetchLink
                    href={`/releases/${item.release.id}`}
                    className="rounded-[var(--radius-chip)] border border-[var(--border)] bg-[var(--panel)] px-1.5 py-0.5 text-[11px] leading-[1.3] text-[var(--primary)] hover:underline"
                  >
                    {item.release.name}
                  </HoverPrefetchLink>
                ) : null}
                <span className="inline-flex flex-wrap items-center gap-1.5 sm:hidden">
                  {showStatusCol ? (
                    <StatusBadge status={item.status} kind="issue" />
                  ) : null}
                  {showSeverityCol && item.severity ? (
                    <SeverityBadge severity={item.severity} />
                  ) : null}
                </span>
              </div>
            ) : null}
          </td>
          <td className="hidden px-3 py-2.5 text-center font-mono text-[12px] tabular-nums lg:table-cell">
            {item.kind === "PBI" && item.storyPoints != null ? (
              <span className="font-medium text-[var(--ink)]">
                {item.storyPoints}
              </span>
            ) : (
              <span className="text-[var(--muted)]">—</span>
            )}
          </td>
          {showSeverityCol ? (
            <td className="hidden px-3 py-2.5 md:table-cell">
              {item.severity ? (
                <SeverityBadge severity={item.severity} />
              ) : (
                <span className="text-[12px] text-[var(--muted)]">—</span>
              )}
            </td>
          ) : null}
          <td className="hidden px-3 py-2.5 text-right text-[12px] text-[var(--muted)] tabular-nums xl:table-cell">
            {(item.effortSummary?.totalMinutes ?? 0) > 0
              ? t("tasks.effortMinutes", {
                  minutes: item.effortSummary!.totalMinutes,
                })
              : "—"}
          </td>
          {showStatusCol ? (
            <td className="hidden px-3 py-2.5 whitespace-nowrap sm:table-cell">
              <StatusBadge status={item.status} kind="issue" />
            </td>
          ) : null}
          <td className="px-4 py-2.5 text-right whitespace-nowrap">
            <div className="inline-flex items-center justify-end gap-1.5">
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
          </td>
        </tr>
      );
    });

  return (
    <div className="overflow-x-auto rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--panel)]">
      <table className="min-w-full text-left text-[13px]">
        <caption className="sr-only">{t("backlog.title")}</caption>
        <thead className="bg-[var(--surface)]/80">
          <tr className="border-b border-[var(--border)] text-[11px] font-semibold text-[var(--muted)]">
            {showRankCol ? (
              <th scope="col" className="hidden w-16 px-3 py-2.5 sm:table-cell">
                {t("backlog.colRank")}
              </th>
            ) : null}
            <th
              scope="col"
              aria-sort={
                sort === "code"
                  ? "ascending"
                  : sort === "code_desc"
                    ? "descending"
                    : "none"
              }
              className={cn(
                "py-2.5 pr-3 whitespace-nowrap",
                showRankCol ? "pl-2" : "pl-4",
              )}
            >
              {renderSortHeader(
                t("backlog.colCode"),
                sort === "code" ? "asc" : sort === "code_desc" ? "desc" : null,
                sort === "code" ? "code_desc" : "code",
              )}
            </th>
            <th
              scope="col"
              aria-sort={sort === "title" ? "ascending" : "none"}
              className="px-3 py-2.5"
            >
              {renderSortHeader(
                t("backlog.colTitle"),
                sort === "title" ? "asc" : null,
                sort === "title" ? "rank" : "title",
              )}
            </th>
            <th
              scope="col"
              aria-sort={
                sort === "points"
                  ? "descending"
                  : sort === "points_asc"
                    ? "ascending"
                    : "none"
              }
              className="hidden w-16 px-3 py-2.5 text-center lg:table-cell"
            >
              {renderSortHeader(
                t("backlog.colPoints"),
                sort === "points"
                  ? "desc"
                  : sort === "points_asc"
                    ? "asc"
                    : null,
                sort === "points" ? "points_asc" : "points",
              )}
            </th>
            {showSeverityCol ? (
              <th
                scope="col"
                aria-sort={sort === "severity" ? "ascending" : "none"}
                className="hidden px-3 py-2.5 md:table-cell"
              >
                {renderSortHeader(
                  t("backlog.colSeverity"),
                  sort === "severity" ? "asc" : null,
                  "severity",
                )}
              </th>
            ) : null}
            <th
              scope="col"
              aria-sort={sort === "effort" ? "descending" : "none"}
              className="hidden px-3 py-2.5 text-right xl:table-cell"
            >
              {renderSortHeader(
                t("backlog.colEffort"),
                sort === "effort" ? "desc" : null,
                "effort",
              )}
            </th>
            {showStatusCol ? (
              <th
                scope="col"
                aria-sort={sort === "status" ? "ascending" : "none"}
                className="hidden px-3 py-2.5 sm:table-cell"
              >
                {renderSortHeader(
                  t("backlog.colStatus"),
                  sort === "status" ? "asc" : null,
                  "status",
                )}
              </th>
            ) : null}
            <th scope="col" className="px-4 py-2.5 text-right">
              {t("backlog.colPlanning")}
            </th>
          </tr>
        </thead>

        {!isGrouped ? (
          <tbody>{renderRows(items)}</tbody>
        ) : (
          groups.map((group) => {
            const collapsed = collapsedGroups.has(group.key);
            return (
              <tbody key={group.key}>
                <tr className="border-b border-[var(--border)] bg-[var(--surface)]/55">
                  <td colSpan={colCount} className="p-0">
                    <button
                      type="button"
                      onClick={() => onToggleGroup(group.key)}
                      aria-expanded={!collapsed}
                      className="flex w-full items-center justify-between gap-3 px-4 py-2 text-left transition-colors hover:bg-[var(--hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--focus)]"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        {collapsed ? (
                          <ChevronRight
                            className="h-3.5 w-3.5 shrink-0 text-[var(--muted)]"
                            aria-hidden="true"
                          />
                        ) : (
                          <ChevronDown
                            className="h-3.5 w-3.5 shrink-0 text-[var(--muted)]"
                            aria-hidden="true"
                          />
                        )}
                        <GroupBadge group={group} groupBy={groupBy} />
                        <span className="rounded-full bg-[var(--panel)] px-2 py-0.5 text-[11px] font-medium tabular-nums text-[var(--muted)]">
                          {group.items.length}
                        </span>
                      </span>
                      {group.pointsSum > 0 ? (
                        <span className="shrink-0 font-mono text-[11px] font-medium tabular-nums text-[var(--muted)]">
                          {t("backlog.pointsShort", {
                            points: group.pointsSum,
                          })}
                        </span>
                      ) : null}
                    </button>
                  </td>
                </tr>
                {!collapsed ? renderRows(group.items) : null}
              </tbody>
            );
          })
        )}
      </table>
    </div>
  );
}

export function BacklogBoardView({
  columns,
  boardGroupBy,
}: {
  columns: BacklogGroup<BacklogListItem>[];
  boardGroupBy: BacklogBoardGroupBy;
}) {
  const t = useT();

  return (
    <div className="-mx-3 flex snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain px-3 pb-2 [-webkit-overflow-scrolling:touch] sm:-mx-5 sm:px-5 lg:mx-0 lg:px-0">
      {columns.map((column) => (
        <section
          key={column.key}
          className="flex w-[min(18rem,84vw)] min-w-[min(18rem,84vw)] shrink-0 snap-start flex-col rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--surface)]/50 sm:w-[272px] sm:min-w-[272px]"
        >
          <header className="flex items-center justify-between gap-2 border-b border-[var(--border)] px-3 py-2.5">
            <div className="flex min-w-0 items-center gap-2">
              <GroupBadge group={column} groupBy={boardGroupBy} />
              <span className="rounded-full bg-[var(--panel)] px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-[var(--muted)]">
                {column.items.length}
              </span>
            </div>
            {column.pointsSum > 0 ? (
              <span className="shrink-0 font-mono text-[11px] font-medium tabular-nums text-[var(--muted)]">
                {t("backlog.pointsShort", { points: column.pointsSum })}
              </span>
            ) : null}
          </header>
          <div className="flex max-h-[68vh] flex-1 flex-col gap-2 overflow-y-auto p-2.5">
            {column.items.length === 0 ? (
              <p className="rounded-[var(--radius-control)] border border-dashed border-[var(--border)] px-3 py-6 text-center text-[12px] text-[var(--muted)]">
                {t("backlog.columnEmpty")}
              </p>
            ) : (
              column.items.map((item) => (
                <BacklogItemCard
                  key={item.id}
                  item={item}
                  compact
                  showPlanning={boardGroupBy !== "planning"}
                />
              ))
            )}
          </div>
        </section>
      ))}
    </div>
  );
}

export function BacklogCardsView({
  items,
  groups,
  groupBy,
  collapsedGroups,
  onToggleGroup,
}: {
  items: BacklogListItem[];
  groups: BacklogGroup<BacklogListItem>[];
  groupBy: BacklogGroupBy;
  collapsedGroups: Set<string>;
  onToggleGroup: (key: string) => void;
}) {
  if (groupBy === "none") {
    return (
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {items.map((item) => (
          <BacklogItemCard key={item.id} item={item} />
        ))}
      </div>
    );
  }
  return (
    <div className="space-y-5">
      {groups.map((group) => {
        const collapsed = collapsedGroups.has(group.key);
        const gridId = `backlog-cards-group-${group.key}`;
        return (
          <section key={group.key} className="space-y-3">
            <BacklogGroupHeader
              group={group}
              groupBy={groupBy}
              collapsed={collapsed}
              controlsId={gridId}
              onToggle={() => onToggleGroup(group.key)}
            />
            {!collapsed ? (
              <div
                id={gridId}
                className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
              >
                {group.items.map((item) => (
                  <BacklogItemCard key={item.id} item={item} />
                ))}
              </div>
            ) : null}
          </section>
        );
      })}
    </div>
  );
}

export function BacklogLanesView({
  lanes,
  laneBy,
}: {
  lanes: BacklogLane<BacklogListItem>[];
  laneBy: BacklogLaneBy;
}) {
  const t = useT();
  return (
    <div className="space-y-3">
      {lanes.map((lane) => (
        <section
          key={lane.key}
          className="rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--surface)]/45"
        >
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-2.5">
            <div className="flex min-w-0 items-center gap-2">
              <h3
                className={cn(
                  "truncate text-[13px] font-semibold",
                  lane.isFallback ? "text-[var(--muted)]" : "text-[var(--ink)]",
                )}
              >
                {laneBy === "release" && !lane.isFallback ? (
                  <HoverPrefetchLink
                    href={`/releases/${lane.key}`}
                    className="hover:text-[var(--primary)] hover:underline"
                  >
                    {lane.label}
                  </HoverPrefetchLink>
                ) : (
                  lane.label
                )}
              </h3>
              {lane.meta ? (
                <span className="rounded-[var(--radius-chip)] border border-[var(--border)] bg-[var(--panel)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--muted)]">
                  {lane.meta}
                </span>
              ) : null}
              {lane.state && lane.state !== "NONE" && lane.state !== "UNPLANNED" ? (
                <span className="rounded-[var(--radius-chip)] bg-[var(--primary-soft)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--primary)]">
                  {lane.state}
                </span>
              ) : null}
              <span className="rounded-full bg-[var(--panel)] px-2 py-0.5 text-[11px] font-medium tabular-nums text-[var(--muted)]">
                {lane.items.length}
              </span>
            </div>
            {lane.pointsSum > 0 ? (
              <span className="font-mono text-[11px] font-medium tabular-nums text-[var(--muted)]">
                {t("backlog.pointsShort", { points: lane.pointsSum })}
              </span>
            ) : null}
          </header>
          <div className="p-3">
            {lane.items.length === 0 ? (
              <p className="rounded-[var(--radius-control)] border border-dashed border-[var(--border)] px-3 py-4 text-center text-[12px] text-[var(--muted)]">
                {t("backlog.laneEmpty")}
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {lane.items.map((item) => (
                  <BacklogItemCard
                    key={item.id}
                    item={item}
                    compact
                    showPlanning={laneBy !== "sprint"}
                    showRelease={laneBy !== "release"}
                  />
                ))}
              </div>
            )}
          </div>
        </section>
      ))}
    </div>
  );
}
