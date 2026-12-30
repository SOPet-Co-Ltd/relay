import { Suspense } from "react";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { PageLoading } from "@/components/page-loading";
import { NewIssueForm } from "@/features/issues/new-issue-form";
import { getIssueCreateSettings } from "@/lib/app-settings";
import { hasPermission } from "@/lib/iam";
import { listUserProjectNavs } from "@/lib/services/projects";
import {
  DEFAULT_PROJECT_ID,
  DEFAULT_PROJECT_KEY,
} from "@/lib/workspace";
import type { AppRole } from "@/lib/types";

export default function NewIssuePage({
  searchParams,
}: {
  searchParams: Promise<{ project?: string }>;
}) {
  return (
    <Suspense fallback={<PageLoading label="Loading new issue form" rows={3} />}>
      <NewIssueContent searchParams={searchParams} />
    </Suspense>
  );
}

async function NewIssueContent({
  searchParams,
}: {
  searchParams: Promise<{ project?: string }>;
}) {
  const [session, sp, settings] = await Promise.all([
    auth(),
    searchParams,
    getIssueCreateSettings(),
  ]);
  const user = session?.user;
  if (!user?.id) {
    redirect("/login");
  }
  const role = user.role as AppRole;
  const userProjects = await listUserProjectNavs({ id: user.id, role });
  const allowedActive = userProjects.filter(
    (p) =>
      p.status === "ACTIVE" &&
      hasPermission(
        { isAdmin: role === "ADMIN", permissions: p.permissions },
        "backlog.create_bug",
      ),
  );

  if (sp.project) {
    const requested = allowedActive.find((p) => p.id === sp.project);
    if (!requested) {
      const isMember = userProjects.some((p) => p.id === sp.project);
      redirect(isMember ? `/projects/${sp.project}/backlog` : "/tickets/new");
    }
    return (
      <NewIssueForm
        projectId={requested.id}
        requireMedia={settings.requireMedia}
        mediaHint={settings.mediaHint}
      />
    );
  }

  const fallbackProject =
    allowedActive.find((p) => p.id === DEFAULT_PROJECT_ID) ??
    allowedActive.find((p) => p.key === DEFAULT_PROJECT_KEY) ??
    allowedActive[0];
  if (!fallbackProject) {
    redirect("/tickets/new");
  }

  return (
    <NewIssueForm
      projectId={fallbackProject.id}
      requireMedia={settings.requireMedia}
      mediaHint={settings.mediaHint}
    />
  );
}
