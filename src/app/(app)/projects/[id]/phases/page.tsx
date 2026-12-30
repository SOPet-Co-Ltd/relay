import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/auth";
import { PageLoading } from "@/components/page-loading";
import {
  PlanningWorkspaceClient,
  type PlanningTab,
} from "@/features/planning/planning-workspace-client";
import {
  bangkokTodayDate,
  formatCalendarDateString,
} from "@/lib/bangkok-calendar";
import { hasPermission } from "@/lib/iam";
import { canViewProjectSection } from "@/lib/project-access";
import { ServiceError } from "@/lib/services/errors";
import { listProjectPlanningWorkspace } from "@/lib/services/phases";
import { getProjectAccess } from "@/lib/services/projects";
import { listActiveUsersForTicket } from "@/lib/services/ticket-users";
import type { AppRole } from "@/lib/types";

type SearchParams = Promise<{ tab?: string; fr?: string }>;

function parsePlanningTab(raw: string | undefined): PlanningTab {
  if (raw === "requirements" || raw === "timeline") return raw;
  return "hierarchy";
}

export default function ProjectPhasesPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: SearchParams;
}) {
  return (
    <Suspense fallback={<PageLoading label="Loading planning workspace" />}>
      <PlanningContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function PlanningContent({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: SearchParams;
}) {
  const session = await auth();
  const user = session!.user;
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const access = await getProjectAccess(
    { id: user.id, role: user.role as AppRole },
    id,
  ).catch((error) => {
    if (
      error instanceof ServiceError &&
      (error.status === 404 || error.status === 403)
    ) {
      notFound();
    }
    throw error;
  });

  if (!canViewProjectSection(access, "planning")) {
    redirect(`/projects/${id}`);
  }

  let data;
  let users;
  try {
    [data, users] = await Promise.all([
      listProjectPlanningWorkspace(id),
      listActiveUsersForTicket(),
    ]);
  } catch (error) {
    if (error instanceof ServiceError && error.status === 404) {
      notFound();
    }
    throw error;
  }

  const canManagePhases = hasPermission(access, "planning.manage_phases");
  const canManageRequirements = hasPermission(
    access,
    "planning.manage_requirements",
  );
  const canManage = canManagePhases || canManageRequirements;
  const canCreatePbi = hasPermission(access, "backlog.create_pbi");

  return (
    <PlanningWorkspaceClient
      project={data.project}
      phases={data.phases}
      requirements={data.requirements}
      pbis={data.pbis}
      sprints={data.sprints}
      users={users}
      currentUserId={user.id}
      canManage={canManage}
      canManagePhases={canManagePhases}
      canManageRequirements={canManageRequirements}
      canCreatePbi={canCreatePbi}
      initialTab={parsePlanningTab(sp.tab)}
      initialFrId={sp.fr ?? null}
      todayIso={formatCalendarDateString(bangkokTodayDate()) ?? ""}
    />
  );
}
