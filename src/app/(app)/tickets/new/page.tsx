import { Suspense } from "react";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { NewTicketForm } from "@/features/tickets/new-ticket-form";
import { PageLoading } from "@/components/page-loading";
import { hasPermission } from "@/lib/iam";
import { listUserProjectNavs } from "@/lib/services/projects";
import { listActiveUsersForTicket } from "@/lib/services/ticket-users";
import type { AppRole } from "@/lib/types";
import { DEFAULT_PROJECT_ID, DEFAULT_PROJECT_KEY } from "@/lib/workspace";

export default function NewTicketPage({
  searchParams,
}: {
  searchParams: Promise<{ project?: string }>;
}) {
  return (
    <Suspense fallback={<PageLoading label="Loading new ticket form" rows={3} />}>
      <NewTicketContent searchParams={searchParams} />
    </Suspense>
  );
}

async function NewTicketContent({
  searchParams,
}: {
  searchParams: Promise<{ project?: string }>;
}) {
  const [session, sp, users] = await Promise.all([
    auth(),
    searchParams,
    listActiveUsersForTicket(),
  ]);
  const userId = session!.user.id;
  const role = session!.user.role as AppRole;
  const projects = await listUserProjectNavs({ id: userId, role });
  const active = projects
    .filter(
      (project) =>
        project.status === "ACTIVE" &&
        hasPermission(
          { isAdmin: role === "ADMIN", permissions: project.permissions },
          "tickets.create",
        ),
    )
    .map((project) => ({
      id: project.id,
      key: project.key,
      name: project.name,
    }));
  if (active.length === 0) {
    redirect("/tickets");
  }

  const requestedProjectId = sp.project
    ? active.find((p) => p.id === sp.project)?.id
    : undefined;
  const defaultProject =
    active.find((p) => p.id === DEFAULT_PROJECT_ID) ??
    active.find((p) => p.key === DEFAULT_PROJECT_KEY) ??
    active[0];

  return (
    <NewTicketForm
      projects={active}
      defaultProjectId={requestedProjectId ?? defaultProject?.id ?? ""}
      users={users}
      currentUserId={userId}
    />
  );
}
