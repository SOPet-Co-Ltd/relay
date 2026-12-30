import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/auth";
import { ReleaseDetailClient } from "@/features/releases/release-detail-client";
import type {
  ReleaseAssignedItem,
  ReleaseCandidateItem,
  ReleaseDetail,
  ReleasePlannedOption,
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
    if (
      error instanceof ServiceError &&
      (error.status === 403 || error.status === 404)
    ) {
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
      items={result.items as ReleaseAssignedItem[]}
      candidateItems={result.candidates.items as ReleaseCandidateItem[]}
      plannedReleases={result.plannedReleases as ReleasePlannedOption[]}
      userRole={access.effectiveRole}
      permissions={access.permissions}
    />
  );
}
