"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  GitBranch,
  GitPullRequest,
  Link2,
  RefreshCw,
  X,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/i18n/locale-provider";
import { mapApiError, taskStatusLabel } from "@/i18n/labels";
import { buildBranchName } from "@/lib/github/task-matcher";
import type { ProjectRepositoryView } from "@/lib/services/github";
import { cn } from "@/lib/utils";
import type { TaskGitLinkView } from "./task-types";

function prPillClass(state: TaskGitLinkView["prState"]): string {
  if (state === "MERGED") {
    return "border-[var(--mark-deploy)]/30 bg-[var(--mark-deploy)]/10 text-[var(--mark-deploy)]";
  }
  if (state === "OPEN") {
    return "border-[var(--mark-resolved)]/30 bg-[var(--mark-resolved)]/10 text-[var(--mark-resolved)]";
  }
  if (state === "CLOSED") {
    return "border-[var(--mark-reopened)]/30 bg-[var(--mark-reopened)]/10 text-[var(--mark-reopened)]";
  }
  return "border-[var(--border)] bg-[var(--surface)] text-[var(--muted)]";
}

function CiIcon({ state }: { state: TaskGitLinkView["ciState"] }) {
  if (state === "SUCCESS") {
    return (
      <CheckCircle2
        className="h-3.5 w-3.5 text-[var(--mark-resolved)]"
        aria-hidden="true"
      />
    );
  }
  if (state === "FAILURE") {
    return (
      <XCircle
        className="h-3.5 w-3.5 text-[var(--mark-reopened)]"
        aria-hidden="true"
      />
    );
  }
  if (state === "PENDING") {
    return (
      <Clock
        className="h-3.5 w-3.5 text-[var(--mark-sent)]"
        aria-hidden="true"
      />
    );
  }
  return null;
}

export function TaskGitPanel({
  taskId,
  taskCode,
  taskTitle,
  backlogCode,
  backlogTitle,
  backlogKind,
  initialLinks,
  repositories,
  canManageGit,
  canSyncGit,
}: {
  taskId: string;
  taskCode: string;
  taskTitle: string;
  backlogCode: string;
  backlogTitle: string;
  backlogKind: "PBI" | "BUG";
  initialLinks: TaskGitLinkView[];
  repositories: ProjectRepositoryView[];
  canManageGit: boolean;
  canSyncGit: boolean;
}) {
  const t = useT();
  const router = useRouter();
  const defaultRepo =
    repositories.find((r) => r.isDefault) ?? repositories[0] ?? null;

  const [links, setLinks] = useState<TaskGitLinkView[]>(initialLinks);
  const [syncing, setSyncing] = useState(false);
  const [branchDialogOpen, setBranchDialogOpen] = useState(false);
  const [prDialogMode, setPrDialogMode] = useState<"create" | "link" | null>(
    null,
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Branch form
  const [selectedRepoId, setSelectedRepoId] = useState(defaultRepo?.id ?? "");
  const [baseBranch, setBaseBranch] = useState(
    defaultRepo?.defaultBranch ?? "main",
  );
  const [branchName, setBranchName] = useState(() =>
    defaultRepo
      ? buildBranchName(defaultRepo.branchTemplate, {
          code: taskCode,
          title: backlogTitle || taskTitle,
          backlogKind,
        })
      : "",
  );

  // PR form
  const [headBranch, setHeadBranch] = useState(
    initialLinks[0]?.branchName ?? "",
  );
  const [prTitle, setPrTitle] = useState(
    `[${taskCode}] ${backlogTitle || taskTitle}`,
  );
  const [prBody, setPrBody] = useState(
    `Relay Task: \`${taskCode}\`\nBacklog Item: \`${backlogCode}\` — ${backlogTitle}`,
  );
  const [prDraft, setPrDraft] = useState(false);
  const [prUrl, setPrUrl] = useState("");

  function onRepoChange(repoId: string) {
    setSelectedRepoId(repoId);
    const repo = repositories.find((r) => r.id === repoId);
    if (repo) {
      setBaseBranch(repo.defaultBranch);
      setBranchName(
        buildBranchName(repo.branchTemplate, {
          code: taskCode,
          title: backlogTitle || taskTitle,
          backlogKind,
        }),
      );
    }
  }

  async function onCopyCheckout(link: TaskGitLinkView) {
    const cmd = `git fetch origin && git checkout ${link.branchName}`;
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedId(link.id);
      toast.success(t("git.checkoutCopied"));
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      toast.error(cmd);
    }
  }

  async function onSync() {
    setSyncing(true);
    setError(null);
    const res = await fetch(`/api/tasks/${taskId}/git/sync`, {
      method: "POST",
    });
    const data = await res.json().catch(() => ({}));
    setSyncing(false);
    if (!res.ok) {
      setError(
        mapApiError(
          typeof data.error === "string"
            ? data.error
            : "Failed to sync Git status",
          t,
        ),
      );
      return;
    }
    setLinks(data.links ?? []);
    toast.success(
      data.autoTransitionedTo
        ? t("git.autoMovedToast", {
            status: taskStatusLabel(data.autoTransitionedTo, t),
          })
        : t("git.synced"),
    );
    router.refresh();
  }

  async function onCreateBranch(e: FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    const res = await fetch(`/api/tasks/${taskId}/git/branch`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        repositoryId: selectedRepoId,
        branchName: branchName.trim() || undefined,
        baseBranch: baseBranch.trim() || undefined,
      }),
    });
    const data = await res.json().catch(() => ({}));
    setPending(false);
    if (!res.ok) {
      setError(
        mapApiError(
          typeof data.error === "string"
            ? data.error
            : "Failed to create branch",
          t,
        ),
      );
      return;
    }
    setLinks((prev) => [
      data.link,
      ...prev.filter((l) => l.id !== data.link.id),
    ]);
    setHeadBranch(data.link.branchName);
    setBranchDialogOpen(false);
    toast.success(
      data.autoTransitionedTo
        ? t("git.autoMovedToast", {
            status: taskStatusLabel(data.autoTransitionedTo, t),
          })
        : t("git.branchCreated"),
    );
    router.refresh();
  }

  async function onSubmitPr(e: FormEvent) {
    e.preventDefault();
    if (!prDialogMode) return;
    setPending(true);
    setError(null);
    const body =
      prDialogMode === "create"
        ? {
            mode: "create",
            repositoryId: selectedRepoId,
            headBranch: headBranch.trim(),
            baseBranch: baseBranch.trim() || undefined,
            title: prTitle.trim() || undefined,
            body: prBody.trim() || undefined,
            draft: prDraft,
          }
        : {
            mode: "link",
            prUrl: prUrl.trim(),
          };

    const res = await fetch(`/api/tasks/${taskId}/git/pr`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    setPending(false);
    if (!res.ok) {
      setError(
        mapApiError(
          typeof data.error === "string"
            ? data.error
            : "Failed to submit pull request",
          t,
        ),
      );
      return;
    }
    setLinks((prev) => [
      data.link,
      ...prev.filter((l) => l.id !== data.link.id),
    ]);
    setPrUrl("");
    setPrDialogMode(null);
    toast.success(
      data.autoTransitionedTo
        ? t("git.autoMovedToast", {
            status: taskStatusLabel(data.autoTransitionedTo, t),
          })
        : prDialogMode === "create"
          ? t("git.prOpened")
          : t("git.prLinked"),
    );
    router.refresh();
  }

  async function onUnlink(linkId: string) {
    const res = await fetch(`/api/tasks/${taskId}/git/${linkId}`, {
      method: "DELETE",
    });
    if (!res.ok) return;
    setLinks((prev) => prev.filter((l) => l.id !== linkId));
    toast.success(t("git.linkRemoved"));
    router.refresh();
  }

  return (
    <section className="rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--panel)]">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border)] px-4 py-3">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--ink)]">
            <GitBranch
              className="h-4 w-4 text-[var(--primary)]"
              aria-hidden="true"
            />
            {t("git.taskSectionTitle")}
          </h2>
          <p className="mt-0.5 text-xs text-[var(--muted)]">
            {t("git.taskSectionHint")}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {canSyncGit && links.length > 0 ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={syncing}
              onClick={() => void onSync()}
            >
              <RefreshCw
                className={cn("h-3.5 w-3.5", syncing && "animate-spin")}
                aria-hidden="true"
              />
              {syncing ? t("git.syncing") : t("git.syncStatus")}
            </Button>
          ) : null}
          {canManageGit && repositories.length > 0 ? (
            <>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setError(null);
                  setBranchDialogOpen(true);
                }}
              >
                <GitBranch className="h-3.5 w-3.5" aria-hidden="true" />
                {t("git.createBranch")}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setError(null);
                  setPrDialogMode("create");
                }}
              >
                <GitPullRequest className="h-3.5 w-3.5" aria-hidden="true" />
                {t("git.openPr")}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  setError(null);
                  setPrDialogMode("link");
                }}
              >
                <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                {t("git.linkPr")}
              </Button>
            </>
          ) : null}
        </div>
      </div>

      <div className="px-4 py-3">
        {error ? (
          <p className="mb-2 text-xs text-[var(--danger)]" role="alert">
            {error}
          </p>
        ) : null}

        {repositories.length === 0 ? (
          <p className="text-xs text-[var(--muted)]">
            {t("git.noProjectReposHint")}
          </p>
        ) : links.length === 0 ? (
          <p className="text-xs text-[var(--muted)]">{t("git.taskEmpty")}</p>
        ) : (
          <ul className="divide-y divide-[var(--border)]">
            {links.map((link) => (
              <li
                key={link.id}
                className="flex flex-col gap-2 py-2.5 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[11px] text-[var(--muted)]">
                      {link.repository.name}
                    </span>
                    {link.branchUrl ? (
                      <a
                        href={link.branchUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="truncate font-mono text-xs font-medium text-[var(--ink)] underline-offset-2 hover:underline"
                      >
                        {link.branchName}
                      </a>
                    ) : (
                      <span className="truncate font-mono text-xs font-medium text-[var(--ink)]">
                        {link.branchName}
                      </span>
                    )}
                    {link.branchDeleted ? (
                      <span className="rounded-[var(--radius-chip)] bg-[var(--surface)] px-1.5 py-0.5 text-[10px] text-[var(--muted)]">
                        {t("git.branchDeleted")}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void onCopyCheckout(link)}
                        className="inline-flex items-center gap-1 rounded-[var(--radius-chip)] px-1.5 py-0.5 text-[10px] text-[var(--muted)] hover:bg-[var(--surface)] hover:text-[var(--ink)]"
                        title={t("git.copyCheckout")}
                      >
                        {copiedId === link.id ? (
                          <Check className="h-3 w-3" aria-hidden="true" />
                        ) : (
                          <Copy className="h-3 w-3" aria-hidden="true" />
                        )}
                      </button>
                    )}
                  </div>

                  {link.prNumber ? (
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <a
                        href={link.prUrl ?? undefined}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-medium text-[var(--primary)] hover:underline"
                      >
                        <GitPullRequest className="h-3.5 w-3.5" aria-hidden="true" />
                        #{link.prNumber}
                        {link.prTitle ? (
                          <span className="max-w-[260px] truncate text-[var(--ink)]">
                            {link.prTitle}
                          </span>
                        ) : null}
                      </a>
                      <span
                        className={cn(
                          "rounded-[var(--radius-chip)] border px-1.5 py-0.5 text-[11px] font-medium",
                          prPillClass(link.prState),
                        )}
                      >
                        {t(`git.prState_${link.prState}`)}
                      </span>
                      {link.reviewState !== "NONE" ? (
                        <span className="rounded-[var(--radius-chip)] border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-[11px] text-[var(--muted)]">
                          {t(`git.reviewState_${link.reviewState}`)}
                        </span>
                      ) : null}
                      {link.ciState !== "NONE" ? (
                        <span className="inline-flex items-center gap-1 text-[11px] text-[var(--muted)]">
                          <CiIcon state={link.ciState} />
                          {link.ciSummary || t(`git.ciState_${link.ciState}`)}
                        </span>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                {canManageGit ? (
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="h-7 w-7 shrink-0 text-[var(--muted)] hover:text-[var(--danger)]"
                    aria-label={t("git.unlink")}
                    onClick={() => void onUnlink(link.id)}
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Create Branch Dialog */}
      <Dialog open={branchDialogOpen} onOpenChange={setBranchDialogOpen}>
        <DialogContent>
          <div>
            <DialogTitle>{t("git.createBranch")}</DialogTitle>
            <DialogDescription>{taskCode}</DialogDescription>
          </div>
          <form onSubmit={onCreateBranch} className="mt-4 space-y-4">
            <div className="space-y-1.5">
              <Label>{t("git.repositoryLabel")}</Label>
              <Select value={selectedRepoId} onValueChange={onRepoChange}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {repositories.map((repo) => (
                    <SelectItem key={repo.id} value={repo.id}>
                      {repo.fullName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="git-base-branch">
                {t("git.baseBranchLabel")}
              </Label>
              <Input
                id="git-base-branch"
                value={baseBranch}
                onChange={(e) => setBaseBranch(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="git-branch-name">
                {t("git.branchNameLabel")}
              </Label>
              <Input
                id="git-branch-name"
                value={branchName}
                onChange={(e) => setBranchName(e.target.value)}
                className="font-mono text-xs"
                required
              />
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setBranchDialogOpen(false)}
              >
                {t("common.cancel")}
              </Button>
              <Button type="submit" disabled={pending}>
                {pending ? t("common.saving") : t("git.createBranch")}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Open / Link PR Dialog */}
      <Dialog
        open={prDialogMode !== null}
        onOpenChange={(open) => {
          if (!open) setPrDialogMode(null);
        }}
      >
        <DialogContent>
          <div>
            <DialogTitle>
              {prDialogMode === "create" ? t("git.openPr") : t("git.linkPr")}
            </DialogTitle>
            <DialogDescription>{taskCode}</DialogDescription>
          </div>
          <form onSubmit={onSubmitPr} className="mt-4 space-y-4">
            {prDialogMode === "create" ? (
              <>
                <div className="space-y-1.5">
                  <Label>{t("git.repositoryLabel")}</Label>
                  <Select value={selectedRepoId} onValueChange={onRepoChange}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {repositories.map((repo) => (
                        <SelectItem key={repo.id} value={repo.id}>
                          {repo.fullName}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="pr-head" required>
                      {t("git.headBranchLabel")}
                    </Label>
                    <Input
                      id="pr-head"
                      value={headBranch}
                      onChange={(e) => setHeadBranch(e.target.value)}
                      className="font-mono text-xs"
                      required
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="pr-base">{t("git.baseBranchLabel")}</Label>
                    <Input
                      id="pr-base"
                      value={baseBranch}
                      onChange={(e) => setBaseBranch(e.target.value)}
                      className="font-mono text-xs"
                      required
                    />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="pr-title">{t("git.prTitleLabel")}</Label>
                  <Input
                    id="pr-title"
                    value={prTitle}
                    onChange={(e) => setPrTitle(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="pr-body">{t("git.prBodyLabel")}</Label>
                  <Textarea
                    id="pr-body"
                    rows={4}
                    value={prBody}
                    onChange={(e) => setPrBody(e.target.value)}
                  />
                </div>
                <label className="flex items-center justify-between gap-2 text-sm">
                  <span>{t("git.prDraftLabel")}</span>
                  <Switch checked={prDraft} onCheckedChange={setPrDraft} />
                </label>
              </>
            ) : (
              <div className="space-y-1.5">
                <Label htmlFor="pr-url" required>
                  {t("git.prUrlLabel")}
                </Label>
                <Input
                  id="pr-url"
                  type="url"
                  value={prUrl}
                  onChange={(e) => setPrUrl(e.target.value)}
                  placeholder="https://github.com/org/repo/pull/42"
                  required
                />
              </div>
            )}
            <div className="flex items-center justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setPrDialogMode(null)}
              >
                {t("common.cancel")}
              </Button>
              <Button type="submit" disabled={pending}>
                {pending
                  ? t("common.saving")
                  : prDialogMode === "create"
                    ? t("git.openPr")
                    : t("git.linkPr")}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}
