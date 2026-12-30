"use client";

import { Fragment, useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  Bookmark,
  Bug,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  KanbanSquare,
  Layers,
  Package,
  Search,
} from "lucide-react";
import { toast } from "sonner";
import { HoverPrefetchLink } from "@/components/hover-prefetch-link";
import { StatusBadge } from "@/components/status-badge";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Button, buttonVariants } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DatePicker } from "@/components/ui/date-picker";
import {
  DetailCard,
  DetailLayout,
  DetailRow,
} from "@/components/ui/detail-layout";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import {
  FormCardBody,
  FormCardFooter,
  FormCardHeader,
  formCardClassName,
} from "@/components/ui/form-card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import { visibleTaskTitle } from "@/lib/create-task";
import {
  defaultPermissionsForRole,
  hasAnyPermission,
  hasPermission,
  type IamPermission,
} from "@/lib/iam";
import { nextReleaseStatuses, type ReleaseStatus } from "@/lib/release-rules";
import { cn } from "@/lib/utils";
import type { AppRole } from "@/lib/types";
import type {
  ReleaseAssignedItem,
  ReleaseCandidateItem,
  ReleaseDetail,
  ReleasePlannedOption,
} from "./release-types";

type CandidateFilter = "all" | "ready" | "in_sprint" | "no_release";

export function ReleaseDetailClient({
  release,
  items,
  candidateItems,
  plannedReleases,
  userRole,
  permissions,
}: {
  release: ReleaseDetail;
  items: ReleaseAssignedItem[];
  candidateItems: ReleaseCandidateItem[];
  plannedReleases: ReleasePlannedOption[];
  userRole: AppRole;
  permissions?: IamPermission[];
}) {
  const t = useT();
  const router = useRouter();
  const effectivePermissions =
    permissions ?? defaultPermissionsForRole(userRole);
  const canManage = hasPermission(effectivePermissions, "releases.manage");
  const canEditMeta =
    hasAnyPermission(effectivePermissions, [
      "releases.plan",
      "releases.manage",
    ]) && release.status === "PLANNED";
  const canAssign = canManage && release.status !== "CANCELLED";
  const canUnassign = canManage && release.status === "PLANNED";
  const nextStatuses = nextReleaseStatuses(release.status);

  const [pending, setPending] = useState(false);
  const [shipDialogOpen, setShipDialogOpen] = useState(false);
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);
  const [shipUnfinished, setShipUnfinished] = useState<
    "unassign" | "planned_release"
  >("unassign");
  const [shipTargetReleaseId, setShipTargetReleaseId] = useState(
    plannedReleases[0]?.id ?? "",
  );
  const [releaseName, setReleaseName] = useState(release.name);
  const [releaseDate, setReleaseDate] = useState(release.releaseDate ?? "");
  const [expandedItemIds, setExpandedItemIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [selectedItemIds, setSelectedItemIds] = useState<string[]>([]);
  const [candidateSearch, setCandidateSearch] = useState("");
  const [candidateFilter, setCandidateFilter] =
    useState<CandidateFilter>("all");

  const readyCount = useMemo(
    () => items.filter((item) => item.readyToShip).length,
    [items],
  );
  const unfinishedCount = items.length - readyCount;

  const filteredCandidates = useMemo(() => {
    const q = candidateSearch.trim().toLowerCase();
    return candidateItems.filter((item) => {
      if (candidateFilter === "ready" && !item.readyToShip) return false;
      if (candidateFilter === "in_sprint" && !item.sprintId) return false;
      if (candidateFilter === "no_release" && item.releaseId != null) {
        return false;
      }
      if (!q) return true;
      return (
        item.code.toLowerCase().includes(q) ||
        item.title.toLowerCase().includes(q)
      );
    });
  }, [candidateItems, candidateFilter, candidateSearch]);

  const validSelectedIds = useMemo(
    () =>
      selectedItemIds.filter((id) =>
        filteredCandidates.some((item) => item.id === id),
      ),
    [selectedItemIds, filteredCandidates],
  );

  const metaDirty =
    releaseDate !== (release.releaseDate ?? "") ||
    releaseName.trim() !== release.name;

  async function mutate(
    url: string,
    method: string,
    body?: unknown,
    successKey?: string,
  ) {
    setPending(true);
    try {
      const res = await fetch(url, {
        method,
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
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
        return false;
      }
      if (successKey) toast.success(t(successKey));
      router.refresh();
      return true;
    } catch {
      toast.error(t("errors.updateFailed"));
      return false;
    } finally {
      setPending(false);
    }
  }

  function toggleExpanded(itemId: string) {
    setExpandedItemIds((prev) => {
      const next = new Set(prev);
      if (next.has(itemId)) next.delete(itemId);
      else next.add(itemId);
      return next;
    });
  }

  function onAssignItem(itemId: string) {
    void mutate(
      `/api/releases/${release.id}/assign`,
      "POST",
      { backlogItemIds: [itemId] },
      "toasts.releaseAssigned",
    );
    setSelectedItemIds((prev) => prev.filter((id) => id !== itemId));
  }

  function onAssignSelectedItems() {
    if (validSelectedIds.length === 0) return;
    void mutate(
      `/api/releases/${release.id}/assign`,
      "POST",
      { backlogItemIds: validSelectedIds },
      "toasts.releaseAssigned",
    );
    setSelectedItemIds([]);
  }

  function toggleItemSelection(itemId: string) {
    setSelectedItemIds((prev) =>
      prev.includes(itemId)
        ? prev.filter((id) => id !== itemId)
        : [...prev, itemId],
    );
  }

  function toggleSelectAllFiltered() {
    if (
      filteredCandidates.length > 0 &&
      filteredCandidates.every((item) => validSelectedIds.includes(item.id))
    ) {
      setSelectedItemIds([]);
    } else {
      setSelectedItemIds(filteredCandidates.map((item) => item.id));
    }
  }

  function onUnassignItem(itemId: string) {
    void mutate(
      `/api/releases/${release.id}/assign`,
      "DELETE",
      { backlogItemIds: [itemId] },
      "toasts.releaseUnassigned",
    );
  }

  function onStatusClick(status: ReleaseStatus) {
    if (status === "SHIPPED") {
      setShipUnfinished("unassign");
      setShipTargetReleaseId(plannedReleases[0]?.id ?? "");
      setShipDialogOpen(true);
    } else if (status === "CANCELLED") {
      setCancelConfirmOpen(true);
    }
  }

  async function onConfirmShip() {
    const ok = await mutate(
      `/api/releases/${release.id}`,
      "PATCH",
      {
        status: "SHIPPED",
        ...(unfinishedCount > 0
          ? {
              unfinished: shipUnfinished,
              ...(shipUnfinished === "planned_release" && shipTargetReleaseId
                ? { targetReleaseId: shipTargetReleaseId }
                : {}),
            }
          : {}),
      },
      "toasts.releaseShipped",
    );
    if (ok) setShipDialogOpen(false);
  }

  async function onConfirmCancel() {
    const ok = await mutate(
      `/api/releases/${release.id}`,
      "PATCH",
      { status: "CANCELLED" },
      "toasts.releaseUpdated",
    );
    if (ok) setCancelConfirmOpen(false);
  }

  function onSaveMeta(e: FormEvent) {
    e.preventDefault();
    if (!releaseDate || !releaseName.trim()) return;
    void mutate(
      `/api/releases/${release.id}`,
      "PATCH",
      {
        name: releaseName.trim(),
        releaseDate,
      },
      "toasts.releaseUpdated",
    );
  }

  const scopeTitle =
    release.status === "PLANNED"
      ? t("releases.plannedItems", { count: items.length })
      : release.status === "SHIPPED"
        ? t("releases.shippedItems", { count: items.length })
        : t("releases.assignedItems", { count: items.length });

  const filterTabs: Array<{ key: CandidateFilter; label: string }> = [
    { key: "all", label: t("releases.filterAll") },
    { key: "ready", label: t("releases.filterReady") },
    { key: "in_sprint", label: t("releases.filterInSprint") },
    { key: "no_release", label: t("releases.filterNoRelease") },
  ];

  const allFilteredSelected =
    filteredCandidates.length > 0 &&
    filteredCandidates.every((item) => validSelectedIds.includes(item.id));

  return (
    <div className="space-y-5">
      <Breadcrumbs
        items={[
          {
            href: `/projects/${release.project.id}/releases`,
            label: t("releases.title"),
          },
          { label: release.name },
        ]}
      />

      <PageHeader
        eyebrow={release.project.key}
        title={release.name}
        description={
          <span className="inline-flex flex-wrap items-center gap-2">
            <StatusBadge status={release.status} kind="release" />
            <span className="inline-flex items-center gap-1 text-[12px] text-[var(--muted)]">
              <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
              {t("releases.dateLine", {
                date: release.releaseDate ?? "—",
              })}
            </span>
          </span>
        }
        actions={
          canManage && nextStatuses.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              {nextStatuses.map((status) => (
                <Button
                  key={status}
                  type="button"
                  variant={status === "CANCELLED" ? "outline" : "default"}
                  size="sm"
                  disabled={pending}
                  onClick={() => onStatusClick(status)}
                >
                  {status === "SHIPPED"
                    ? t("releases.markShipped")
                    : t("releases.markCancelled")}
                </Button>
              ))}
            </div>
          ) : null
        }
      />

      <DetailLayout
        sidebar={
          <>
            <DetailCard title={t("common.details")}>
              <DetailRow label={t("releases.colStatus")}>
                <StatusBadge status={release.status} kind="release" />
              </DetailRow>
              <DetailRow label={t("tickets.project")}>
                <HoverPrefetchLink
                  href={`/projects/${release.project.id}`}
                  className="font-medium text-[var(--primary)] hover:underline"
                >
                  {release.project.key} · {release.project.name}
                </HoverPrefetchLink>
              </DetailRow>
              <DetailRow label={t("releases.fieldDate")}>
                <span className="font-mono text-[12px]">
                  {release.releaseDate ?? "—"}
                </span>
              </DetailRow>
              <DetailRow label={t("releases.colItems")}>
                <span className="tabular-nums text-[12px]">
                  {release.status === "PLANNED"
                    ? t("releases.countsReady", {
                        ready: readyCount,
                        total: items.length,
                      })
                    : t("releases.countsItems", { count: items.length })}
                </span>
              </DetailRow>
            </DetailCard>

            {canEditMeta ? (
              <form onSubmit={onSaveMeta} className={formCardClassName()}>
                <FormCardHeader
                  title={t("releases.fieldDate")}
                  description={t("releases.editDateHint")}
                />
                <FormCardBody className="space-y-3 p-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="release-detail-name">
                      {t("releases.fieldName")}
                    </Label>
                    <Input
                      id="release-detail-name"
                      value={releaseName}
                      onChange={(e) => setReleaseName(e.target.value)}
                      maxLength={80}
                      required
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="release-detail-date">
                      {t("releases.fieldDate")}
                    </Label>
                    <DatePicker
                      id="release-detail-date"
                      value={releaseDate}
                      onChange={setReleaseDate}
                      clearable={false}
                    />
                  </div>
                </FormCardBody>
                <FormCardFooter className="px-4 py-2.5">
                  <Button
                    type="submit"
                    size="sm"
                    variant="secondary"
                    disabled={
                      pending ||
                      !releaseDate ||
                      releaseName.trim().length < 2 ||
                      !metaDirty
                    }
                  >
                    {pending ? t("common.saving") : t("common.saveChanges")}
                  </Button>
                </FormCardFooter>
              </form>
            ) : null}

            <div className="flex flex-col gap-1.5 rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--panel)] p-3">
              <HoverPrefetchLink
                href={`/projects/${release.project.id}/backlog?release=${release.id}`}
                className={cn(
                  buttonVariants({ variant: "ghost", size: "sm" }),
                  "w-full justify-start gap-2",
                )}
              >
                <Layers
                  className="h-3.5 w-3.5 text-[var(--muted)]"
                  aria-hidden="true"
                />
                {t("releases.viewBacklog")}
              </HoverPrefetchLink>
              <HoverPrefetchLink
                href={`/projects/${release.project.id}/sprints`}
                className={cn(
                  buttonVariants({ variant: "ghost", size: "sm" }),
                  "w-full justify-start gap-2",
                )}
              >
                <CalendarDays
                  className="h-3.5 w-3.5 text-[var(--muted)]"
                  aria-hidden="true"
                />
                {t("releases.viewSprints")}
              </HoverPrefetchLink>
              <HoverPrefetchLink
                href={`/projects/${release.project.id}/board`}
                className={cn(
                  buttonVariants({ variant: "ghost", size: "sm" }),
                  "w-full justify-start gap-2",
                )}
              >
                <KanbanSquare
                  className="h-3.5 w-3.5 text-[var(--muted)]"
                  aria-hidden="true"
                />
                {t("releases.viewBoard")}
              </HoverPrefetchLink>
            </div>
          </>
        }
        main={
          <>
            <section className={formCardClassName()}>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface)] px-4 py-3">
                <div className="flex items-center gap-2">
                  <Package
                    className="h-3.5 w-3.5 text-[var(--primary)]"
                    aria-hidden="true"
                  />
                  <h2 className="text-[13px] font-semibold text-[var(--ink)]">
                    {scopeTitle}
                  </h2>
                </div>
                {items.length > 0 ? (
                  <span className="text-[12px] tabular-nums text-[var(--muted)]">
                    {t("releases.readySummary", {
                      ready: readyCount,
                      total: items.length,
                    })}
                  </span>
                ) : null}
              </div>

              {items.length === 0 ? (
                <div className="p-5">
                  <EmptyState
                    title={t("releases.noAssignedItems")}
                    description={t("releases.noAssignedItemsHint")}
                  />
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="min-w-full text-left text-[13px]">
                    <thead>
                      <tr className="border-b border-[var(--border)] bg-[var(--surface)]/50 text-[11px] font-medium text-[var(--muted)]">
                        <th className="py-2 pl-4 pr-3">
                          {t("releases.colItem")}
                        </th>
                        <th className="hidden px-3 py-2 sm:table-cell">
                          {t("releases.colSprint")}
                        </th>
                        <th className="px-3 py-2">
                          {t("releases.colWorkStatus")}
                        </th>
                        {canUnassign ? <th className="py-2 pl-3 pr-4" /> : null}
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((item) => {
                        const hasTasks = item.tasks.length > 0;
                        const expanded = expandedItemIds.has(item.id);
                        return (
                          <Fragment key={item.id}>
                            <tr className="border-b border-[var(--border)] transition-colors last:border-b-0 hover:bg-[var(--hover)]">
                              <td className="py-2.5 pl-3 pr-3">
                                <div className="flex items-start gap-1.5">
                                  {hasTasks ? (
                                    <button
                                      type="button"
                                      onClick={() => toggleExpanded(item.id)}
                                      aria-expanded={expanded}
                                      aria-label={
                                        expanded
                                          ? t("releases.collapseTasks")
                                          : t("releases.expandTasks")
                                      }
                                      className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-[var(--radius-chip)] text-[var(--muted)] hover:bg-[var(--surface)] hover:text-[var(--ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)]"
                                    >
                                      {expanded ? (
                                        <ChevronDown
                                          className="h-3.5 w-3.5"
                                          aria-hidden="true"
                                        />
                                      ) : (
                                        <ChevronRight
                                          className="h-3.5 w-3.5"
                                          aria-hidden="true"
                                        />
                                      )}
                                    </button>
                                  ) : (
                                    <span className="inline-block w-5 shrink-0" />
                                  )}
                                  <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <HoverPrefetchLink
                                        href={`/backlog/${item.id}`}
                                        className="font-mono text-[12px] font-semibold text-[var(--primary)] hover:underline"
                                      >
                                        {item.code}
                                      </HoverPrefetchLink>
                                      <KindChip kind={item.kind} />
                                    </div>
                                    <p className="mt-0.5 line-clamp-1 text-[12.5px] text-[var(--ink)]">
                                      {item.title}
                                    </p>
                                  </div>
                                </div>
                              </td>
                              <td className="hidden px-3 py-2.5 text-[12px] text-[var(--muted)] sm:table-cell">
                                <SprintCell item={item} />
                              </td>
                              <td className="px-3 py-2.5">
                                <ReadinessCell
                                  readyToShip={item.readyToShip}
                                  doneTaskCount={item.doneTaskCount}
                                  totalTaskCount={item.totalTaskCount}
                                  onToggleTasks={
                                    hasTasks
                                      ? () => toggleExpanded(item.id)
                                      : undefined
                                  }
                                />
                              </td>
                              {canUnassign ? (
                                <td className="py-2.5 pl-3 pr-4 text-right">
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    disabled={pending}
                                    onClick={() => onUnassignItem(item.id)}
                                  >
                                    {t("releases.unassign")}
                                  </Button>
                                </td>
                              ) : null}
                            </tr>
                            {hasTasks && expanded ? (
                              <tr className="border-b border-[var(--border)] bg-[var(--surface)]/40 last:border-b-0">
                                <td
                                  colSpan={canUnassign ? 4 : 3}
                                  className="px-4 py-2 pl-10"
                                >
                                  <ul className="divide-y divide-[var(--border)]/70">
                                    {item.tasks.map((task) => (
                                      <li
                                        key={task.id}
                                        className="flex flex-wrap items-center justify-between gap-2 py-1.5 text-[12px]"
                                      >
                                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                                          <HoverPrefetchLink
                                            href={`/tasks/${task.id}`}
                                            className="font-mono text-[11.5px] font-medium text-[var(--primary)] hover:underline"
                                          >
                                            {task.code}
                                          </HoverPrefetchLink>
                                          <HoverPrefetchLink
                                            href={`/tasks/${task.id}`}
                                            className="truncate text-[var(--ink)] hover:underline"
                                          >
                                            {visibleTaskTitle(
                                              task.title,
                                              item.title,
                                              t("tasks.entityLabel"),
                                            )}
                                          </HoverPrefetchLink>
                                        </div>
                                        <div className="flex shrink-0 items-center gap-2">
                                          {task.sprint ? (
                                            <span className="hidden text-[11px] text-[var(--muted)] sm:inline">
                                              {task.sprint.name}
                                            </span>
                                          ) : null}
                                          {task.owner ? (
                                            <span className="text-[11px] text-[var(--muted)]">
                                              {task.owner.name}
                                            </span>
                                          ) : null}
                                          <StatusBadge
                                            status={task.status}
                                            kind="task"
                                          />
                                        </div>
                                      </li>
                                    ))}
                                  </ul>
                                </td>
                              </tr>
                            ) : null}
                          </Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {canAssign ? (
              <section className={formCardClassName()}>
                <div className="space-y-3 border-b border-[var(--border)] bg-[var(--surface)] px-4 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-[13px] font-semibold text-[var(--ink)]">
                        {t("releases.addItemsTitle", {
                          count: filteredCandidates.length,
                        })}
                      </h2>
                      <p className="mt-0.5 text-[12px] text-[var(--muted)]">
                        {release.status === "PLANNED"
                          ? t("releases.addItemsHint")
                          : t("releases.candidateHint")}
                      </p>
                    </div>
                    {validSelectedIds.length > 0 ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-[var(--radius-chip)] bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--primary)]">
                          {t("releases.selectedCount", {
                            count: validSelectedIds.length,
                          })}
                        </span>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={pending}
                          onClick={() => setSelectedItemIds([])}
                        >
                          {t("releases.clearSelection")}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          disabled={pending}
                          onClick={onAssignSelectedItems}
                        >
                          {t("releases.assignSelected", {
                            count: validSelectedIds.length,
                          })}
                        </Button>
                      </div>
                    ) : null}
                  </div>

                  {candidateItems.length > 0 ? (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap gap-1">
                        {filterTabs.map((tab) => (
                          <button
                            key={tab.key}
                            type="button"
                            onClick={() => setCandidateFilter(tab.key)}
                            className={cn(
                              "rounded-[var(--radius-chip)] px-2.5 py-1 text-[12px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)]",
                              candidateFilter === tab.key
                                ? "bg-[var(--primary-soft)] font-medium text-[var(--primary)]"
                                : "text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]",
                            )}
                          >
                            {tab.label}
                          </button>
                        ))}
                      </div>
                      <div className="relative w-full sm:w-56">
                        <Search
                          className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted)]"
                          aria-hidden="true"
                        />
                        <Input
                          value={candidateSearch}
                          onChange={(e) => setCandidateSearch(e.target.value)}
                          placeholder={t("releases.searchCandidates")}
                          className="h-8 pl-8 text-[12px]"
                        />
                      </div>
                    </div>
                  ) : null}
                </div>

                {filteredCandidates.length === 0 ? (
                  <p className="px-4 py-5 text-[13px] text-[var(--muted)]">
                    {t("releases.noCandidateItems")}
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="min-w-full text-left text-[13px]">
                      <thead>
                        <tr className="border-b border-[var(--border)] bg-[var(--surface)]/50 text-[11px] font-medium text-[var(--muted)]">
                          <th className="w-9 py-2 pl-4">
                            <Checkbox
                              checked={allFilteredSelected}
                              indeterminate={
                                !allFilteredSelected &&
                                filteredCandidates.some((item) =>
                                  validSelectedIds.includes(item.id),
                                )
                              }
                              onCheckedChange={toggleSelectAllFiltered}
                              aria-label={t("releases.selectAllItems")}
                            />
                          </th>
                          <th className="py-2 pl-3 pr-3">
                            {t("releases.colItem")}
                          </th>
                          <th className="hidden px-3 py-2 sm:table-cell">
                            {t("releases.colSprint")}
                          </th>
                          <th className="px-3 py-2">
                            {t("releases.colWorkStatus")}
                          </th>
                          <th className="py-2 pl-3 pr-4" />
                        </tr>
                      </thead>
                      <tbody>
                        {filteredCandidates.map((item) => {
                          const checked = validSelectedIds.includes(item.id);
                          return (
                            <tr
                              key={item.id}
                              className={cn(
                                "border-b border-[var(--border)] transition-colors last:border-b-0 hover:bg-[var(--hover)]",
                                checked && "bg-[var(--primary-soft)]",
                              )}
                            >
                              <td className="w-9 py-2.5 pl-4">
                                <Checkbox
                                  checked={checked}
                                  onCheckedChange={() =>
                                    toggleItemSelection(item.id)
                                  }
                                  aria-label={item.code}
                                />
                              </td>
                              <td className="py-2.5 pl-3 pr-3">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <HoverPrefetchLink
                                    href={`/backlog/${item.id}`}
                                    className="font-mono text-[12px] font-semibold text-[var(--primary)] hover:underline"
                                  >
                                    {item.code}
                                  </HoverPrefetchLink>
                                  <KindChip kind={item.kind} />
                                  {item.release ? (
                                    <span className="rounded-[var(--radius-chip)] border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-[10.5px] text-[var(--muted)]">
                                      {t("releases.moveFromRelease", {
                                        name: item.release.name,
                                      })}
                                    </span>
                                  ) : null}
                                </div>
                                <p className="mt-0.5 line-clamp-1 text-[12.5px] text-[var(--ink)]">
                                  {item.title}
                                </p>
                              </td>
                              <td className="hidden px-3 py-2.5 text-[12px] text-[var(--muted)] sm:table-cell">
                                <SprintCell item={item} />
                              </td>
                              <td className="px-3 py-2.5">
                                <ReadinessCell
                                  readyToShip={item.readyToShip}
                                  doneTaskCount={item.doneTaskCount}
                                  totalTaskCount={item.totalTaskCount}
                                />
                              </td>
                              <td className="py-2.5 pl-3 pr-4 text-right">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="secondary"
                                  disabled={pending}
                                  onClick={() => onAssignItem(item.id)}
                                >
                                  {t("releases.assign")}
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
          </>
        }
      />

      <Dialog open={shipDialogOpen} onOpenChange={setShipDialogOpen}>
        <DialogContent className="w-[min(30rem,calc(100vw-2rem))] space-y-4 p-5">
          <div>
            <DialogTitle>{t("releases.shipConfirmTitle")}</DialogTitle>
            <DialogDescription className="mt-1 space-y-1">
              <span className="block">
                {t("releases.shipSummaryReady", {
                  count: readyCount,
                  name: release.name,
                })}
              </span>
              {unfinishedCount > 0 ? (
                <span className="block font-medium text-[var(--ink)]">
                  {t("releases.shipSummaryUnfinished", {
                    count: unfinishedCount,
                  })}
                </span>
              ) : null}
            </DialogDescription>
          </div>

          {unfinishedCount > 0 ? (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="ship-unfinished">
                  {t("releases.shipUnfinishedLabel")}
                </Label>
                <Select
                  value={shipUnfinished}
                  onValueChange={(value) =>
                    setShipUnfinished(value as "unassign" | "planned_release")
                  }
                >
                  <SelectTrigger id="ship-unfinished">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="unassign">
                      {t("releases.shipUnfinishedUnassign")}
                    </SelectItem>
                    <SelectItem
                      value="planned_release"
                      disabled={plannedReleases.length === 0}
                    >
                      {t("releases.shipUnfinishedPlanned")}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {shipUnfinished === "planned_release" ? (
                <div className="space-y-1.5">
                  <Label htmlFor="ship-target-release">
                    {t("releases.shipTargetRelease")}
                  </Label>
                  <Select
                    value={shipTargetReleaseId}
                    onValueChange={setShipTargetReleaseId}
                    disabled={plannedReleases.length === 0}
                  >
                    <SelectTrigger id="ship-target-release">
                      <SelectValue
                        placeholder={t("releases.noOtherPlannedRelease")}
                      />
                    </SelectTrigger>
                    <SelectContent>
                      {plannedReleases.map((row) => (
                        <SelectItem key={row.id} value={row.id}>
                          {row.name}
                          {row.releaseDate ? ` · ${row.releaseDate}` : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ) : null}

              <p className="text-[12px] text-[var(--muted)]">
                {t("releases.shipUnfinishedNote")}
              </p>
            </div>
          ) : null}

          <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--border)] pt-3">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={pending}
              onClick={() => setShipDialogOpen(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={
                pending ||
                (unfinishedCount > 0 &&
                  shipUnfinished === "planned_release" &&
                  !shipTargetReleaseId)
              }
              onClick={() => void onConfirmShip()}
            >
              {pending ? t("common.saving") : t("releases.markShipped")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={cancelConfirmOpen}
        title={t("releases.cancelConfirmTitle")}
        description={t("releases.cancelConfirmBody", { name: release.name })}
        confirmLabel={t("releases.markCancelled")}
        cancelLabel={t("common.cancel")}
        danger
        pending={pending}
        onOpenChange={setCancelConfirmOpen}
        onConfirm={() => void onConfirmCancel()}
      />
    </div>
  );
}

function KindChip({ kind }: { kind: "PBI" | "BUG" }) {
  const isPbi = kind === "PBI";
  const Icon = isPbi ? Bookmark : Bug;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 rounded-[var(--radius-chip)] px-1.5 py-0.5 text-[10.5px] font-medium",
        isPbi
          ? "bg-[var(--primary-soft)] text-[var(--primary)]"
          : "bg-[var(--danger-soft)] text-[var(--danger)]",
      )}
    >
      <Icon className="h-2.5 w-2.5" aria-hidden="true" />
      {kind}
    </span>
  );
}

function SprintCell({
  item,
}: {
  item: Pick<ReleaseAssignedItem, "sprint" | "sprintCompleted">;
}) {
  const t = useT();
  const sprint = item.sprint ?? item.sprintCompleted;
  if (!sprint) {
    return <span>{t("releases.inBacklog")}</span>;
  }
  return (
    <HoverPrefetchLink
      href={`/sprints/${sprint.id}`}
      className="hover:text-[var(--primary)] hover:underline"
    >
      {sprint.name}
    </HoverPrefetchLink>
  );
}

function ReadinessCell({
  readyToShip,
  doneTaskCount,
  totalTaskCount,
  onToggleTasks,
}: {
  readyToShip: boolean;
  doneTaskCount: number;
  totalTaskCount: number;
  onToggleTasks?: () => void;
}) {
  const t = useT();
  const badgeLabel = readyToShip
    ? t("releases.readyBadge")
    : totalTaskCount > 0
      ? t("releases.unfinishedBadge")
      : t("releases.notStartedBadge");

  const ratioText =
    totalTaskCount > 0
      ? t("releases.tasksDoneRatio", {
          done: doneTaskCount,
          total: totalTaskCount,
        })
      : t("releases.noTasksYet");

  return (
    <div className="flex flex-col items-start gap-0.5">
      <span
        className={cn(
          "inline-flex items-center gap-1.5 rounded-[var(--radius-chip)] px-1.5 py-0.5 text-[11px] font-medium",
          readyToShip
            ? "bg-[var(--success)]/12 text-[var(--success)]"
            : "bg-[var(--surface)] text-[var(--muted)]",
        )}
      >
        <span
          className={cn(
            "h-1.5 w-1.5 rounded-full",
            readyToShip ? "bg-[var(--success)]" : "bg-[var(--muted)]",
          )}
          aria-hidden="true"
        />
        {badgeLabel}
      </span>
      {onToggleTasks ? (
        <button
          type="button"
          onClick={onToggleTasks}
          className="text-[11px] tabular-nums text-[var(--muted)] hover:text-[var(--primary)] hover:underline"
        >
          {ratioText}
        </button>
      ) : (
        <span className="text-[11px] tabular-nums text-[var(--muted)]">
          {ratioText}
        </span>
      )}
    </div>
  );
}
