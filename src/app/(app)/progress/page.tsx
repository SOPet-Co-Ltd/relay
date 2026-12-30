import { Suspense } from "react";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import {
  ProgressEffortSections,
  ProgressFilters,
} from "@/features/report/progress-report-client";
import { ReportClient, ReportLoadingFallback } from "@/features/report/report-client";
import { homePathForRole } from "@/lib/home-path";
import { listProjectIdsWithPermission } from "@/lib/services/projects";
import type { AppRole } from "@/lib/types";
import {
  getWorkspaceProgressStats,
  parseWeekParam,
  weekKey,
} from "@/lib/qa-report-stats";
import {
  getTicketIntakeMetrics,
  loadProgressEffortContext,
} from "@/lib/services/effort-reports";

type SearchParams = Promise<{
  week?: string;
  project?: string;
  sprint?: string;
  release?: string;
}>;

export default function ProgressPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  return (
    <Suspense fallback={<ReportLoadingFallback variant="workspace" />}>
      <ProgressContent searchParams={searchParams} />
    </Suspense>
  );
}

async function ProgressContent({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const [session, sp] = await Promise.all([auth(), searchParams]);
  const user = session!.user;
  const role = user.role as AppRole;
  const allowedProjectIds = await listProjectIdsWithPermission(
    { id: user.id, role },
    "progress.view",
  );
  if (allowedProjectIds !== null && allowedProjectIds.length === 0) {
    redirect(homePathForRole(user.role));
  }
  const effectiveProjectParam =
    allowedProjectIds === null
      ? sp.project
      : sp.project && allowedProjectIds.includes(sp.project)
        ? sp.project
        : allowedProjectIds[0];

  const weekStart = parseWeekParam(sp.week);
  const [report, effortContext, prefetchedIntake] = await Promise.all([
    getWorkspaceProgressStats(weekStart),
    loadProgressEffortContext({
      projectId: effectiveProjectParam,
      sprintId: sp.sprint,
      releaseId: sp.release,
    }),
    effectiveProjectParam
      ? getTicketIntakeMetrics(effectiveProjectParam)
      : Promise.resolve(null),
  ]);
  const intakeMetrics =
    prefetchedIntake && effectiveProjectParam === effortContext.project.id
      ? prefetchedIntake
      : await getTicketIntakeMetrics(effortContext.project.id);
  const visibleProjects =
    allowedProjectIds === null
      ? effortContext.projects
      : effortContext.projects.filter((p) => allowedProjectIds.includes(p.id));

  return (
    <ReportClient
      report={report}
      variant="workspace"
      progressParams={{
        project: effortContext.project.id,
        sprint: effortContext.sprintId,
        release: effortContext.releaseId,
      }}
      afterHeader={
        <>
          <ProgressFilters
            projectId={effortContext.project.id}
            sprintId={effortContext.sprintId}
            releaseId={effortContext.releaseId}
            week={sp.week ? weekKey(weekStart) : null}
            projects={visibleProjects}
            sprints={effortContext.sprints}
            releases={effortContext.releases}
          />
          <ProgressEffortSections
            effort={effortContext.effort}
            sprintReport={effortContext.sprintReport}
            intakeMetrics={intakeMetrics}
          />
        </>
      }
    />
  );
}
