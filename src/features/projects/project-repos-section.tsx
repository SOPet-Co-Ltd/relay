"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { GitBranch, Plus, RefreshCw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useT } from "@/i18n/locale-provider";
import { mapApiError } from "@/i18n/labels";
import type {
  GitHubConnectionSummary,
  ProjectRepositoryView,
} from "@/lib/services/github";

type RemoteRepo = {
  owner: string;
  name: string;
  fullName: string;
  defaultBranch: string;
  private: boolean;
  url: string;
};

export function ProjectReposSection({
  projectId,
  initialRepos,
  connection,
  canManage,
}: {
  projectId: string;
  initialRepos: ProjectRepositoryView[];
  connection: GitHubConnectionSummary | null;
  canManage: boolean;
}) {
  const t = useT();
  const router = useRouter();
  const [repos, setRepos] = useState<ProjectRepositoryView[]>(initialRepos);
  const [adding, setAdding] = useState(false);
  const [loadingRemote, setLoadingRemote] = useState(false);
  const [remoteRepos, setRemoteRepos] = useState<RemoteRepo[]>([]);
  const [owner, setOwner] = useState("");
  const [name, setName] = useState("");
  const [defaultBranch, setDefaultBranch] = useState("main");
  const [branchTemplate, setBranchTemplate] = useState("{type}/{code}-{slug}");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onLoadRemoteRepos() {
    if (!connection) return;
    setLoadingRemote(true);
    setError(null);
    const res = await fetch(
      `/api/admin/integrations/github/${connection.id}/repos`,
    );
    const data = await res.json().catch(() => ({}));
    setLoadingRemote(false);
    if (!res.ok) {
      setError(
        mapApiError(
          typeof data.error === "string"
            ? data.error
            : "Failed to load repositories",
          t,
        ),
      );
      return;
    }
    setRemoteRepos(data.repositories ?? []);
  }

  function onSelectRemoteRepo(fullName: string) {
    const picked = remoteRepos.find((r) => r.fullName === fullName);
    if (!picked) return;
    setOwner(picked.owner);
    setName(picked.name);
    setDefaultBranch(picked.defaultBranch || "main");
  }

  async function onAttach(e: FormEvent) {
    e.preventDefault();
    if (!connection || !owner.trim() || !name.trim()) return;
    setPending(true);
    setError(null);
    const res = await fetch(`/api/projects/${projectId}/repositories`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        connectionId: connection.id,
        owner: owner.trim(),
        name: name.trim(),
        defaultBranch: defaultBranch.trim() || "main",
        branchTemplate: branchTemplate.trim() || "{type}/{code}-{slug}",
      }),
    });
    const data = await res.json().catch(() => ({}));
    setPending(false);
    if (!res.ok) {
      setError(
        mapApiError(
          typeof data.error === "string"
            ? data.error
            : "Failed to link repository",
          t,
        ),
      );
      return;
    }
    setRepos((prev) => {
      const filtered = prev.filter((r) => r.id !== data.repository.id);
      return [...filtered, data.repository].sort((a, b) =>
        a.fullName.localeCompare(b.fullName),
      );
    });
    setOwner("");
    setName("");
    setAdding(false);
    toast.success(t("git.repoAttached"));
    router.refresh();
  }

  async function onToggleRule(
    repo: ProjectRepositoryView,
    field:
      | "autoMoveOnBranch"
      | "autoMoveOnPrOpen"
      | "autoMoveOnPrMerge"
      | "autoLinkPrs"
      | "isDefault",
    value: boolean,
  ) {
    const res = await fetch(
      `/api/projects/${projectId}/repositories/${repo.id}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [field]: value }),
      },
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(
        mapApiError(
          typeof data.error === "string"
            ? data.error
            : "Failed to update repository",
          t,
        ),
      );
      return;
    }
    setRepos((prev) =>
      prev.map((row) => {
        if (row.id === repo.id) return data.repository;
        if (field === "isDefault" && value) return { ...row, isDefault: false };
        return row;
      }),
    );
    toast.success(t("git.repoUpdated"));
    router.refresh();
  }

  async function onDetach(repoId: string) {
    const res = await fetch(
      `/api/projects/${projectId}/repositories/${repoId}`,
      { method: "DELETE" },
    );
    if (!res.ok) {
      toast.error("Failed to detach repository");
      return;
    }
    setRepos((prev) => prev.filter((r) => r.id !== repoId));
    toast.success(t("git.repoDetached"));
    router.refresh();
  }

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--ink)]">
            <GitBranch
              className="h-4 w-4 text-[var(--primary)]"
              aria-hidden="true"
            />
            {t("git.projectReposTitle")}
          </h2>
          <p className="mt-0.5 text-xs text-[var(--muted)]">
            {t("git.projectReposHint")}
          </p>
        </div>
        {canManage && connection ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              const next = !adding;
              setAdding(next);
              if (next && remoteRepos.length === 0) {
                void onLoadRemoteRepos();
              }
            }}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            {t("git.attachRepo")}
          </Button>
        ) : null}
      </div>

      {!connection ? (
        <p className="rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--panel)] px-4 py-3 text-[13px] text-[var(--muted)]">
          {t("git.projectNoConnection")}
        </p>
      ) : null}

      {adding && connection ? (
        <form
          onSubmit={onAttach}
          className="space-y-4 rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--panel)] p-4"
        >
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-[220px] flex-1 space-y-1.5">
              <Label>{t("git.pickFromGitHub")}</Label>
              <Select onValueChange={onSelectRemoteRepo}>
                <SelectTrigger>
                  <SelectValue placeholder={t("git.pickFromGitHub")} />
                </SelectTrigger>
                <SelectContent>
                  {remoteRepos.map((r) => (
                    <SelectItem key={r.fullName} value={r.fullName}>
                      {r.fullName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={loadingRemote}
              onClick={() => void onLoadRemoteRepos()}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loadingRemote ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              {t("git.loadRepos")}
            </Button>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1.5">
              <Label htmlFor="repo-owner" required>
                {t("git.repoOwnerLabel")}
              </Label>
              <Input
                id="repo-owner"
                value={owner}
                onChange={(e) => setOwner(e.target.value)}
                placeholder="org-name"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="repo-name" required>
                {t("git.repoNameLabel")}
              </Label>
              <Input
                id="repo-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="repo-name"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="repo-branch">{t("git.defaultBranchLabel")}</Label>
              <Input
                id="repo-branch"
                value={defaultBranch}
                onChange={(e) => setDefaultBranch(e.target.value)}
                placeholder="main"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="repo-template">
                {t("git.branchTemplateLabel")}
              </Label>
              <Input
                id="repo-template"
                value={branchTemplate}
                onChange={(e) => setBranchTemplate(e.target.value)}
                placeholder="{type}/{code}-{slug}"
              />
            </div>
          </div>

          {error ? (
            <p className="text-sm text-[var(--danger)]" role="alert">
              {error}
            </p>
          ) : null}

          <div className="flex items-center gap-2">
            <Button type="submit" size="sm" disabled={pending}>
              {pending ? t("common.saving") : t("git.attachRepo")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setAdding(false)}
            >
              {t("common.cancel")}
            </Button>
          </div>
        </form>
      ) : null}

      {repos.length === 0 ? (
        connection ? (
          <p className="rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--panel)] px-4 py-3 text-[13px] text-[var(--muted)]">
            {t("git.projectReposEmpty")}
          </p>
        ) : null
      ) : (
        <ul className="divide-y divide-[var(--border)] rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--panel)]">
          {repos.map((repo) => (
            <li key={repo.id} className="space-y-3 px-4 py-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-sm font-medium text-[var(--ink)]">
                    {repo.fullName}
                  </span>
                  <span className="rounded-[var(--radius-chip)] bg-[var(--surface)] px-2 py-0.5 font-mono text-[11px] text-[var(--muted)]">
                    {repo.defaultBranch}
                  </span>
                  {repo.isDefault ? (
                    <Badge>{t("git.defaultBadge")}</Badge>
                  ) : null}
                </div>
                {canManage ? (
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="h-7 w-7 text-[var(--muted)] hover:text-[var(--danger)]"
                    aria-label={t("git.unlink")}
                    onClick={() => void onDetach(repo.id)}
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                ) : null}
              </div>

              {canManage ? (
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                  <label className="flex items-center justify-between gap-2 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs">
                    <span className="text-[var(--ink)]">
                      {t("git.autoLinkPrs")}
                    </span>
                    <Switch
                      checked={repo.autoLinkPrs}
                      onCheckedChange={(v) =>
                        void onToggleRule(repo, "autoLinkPrs", v)
                      }
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs">
                    <span className="text-[var(--ink)]">
                      {t("git.autoMoveOnBranch")}
                    </span>
                    <Switch
                      checked={repo.autoMoveOnBranch}
                      onCheckedChange={(v) =>
                        void onToggleRule(repo, "autoMoveOnBranch", v)
                      }
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs">
                    <span className="text-[var(--ink)]">
                      {t("git.autoMoveOnPrOpen")}
                    </span>
                    <Switch
                      checked={repo.autoMoveOnPrOpen}
                      onCheckedChange={(v) =>
                        void onToggleRule(repo, "autoMoveOnPrOpen", v)
                      }
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs">
                    <span className="text-[var(--ink)]">
                      {t("git.autoMoveOnPrMerge")}
                    </span>
                    <Switch
                      checked={repo.autoMoveOnPrMerge}
                      onCheckedChange={(v) =>
                        void onToggleRule(repo, "autoMoveOnPrMerge", v)
                      }
                    />
                  </label>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
