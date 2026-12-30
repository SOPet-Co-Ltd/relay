import { Suspense } from "react";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { PageLoading } from "@/components/page-loading";
import { WorkLogClient } from "@/features/work-log/work-log-client";
import {
  listProjectIdsWithPermission,
  userHasPermissionInAnyProject,
} from "@/lib/services/projects";
import { getWorkLogReport } from "@/lib/services/work-logs";
import type { AppRole } from "@/lib/types";

type SearchParams = Promise<{
  from?: string;
  to?: string;
  project?: string;
  actor?: string;
  role?: string;
  page?: string;
}>;

export default function WorkLogPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  return (
    <Suspense fallback={<PageLoading label="Loading work time" />}>
      <WorkLogContent searchParams={searchParams} />
    </Suspense>
  );
}

async function WorkLogContent({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const session = await auth();
  const user = session!.user;
  const sp = await searchParams;
  const from = sp.from?.trim() || "";
  const to = sp.to?.trim() || "";
  const projectId = sp.project?.trim() || "";
  const actorId = sp.actor?.trim() || "";
  const roleFilter = sp.role?.trim() || "";
  const page = Math.max(1, Number.parseInt(sp.page ?? "1", 10) || 1);

  const userRole = user.role as AppRole;
  if (
    !(await userHasPermissionInAnyProject(
      { id: user.id, role: userRole },
      "work_log.view",
    ))
  ) {
    redirect("/projects");
  }

  const [report, editOwnProjectIds, editAnyProjectIds] = await Promise.all([
    getWorkLogReport(
      user.id,
      {
        from: from || undefined,
        to: to || undefined,
        projectId: projectId || undefined,
        actorId: actorId || undefined,
        role: roleFilter || undefined,
        page,
      },
      userRole,
    ),
    listProjectIdsWithPermission(
      { id: user.id, role: userRole },
      "tasks.edit_own_effort",
    ),
    listProjectIdsWithPermission(
      { id: user.id, role: userRole },
      "tasks.edit_any",
    ),
  ]);

  return (
    <WorkLogClient
      key={`${from}|${to}`}
      report={report}
      currentUserId={user.id}
      editOwnProjectIds={editOwnProjectIds}
      editAnyProjectIds={editAnyProjectIds}
      filters={{ from, to, projectId, actorId, role: roleFilter }}
    />
  );
}
