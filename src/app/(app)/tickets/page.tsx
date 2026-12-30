import { Suspense } from "react";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { TicketsListClient } from "@/features/tickets/tickets-list-client";
import type { TicketListItem } from "@/features/tickets/ticket-types";
import { PageLoading } from "@/components/page-loading";
import { hasPermission } from "@/lib/iam";
import {
  listProjectIdsWithPermission,
  listUserProjectNavs,
} from "@/lib/services/projects";
import { listTickets } from "@/lib/services/tickets";
import type { AppRole } from "@/lib/types";

type SearchParams = Promise<{
  scope?: string;
  status?: string;
  project?: string;
  q?: string;
  page?: string;
  all?: string;
}>;

export default function TicketsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  return (
    <Suspense fallback={<PageLoading label="Loading tickets" />}>
      <TicketsContent searchParams={searchParams} />
    </Suspense>
  );
}

async function TicketsContent({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const session = await auth();
  const user = session!.user;
  const sp = await searchParams;
  const page = Math.max(1, Number.parseInt(sp.page ?? "1", 10) || 1);

  const role = user.role as AppRole;
  const userNavs = await listUserProjectNavs({ id: user.id, role });
  const viewNavs = userNavs.filter((p) =>
    hasPermission({ isAdmin: role === "ADMIN", permissions: p.permissions }, "tickets.view"),
  );
  if (sp.project && role !== "ADMIN" && !viewNavs.some((p) => p.id === sp.project)) {
    redirect(`/projects/${sp.project}`);
  }
  const canCreate = sp.project
    ? userNavs.some(
        (p) =>
          p.id === sp.project &&
          hasPermission(
            { isAdmin: role === "ADMIN", permissions: p.permissions },
            "tickets.create",
          ),
      )
    : userNavs.some((p) =>
        hasPermission(
          { isAdmin: role === "ADMIN", permissions: p.permissions },
          "tickets.create",
        ),
      );

  const hasExplicit =
    Boolean(sp.scope) ||
    Boolean(sp.status) ||
    Boolean(sp.all) ||
    Boolean(sp.project) ||
    Boolean(sp.q);
  if (!hasExplicit) {
    if (user.role === "MANAGEMENT") {
      redirect("/tickets?scope=my");
    }
    redirect("/tickets?status=OPEN,NEEDS_INFO,ACKNOWLEDGING");
  }
  const mine = sp.scope === "my";
  const status = sp.status;
  const q = sp.q?.trim() || undefined;

  const [result, allowedProjectIds] = await Promise.all([
    listTickets(
      {
        id: user.id,
        username: user.username,
        name: user.name ?? "",
        role,
      },
      {
        mine,
        status,
        projectId: sp.project,
        q,
        page,
      },
    ),
    listProjectIdsWithPermission({ id: user.id, role }, "tickets.view"),
  ]);

  const projects = viewNavs
    .filter((p) => allowedProjectIds === null || allowedProjectIds.includes(p.id))
    .map((p) => ({
      id: p.id,
      key: p.key,
      name: p.name,
    }));

  const inboxStatuses = "OPEN,NEEDS_INFO,ACKNOWLEDGING";
  const filter =
    mine ? "mine" : status === inboxStatuses && !sp.all ? "inbox" : "all";

  return (
    <TicketsListClient
      tickets={result.tickets as TicketListItem[]}
      total={result.total}
      page={result.page}
      totalPages={result.totalPages}
      filter={filter}
      projectId={sp.project ?? ""}
      projects={projects}
      query={q ?? ""}
      hasPrev={page > 1}
      hasNext={page < result.totalPages}
      canCreate={canCreate}
    />
  );
}
