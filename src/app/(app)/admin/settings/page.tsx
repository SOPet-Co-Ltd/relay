import { Suspense } from "react";
import { prisma } from "@/lib/db";
import { getGitHubConnectionSummary } from "@/lib/services/github";
import { PageLoading } from "@/components/page-loading";
import { AdminSettingsClient } from "@/features/admin/settings-client";

export default function AdminSettingsPage() {
  return (
    <Suspense fallback={<PageLoading label="Loading workspace settings" rows={4} />}>
      <AdminSettingsContent />
    </Suspense>
  );
}

async function AdminSettingsContent() {
  const [settings, githubConnection] = await Promise.all([
    prisma.appSetting.findMany({ orderBy: { key: "asc" } }),
    getGitHubConnectionSummary(),
  ]);
  return (
    <AdminSettingsClient
      settings={settings}
      githubConnection={githubConnection}
    />
  );
}
