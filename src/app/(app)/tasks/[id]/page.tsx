import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/auth";
import { TaskDetailClient } from "@/features/tasks/task-detail-client";
import type { TaskDetail } from "@/features/tasks/task-types";
import { ChatLoading, DetailLoading } from "@/components/page-loading";
import { IssueChat } from "@/components/issue-chat";
import { hasPermission } from "@/lib/iam";
import { ServiceError } from "@/lib/services/errors";
import { getProjectAccess } from "@/lib/services/projects";
import {
  listThreadMessages,
  resolveTaskThread,
} from "@/lib/services/chat";
import { listProjectRepositories } from "@/lib/services/github";
import { listAssignableReleasesForProject } from "@/lib/services/releases";
import { getTask } from "@/lib/services/tasks";
import { listActiveUsersForTicket } from "@/lib/services/ticket-users";
import type { AppRole } from "@/lib/types";

export default function TaskPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<DetailLoading />}>
      <TaskContent params={params} />
    </Suspense>
  );
}

async function TaskContent({ params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  const user = session!.user;
  const { id } = await params;

  let task;
  let users;
  try {
    [task, users] = await Promise.all([
      getTask(id),
      listActiveUsersForTicket(),
    ]);
  } catch (error) {
    if (error instanceof ServiceError && error.status === 404) {
      notFound();
    }
    throw error;
  }

  const access = await getProjectAccess(
    { id: user.id, role: user.role as AppRole },
    task.projectId,
  ).catch((error) => {
    if (error instanceof ServiceError && (error.status === 403 || error.status === 404)) {
      notFound();
    }
    throw error;
  });
  if (!hasPermission(access, "tasks.view")) {
    redirect(`/projects/${task.projectId}`);
  }

  const [repositories, releases] = await Promise.all([
    listProjectRepositories(task.projectId),
    listAssignableReleasesForProject(task.projectId),
  ]);

  return (
    <TaskDetailClient
      task={task as unknown as TaskDetail}
      users={users}
      userId={user.id}
      userRole={access.effectiveRole}
      permissions={access.permissions}
      repositories={repositories}
      releases={releases}
      chatSlot={
        <Suspense key="task-chat" fallback={<ChatLoading />}>
          <TaskChatSection
            taskId={task.id}
            userId={user.id}
            canPost={hasPermission(access, "tasks.comment")}
          />
        </Suspense>
      }
    />
  );
}

async function TaskChatSection({
  taskId,
  userId,
  canPost,
}: {
  taskId: string;
  userId: string;
  canPost: boolean;
}) {
  const thread = await resolveTaskThread(taskId);
  const { messages, hasMore } = await listThreadMessages(thread, { limit: 50 });
  return (
    <IssueChat
      threadPath={`/api/tasks/${taskId}/messages`}
      titleKey="tasks.chatTitle"
      subtitleKey="tasks.chatSubtitle"
      initialMessages={messages}
      currentUserId={userId}
      initialHasMore={hasMore}
      canPost={canPost}
    />
  );
}
