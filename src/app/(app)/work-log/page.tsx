import { Suspense } from "react";
import { auth } from "@/auth";
import { PageLoading } from "@/components/page-loading";
import { WorkLogClient } from "@/features/work-log/work-log-client";
import { bangkokTodayDate, calendarDateKey } from "@/lib/bangkok-calendar";
import { listProjectIdsWithPermission } from "@/lib/services/projects";
import {
  getMyWorkQueueTasks,
  getWorkLogReport,
} from "@/lib/services/work-logs";
import type { AppRole } from "@/lib/types";

type SearchParams = Promise<{
  from?: string;
  to?: string;
  project?: string;
  actor?: string;
  role?: string;
  category?: string;
  tab?: string;
  page?: string;
  pPage?: string;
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
  const category = sp.category?.trim() || "";
  const tabParam = sp.tab?.trim() || "";
  const tab =
    tabParam === "personal" || tabParam === "tasks" ? tabParam : "all";
  const page = Math.max(1, Number.parseInt(sp.page ?? "1", 10) || 1);
  const personalPage = Math.max(1, Number.parseInt(sp.pPage ?? "1", 10) || 1);

  const userRole = user.role as AppRole;
  const todayBangkok = calendarDateKey(bangkokTodayDate());

  const [report, workQueue, editOwnProjectIds, editAnyProjectIds] =
    await Promise.all([
      getWorkLogReport(
        user.id,
        {
          from: from || undefined,
          to: to || undefined,
          projectId: projectId || undefined,
          actorId: actorId || undefined,
          role: roleFilter || undefined,
          category: category || undefined,
          page,
          personalPage,
        },
        userRole,
      ),
      getMyWorkQueueTasks(user.id, userRole, projectId || undefined),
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
      workQueue={workQueue}
      currentUserId={user.id}
      currentUserRole={userRole}
      todayBangkok={todayBangkok}
      editOwnProjectIds={editOwnProjectIds}
      editAnyProjectIds={editAnyProjectIds}
      filters={{
        from,
        to,
        projectId,
        actorId,
        role: roleFilter,
        category,
        tab,
      }}
    />
  );
}
