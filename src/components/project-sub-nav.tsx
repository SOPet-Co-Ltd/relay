"use client";

import {
  CalendarRange,
  ChevronRight,
  ClipboardList,
  Columns3,
  FileBarChart2,
  FolderKanban,
  GanttChartSquare,
  Inbox,
  Layers,
  Rocket,
} from "lucide-react";
import { HoverPrefetchLink } from "@/components/hover-prefetch-link";
import { useNavProjects } from "@/components/layout/active-project-context";
import { useT } from "@/i18n/locale-provider";
import { hasPermission } from "@/lib/iam";
import { cn } from "@/lib/utils";

export type ProjectSubNavActive =
  | "overview"
  | "tickets"
  | "backlog"
  | "requirements"
  | "phases"
  | "sprints"
  | "board"
  | "releases"
  | "test_cases"
  | "progress";

type TabDef = {
  key: ProjectSubNavActive;
  href: string;
  labelKey: string;
  icon: React.ComponentType<{ className?: string }>;
  /** Shows a subtle step chevron before the item to communicate ticket-to-release flow. */
  flowArrowAfter?: boolean;
};

export function ProjectSubNav({
  projectId,
  active,
  showProgress = false,
  className,
}: {
  projectId: string;
  active: ProjectSubNavActive;
  showProgress?: boolean;
  className?: string;
}) {
  const t = useT();
  const { projects, isAdmin } = useNavProjects();
  const project = projects.find((p) => p.id === projectId) ?? null;
  const canSee = (perm: NonNullable<typeof project>["permissions"][number]) =>
    isAdmin ||
    !project ||
    hasPermission({ isAdmin: false, permissions: project.permissions }, perm);

  const tabs: TabDef[] = [
    {
      key: "overview",
      href: `/projects/${projectId}`,
      labelKey: "projects.navOverview",
      icon: FolderKanban,
    },
    ...(canSee("tickets.view")
      ? [
          {
            key: "tickets" as const,
            href: `/tickets?project=${projectId}`,
            labelKey: "nav.tickets",
            icon: Inbox,
            flowArrowAfter: true,
          },
        ]
      : []),
    ...(canSee("backlog.view")
      ? [
          {
            key: "backlog" as const,
            href: `/projects/${projectId}/backlog`,
            labelKey: "nav.backlog",
            icon: Layers,
            flowArrowAfter: true,
          },
        ]
      : []),
    ...(canSee("sprints.view")
      ? [
          {
            key: "sprints" as const,
            href: `/projects/${projectId}/sprints`,
            labelKey: "nav.sprints",
            icon: CalendarRange,
            flowArrowAfter: true,
          },
        ]
      : []),
    ...(canSee("tasks.view")
      ? [
          {
            key: "board" as const,
            href: `/projects/${projectId}/board`,
            labelKey: "nav.board",
            icon: Columns3,
            flowArrowAfter: true,
          },
        ]
      : []),
    ...(canSee("releases.view")
      ? [
          {
            key: "releases" as const,
            href: `/projects/${projectId}/releases`,
            labelKey: "nav.releases",
            icon: Rocket,
          },
        ]
      : []),
    ...(canSee("planning.view")
      ? [
          {
            key: "phases" as const,
            href: `/projects/${projectId}/phases`,
            labelKey: "nav.planning",
            icon: GanttChartSquare,
          },
        ]
      : []),
    ...(canSee("test_cases.view")
      ? [
          {
            key: "test_cases" as const,
            href: `/projects/${projectId}/test-cases`,
            labelKey: "nav.testCases",
            icon: ClipboardList,
          },
        ]
      : []),
    ...(showProgress && canSee("progress.view")
      ? [
          {
            key: "progress" as const,
            href: `/progress?project=${projectId}`,
            labelKey: "nav.progress",
            icon: FileBarChart2,
          },
        ]
      : []),
  ];

  return (
    <nav
      aria-label={t("projects.navLabel")}
      className={cn(
        "no-scrollbar -mx-3 flex items-center gap-0.5 overflow-x-auto overscroll-x-contain border-b border-[var(--border)] px-3 [-webkit-overflow-scrolling:touch] sm:-mx-5 sm:px-5 md:hidden",
        className,
      )}
    >
      {tabs.map((tab) => {
        const Icon = tab.icon;
        const isCurrent = tab.key === active;
        return (
          <div key={tab.key} className="flex shrink-0 items-center">
            <HoverPrefetchLink
              href={tab.href}
              aria-current={isCurrent ? "page" : undefined}
              className={cn(
                "inline-flex items-center gap-1.5 border-b-2 px-2.5 py-2 text-[13px] whitespace-nowrap transition-colors duration-150 [@media(pointer:coarse)]:min-h-11",
                isCurrent
                  ? "border-[var(--primary)] font-medium text-[var(--primary)]"
                  : "border-transparent text-[var(--muted)] hover:border-[var(--border-strong)] hover:text-[var(--ink)]",
              )}
            >
              <Icon
                className={cn(
                  "h-3.5 w-3.5 shrink-0",
                  isCurrent ? "text-[var(--primary)]" : "text-[var(--muted)]",
                )}
                aria-hidden="true"
              />
              <span>{t(tab.labelKey)}</span>
            </HoverPrefetchLink>
            {tab.flowArrowAfter ? (
              <ChevronRight
                className="h-3 w-3 shrink-0 text-[var(--border-strong)]"
                aria-hidden="true"
              />
            ) : null}
          </div>
        );
      })}
    </nav>
  );
}
