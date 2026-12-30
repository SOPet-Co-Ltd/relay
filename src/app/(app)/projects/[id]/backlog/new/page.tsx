import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/auth";
import { PageLoading } from "@/components/page-loading";
import { NewPbiClient } from "@/features/backlog/new-pbi-client";
import { canCreateBacklogItem, canManageEpics } from "@/lib/permissions";
import { canViewProjectSection } from "@/lib/project-access";
import { listProjectEpics } from "@/lib/services/backlog";
import { ServiceError } from "@/lib/services/errors";
import { listFunctionalRequirements } from "@/lib/services/functional-requirements";
import { getProject, getProjectAccess } from "@/lib/services/projects";
import type { AppRole } from "@/lib/types";

type SearchParams = Promise<{ fr?: string }>;

export default function NewProjectPbiPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: SearchParams;
}) {
  return (
    <Suspense fallback={<PageLoading label="Loading PBI form" />}>
      <NewPbiContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function NewPbiContent({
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

  if (!canViewProjectSection(access, "backlog")) {
    redirect(`/projects/${id}`);
  }

  const effectiveRole =
    user.role === "ADMIN" ? "ADMIN" : (access.effectiveRole as AppRole);
  if (
    !canCreateBacklogItem(user.role as AppRole, "PBI") &&
    !canCreateBacklogItem(effectiveRole, "PBI")
  ) {
    redirect(`/projects/${id}/backlog`);
  }

  let project;
  let epicResult;
  let reqResult;
  try {
    [project, epicResult, reqResult] = await Promise.all([
      getProject(id),
      listProjectEpics(id),
      listFunctionalRequirements(id),
    ]);
  } catch (error) {
    if (error instanceof ServiceError && error.status === 404) {
      notFound();
    }
    throw error;
  }

  const requirements = reqResult.requirements.map((r) => ({
    id: r.id,
    funcReqId: r.funcReqId,
    title: r.title,
    pageModule: r.pageModule,
    workItemType: r.workItemType,
    linkedPbiCount: r.backlogItems.length,
  }));

  const initialFrId =
    sp.fr && requirements.some((r) => r.id === sp.fr) ? sp.fr : "";

  return (
    <NewPbiClient
      project={{
        id: project.id,
        key: project.key,
        name: project.name,
        status: project.status,
      }}
      epics={epicResult.epics}
      requirements={requirements}
      initialFrId={initialFrId}
      canManageEpics={
        canManageEpics(user.role as AppRole) || canManageEpics(effectiveRole)
      }
    />
  );
}
