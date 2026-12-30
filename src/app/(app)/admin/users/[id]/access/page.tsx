import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/auth";
import { PageLoading } from "@/components/page-loading";
import { AdminUserAccessClient } from "@/features/admin/admin-user-access-client";
import { ServiceError } from "@/lib/services/errors";
import { getUserProjectAccessForAdmin } from "@/lib/services/projects";
import type { AppRole } from "@/lib/types";

export default function AdminUserAccessPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<PageLoading label="Loading permissions" rows={6} />}>
      <AdminUserAccessContent params={params} />
    </Suspense>
  );
}

async function AdminUserAccessContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await auth();
  if (!session?.user || session.user.role !== "ADMIN") {
    redirect("/projects");
  }
  const { id } = await params;

  let data;
  try {
    data = await getUserProjectAccessForAdmin(
      {
        id: session.user.id,
        username: session.user.username,
        name: session.user.name,
        role: session.user.role as AppRole,
      },
      id,
    );
  } catch (error) {
    if (error instanceof ServiceError && error.status === 404) {
      notFound();
    }
    throw error;
  }

  return (
    <AdminUserAccessClient
      targetUser={data.user}
      iamRoles={data.iamRoles}
      initialProjects={data.projects}
    />
  );
}
