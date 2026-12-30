import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/auth";
import { ReleaseDetailClient } from "@/features/releases/release-detail-client";
import type {
  ReleaseAssignedItem,
  ReleaseAssignedTask,
  ReleaseCandidateItem,
  ReleaseDetail,
} from "@/features/releases/release-types";
import { DetailLoading } from "@/components/page-loading";
import { hasPermission } from "@/lib/iam";
import { ServiceError } from "@/lib/services/errors";
import { getProjectAccess } from "@/lib/services/projects";
import { getRelease } from "@/lib/services/releases";
import type { AppRole } from "@/lib/types";

export default function ReleasePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<DetailLoading />}>
      <ReleaseContent params={params} />
    </Suspense>
  );
}

async function ReleaseContent({ params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  const user = session!.user;
  const { id } = await params;

  let result;
  try {
    result = await getRelease(id);
  } catch (error) {
    if (error instanceof ServiceError && error.status === 404) {
      notFound();
    }
    throw error;
  }

  const access = await getProjectAccess(
    { id: user.id, role: user.role as AppRole },
    result.release.projectId,
  ).catch((error) => {
    if (error instanceof ServiceError && (error.status === 403 || error.status === 404)) {
      notFound();
    }
    throw error;
  });
  if (!hasPermission(access, "releases.view")) {
    redirect(`/projects/${result.release.projectId}`);
  }

  return (
    <ReleaseDetailClient
      release={result.release as ReleaseDetail}
      tasks={result.tasks as ReleaseAssignedTask[]}
      items={result.items as ReleaseAssignedItem[]}
      candidateTasks={result.candidates.tasks as ReleaseAssignedTask[]}
      candidateItems={result.candidates.items as ReleaseCandidateItem[]}
      userRole={access.effectiveRole}
      permissions={access.permissions}
    />
  );
}
