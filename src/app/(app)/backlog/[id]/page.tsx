import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/auth";
import { BacklogDetailClient } from "@/features/backlog/backlog-detail-client";
import type { BacklogDetail } from "@/features/backlog/backlog-types";
import { ChatLoading, DetailLoading } from "@/components/page-loading";
import { IssueChat } from "@/components/issue-chat";
import { hasPermission } from "@/lib/iam";
import { ServiceError } from "@/lib/services/errors";
import { getBacklogItem, listProjectEpics } from "@/lib/services/backlog";
import { getProjectAccess } from "@/lib/services/projects";
import { listAssignableReleasesForProject } from "@/lib/services/releases";
import {
  listFunctionalRequirements,
  listFunctionalRequirementsForBacklogItem,
} from "@/lib/services/functional-requirements";
import { listActiveUsersForTicket } from "@/lib/services/ticket-users";
import {
  listThreadMessages,
  resolveBacklogThread,
} from "@/lib/services/chat";
import type { AppRole } from "@/lib/types";

export default function BacklogItemPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<DetailLoading />}>
      <BacklogItemContent params={params} />
    </Suspense>
  );
}

async function BacklogItemContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await auth();
  const user = session!.user;
  const { id } = await params;

  let item;
  try {
    item = await getBacklogItem(id);
  } catch (error) {
    if (error instanceof ServiceError && error.status === 404) {
      notFound();
    }
    throw error;
  }

  const access = await getProjectAccess(
    { id: user.id, role: user.role as AppRole },
    item.projectId,
  ).catch((error) => {
    if (error instanceof ServiceError && (error.status === 403 || error.status === 404)) {
      notFound();
    }
    throw error;
  });
  if (!hasPermission(access, "backlog.view")) {
    redirect(`/projects/${item.projectId}`);
  }

  const [{ epics }, users, linkedRequirements, reqResult, releases] =
    await Promise.all([
      listProjectEpics(item.projectId),
      listActiveUsersForTicket(),
      listFunctionalRequirementsForBacklogItem(item.id),
      item.kind === "PBI"
        ? listFunctionalRequirements(item.projectId)
        : Promise.resolve({ requirements: [] }),
      listAssignableReleasesForProject(item.projectId),
    ]);

  const projectRequirements = reqResult.requirements.map((r) => ({
    id: r.id,
    funcReqId: r.funcReqId,
    title: r.title,
    pageModule: r.pageModule,
  }));

  return (
    <BacklogDetailClient
      item={item as BacklogDetail}
      epics={epics}
      releases={releases}
      users={users}
      linkedRequirements={linkedRequirements}
      projectRequirements={projectRequirements}
      userId={user.id}
      userRole={access.effectiveRole}
      permissions={access.permissions}
      chatSlot={
        <Suspense key="backlog-chat" fallback={<ChatLoading />}>
          <BacklogChatSection
            itemId={item.id}
            userId={user.id}
            canPost={hasPermission(access, "backlog.comment")}
          />
        </Suspense>
      }
    />
  );
}

async function BacklogChatSection({
  itemId,
  userId,
  canPost,
}: {
  itemId: string;
  userId: string;
  canPost: boolean;
}) {
  const thread = await resolveBacklogThread(itemId);
  const { messages, hasMore } = await listThreadMessages(thread, { limit: 50 });
  return (
    <IssueChat
      threadPath={`/api/backlog-items/${itemId}/messages`}
      titleKey="backlog.chatTitle"
      subtitleKey="backlog.chatSubtitle"
      initialMessages={messages}
      currentUserId={userId}
      initialHasMore={hasMore}
      canPost={canPost}
    />
  );
}
