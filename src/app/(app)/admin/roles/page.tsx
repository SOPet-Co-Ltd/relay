import { Suspense } from "react";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { PageLoading } from "@/components/page-loading";
import { AdminRolesClient } from "@/features/admin/admin-roles-client";
import { listWorkspaceIamRolesFresh } from "@/lib/services/iam-roles";

export default function AdminRolesPage() {
  return (
    <Suspense fallback={<PageLoading label="Loading roles" rows={6} />}>
      <AdminRolesContent />
    </Suspense>
  );
}

async function AdminRolesContent() {
  const session = await auth();
  if (session?.user?.role !== "ADMIN") {
    redirect("/projects");
  }
  const roles = await listWorkspaceIamRolesFresh();
  return <AdminRolesClient initialRoles={roles} />;
}
