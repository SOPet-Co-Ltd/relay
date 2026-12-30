"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { formatDistanceToNow } from "date-fns";
import { enUS, th } from "date-fns/locale";
import { HoverPrefetchLink } from "@/components/hover-prefetch-link";
import { ProjectSubNav } from "@/components/project-sub-nav";
import { StatusBadge } from "@/components/status-badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { SearchInput } from "@/components/ui/search-input";
import { PageHeader } from "@/components/ui/page-header";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useLocale, useT } from "@/i18n/locale-provider";
import { cn } from "@/lib/utils";
import type { TicketListItem } from "./ticket-types";

type FilterKey = "all" | "mine" | "inbox";

function hrefForFilter(
  filter: FilterKey,
  projectId?: string,
  query?: string,
  page?: number,
) {
  const params = new URLSearchParams();
  if (filter === "mine") params.set("scope", "my");
  else if (filter === "inbox")
    params.set("status", "OPEN,NEEDS_INFO,ACKNOWLEDGING");
  else params.set("all", "1");
  if (projectId) params.set("project", projectId);
  if (query?.trim()) params.set("q", query.trim());
  if (page && page > 1) params.set("page", String(page));
  return `/tickets?${params.toString()}`;
}

export function TicketsListClient({
  tickets,
  total,
  page,
  totalPages,
  filter,
  projectId = "",
  projects = [],
  query = "",
  hasPrev,
  hasNext,
  canCreate = true,
}: {
  tickets: TicketListItem[];
  total: number;
  page: number;
  totalPages: number;
  filter: FilterKey;
  projectId?: string;
  projects?: Array<{ id: string; key: string; name: string }>;
  query?: string;
  hasPrev: boolean;
  hasNext: boolean;
  canCreate?: boolean;
}) {
  const t = useT();
  const router = useRouter();
  const { locale } = useLocale();
  const dateLocale = locale === "th" ? th : enUS;
  const [searchText, setSearchText] = useState(query);
  const [prevQuery, setPrevQuery] = useState(query);
  if (prevQuery !== query) {
    setPrevQuery(query);
    setSearchText(query);
  }

  const filters: Array<{ key: FilterKey; label: string }> = [
    { key: "all", label: t("tickets.filterAll") },
    { key: "mine", label: t("tickets.filterMine") },
    { key: "inbox", label: t("tickets.filterInbox") },
  ];

  function onSearchSubmit(e: FormEvent) {
    e.preventDefault();
    router.push(hrefForFilter(filter, projectId, searchText));
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title={t("tickets.title")}
        description={t("tickets.subtitle")}
        actions={
          canCreate ? (
            <HoverPrefetchLink
              href={projectId ? `/tickets/new?project=${projectId}` : "/tickets/new"}
              className={buttonVariants()}
            >
              {t("tickets.newTicket")}
            </HoverPrefetchLink>
          ) : undefined
        }
      />

      {projectId ? (
        <ProjectSubNav projectId={projectId} active="tickets" />
      ) : null}

      <div className="flex flex-col gap-2 border-b border-[var(--border)] sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-3">
        <div className="no-scrollbar flex flex-nowrap gap-1 overflow-x-auto overscroll-x-contain [-webkit-overflow-scrolling:touch]">
          {filters.map((item) => (
            <HoverPrefetchLink
              key={item.key}
              href={hrefForFilter(item.key, projectId, query)}
              className={cn(
                "shrink-0 whitespace-nowrap border-b-2 px-2.5 py-2 text-[13px] transition-colors [@media(pointer:coarse)]:min-h-11",
                filter === item.key
                  ? "border-[var(--primary)] font-medium text-[var(--primary)]"
                  : "border-transparent text-[var(--muted)] hover:border-[var(--border-strong)] hover:text-[var(--ink)]",
              )}
            >
              {item.label}
            </HoverPrefetchLink>
          ))}
        </div>
        <div className="flex w-full flex-col gap-2 pb-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center sm:pb-1.5">
          {projects.length > 1 ? (
            <Select
              value={projectId || "__all__"}
              onValueChange={(value) => {
                const nextProject = value === "__all__" ? "" : value;
                router.push(hrefForFilter(filter, nextProject, query));
              }}
            >
              <SelectTrigger
                aria-label={t("tickets.filterProject")}
                className="h-[var(--control-h)] w-full text-[13px] sm:h-8 sm:w-[180px]"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">
                  {t("tickets.allProjects")}
                </SelectItem>
                {projects.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.key} · {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
          <form onSubmit={onSearchSubmit} className="flex w-full items-center gap-1.5 sm:w-auto">
            <SearchInput
              size="sm"
              value={searchText}
              onValueChange={setSearchText}
              onClear={() => {
                if (query) router.push(hrefForFilter(filter, projectId, ""));
              }}
              placeholder={t("tickets.searchPlaceholder")}
              aria-label={t("tickets.searchPlaceholder")}
              clearLabel={t("issues.clearSearch")}
              wrapperClassName="flex-1 sm:w-[210px] sm:flex-none"
            />
            <Button type="submit" variant="secondary" size="sm" className="shrink-0">
              {t("common.search")}
            </Button>
          </form>
        </div>
      </div>

      {tickets.length === 0 ? (
        <EmptyState
          title={total === 0 ? t("tickets.emptyFirst") : t("tickets.empty")}
          action={
            canCreate ? (
              <HoverPrefetchLink
                href={projectId ? `/tickets/new?project=${projectId}` : "/tickets/new"}
                className={buttonVariants({ variant: "secondary" })}
              >
                {t("tickets.newTicket")}
              </HoverPrefetchLink>
            ) : undefined
          }
        />
      ) : (
        <div className="overflow-x-auto rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--panel)]">
          <table className="min-w-full text-left text-[13px]">
            <thead className="bg-[var(--surface)]">
              <tr className="border-b border-[var(--border)] text-[11px] font-semibold text-[var(--muted)]">
                <th className="px-4 py-2.5">{t("tickets.colTitle")}</th>
                <th className="hidden px-3 py-2.5 sm:table-cell">
                  {t("tickets.colStatus")}
                </th>
                <th className="hidden px-3 py-2.5 md:table-cell">
                  {t("tickets.backlogCodeCol")}
                </th>
                <th className="hidden px-3 py-2.5 md:table-cell">
                  {t("tickets.colProject")}
                </th>
                <th className="hidden px-3 py-2.5 lg:table-cell">
                  {t("tickets.colOpener")}
                </th>
                <th className="px-4 py-2.5 text-right">
                  {t("tickets.colUpdated")}
                </th>
              </tr>
            </thead>
            <tbody>
              {tickets.map((ticket) => (
                <tr
                  key={ticket.id}
                  className="border-b border-[var(--border)] last:border-b-0 hover:bg-[var(--hover)]"
                >
                  <td className="px-3 py-2.5 sm:px-4">
                    <HoverPrefetchLink
                      href={`/tickets/${ticket.id}`}
                      className="font-medium text-[var(--ink)] hover:underline"
                    >
                      {ticket.title}
                    </HoverPrefetchLink>
                    <div className="mt-1 flex flex-wrap items-center gap-2 sm:hidden">
                      <StatusBadge status={ticket.status} kind="ticket" />
                      {ticket.backlogItem ? (
                        <HoverPrefetchLink
                          href={`/backlog/${ticket.backlogItem.id}`}
                          className="font-mono text-[11px] text-[var(--primary)] hover:underline"
                        >
                          {ticket.backlogItem.code}
                        </HoverPrefetchLink>
                      ) : null}
                    </div>
                  </td>
                  <td className="hidden px-3 py-2.5 sm:table-cell">
                    <StatusBadge status={ticket.status} kind="ticket" />
                  </td>
                  <td className="hidden px-3 py-2.5 md:table-cell">
                    {ticket.backlogItem ? (
                      <HoverPrefetchLink
                        href={`/backlog/${ticket.backlogItem.id}`}
                        className="font-mono text-[12px] text-[var(--primary)] hover:underline"
                      >
                        {ticket.backlogItem.code}
                      </HoverPrefetchLink>
                    ) : (
                      <span className="text-[var(--muted)]">—</span>
                    )}
                  </td>
                  <td className="hidden px-3 py-2.5 text-[var(--muted)] md:table-cell">
                    <HoverPrefetchLink
                      href={`/projects/${ticket.project.id}`}
                      className="hover:text-[var(--ink)] hover:underline"
                    >
                      {ticket.project.key}
                    </HoverPrefetchLink>
                  </td>
                  <td className="hidden px-3 py-2.5 text-[var(--muted)] lg:table-cell">
                    {ticket.openedBy.name}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right text-[var(--muted)] sm:px-4">
                    {formatDistanceToNow(new Date(ticket.updatedAt), {
                      addSuffix: true,
                      locale: dateLocale,
                    })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {totalPages > 1 ? (
        <div className="flex items-center justify-between text-[12px] text-[var(--muted)]">
          <p>{t("common.pageOf", { page, totalPages })}</p>
          <div className="flex gap-2">
            {hasPrev ? (
              <HoverPrefetchLink
                href={hrefForFilter(filter, projectId, query, page - 1)}
                className={buttonVariants({ variant: "secondary", size: "sm" })}
              >
                {t("common.previous")}
              </HoverPrefetchLink>
            ) : null}
            {hasNext ? (
              <HoverPrefetchLink
                href={hrefForFilter(filter, projectId, query, page + 1)}
                className={buttonVariants({ variant: "secondary", size: "sm" })}
              >
                {t("common.next")}
              </HoverPrefetchLink>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
