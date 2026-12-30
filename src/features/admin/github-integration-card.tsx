"use client";

import { FormEvent, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, GitBranch, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/i18n/locale-provider";
import { mapApiError } from "@/i18n/labels";
import type { GitHubConnectionSummary } from "@/lib/services/github";

export function GitHubIntegrationCard({
  initialConnection,
}: {
  initialConnection: GitHubConnectionSummary | null;
}) {
  const t = useT();
  const router = useRouter();
  const [connection, setConnection] =
    useState<GitHubConnectionSummary | null>(initialConnection);
  const [authMode, setAuthMode] = useState<"GITHUB_APP" | "PAT">(
    initialConnection?.authMode ?? "GITHUB_APP",
  );
  const [name, setName] = useState(initialConnection?.name ?? "GitHub");
  const [appId, setAppId] = useState(initialConnection?.appId ?? "");
  const [installationId, setInstallationId] = useState(
    initialConnection?.installationId ?? "",
  );
  const [appSlug, setAppSlug] = useState(initialConnection?.appSlug ?? "");
  const [privateKey, setPrivateKey] = useState("");
  const [webhookSecret, setWebhookSecret] = useState("");
  const [accessToken, setAccessToken] = useState("");
  const origin = useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => "",
  );
  const webhookUrl = origin
    ? `${origin}/api/webhooks/github`
    : "/api/webhooks/github";
  const [copiedWebhook, setCopiedWebhook] = useState(false);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onCopyWebhook() {
    try {
      await navigator.clipboard.writeText(webhookUrl);
      setCopiedWebhook(true);
      toast.success(t("git.webhookCopied"));
      setTimeout(() => setCopiedWebhook(false), 1800);
    } catch {
      toast.error(webhookUrl);
    }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const res = await fetch("/api/admin/integrations/github", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: name.trim() || "GitHub",
        authMode,
        ...(authMode === "GITHUB_APP"
          ? {
              appId: appId.trim() || null,
              installationId: installationId.trim() || null,
              appSlug: appSlug.trim() || null,
              privateKey: privateKey.trim() || null,
            }
          : {
              accessToken: accessToken.trim() || null,
            }),
        webhookSecret: webhookSecret.trim() || null,
        enabled: true,
      }),
    });
    const data = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) {
      setError(
        mapApiError(
          typeof data.error === "string"
            ? data.error
            : "Failed to save GitHub connection",
          t,
        ),
      );
      return;
    }
    setConnection(data.connection);
    setPrivateKey("");
    setWebhookSecret("");
    setAccessToken("");
    toast.success(t("git.connectionSaved"));
    router.refresh();
  }

  async function onDisconnect() {
    if (!connection) return;
    setRemoving(true);
    setError(null);
    const res = await fetch(`/api/admin/integrations/github/${connection.id}`, {
      method: "DELETE",
    });
    setRemoving(false);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(
        mapApiError(
          typeof data.error === "string"
            ? data.error
            : "Failed to remove GitHub connection",
          t,
        ),
      );
      return;
    }
    setConnection(null);
    toast.success(t("git.connectionRemoved"));
    router.refresh();
  }

  return (
    <section className="rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--panel)]">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border)] px-4 py-4 sm:px-5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <GitBranch
              className="h-4 w-4 text-[var(--primary)]"
              aria-hidden="true"
            />
            <h2 className="text-sm font-semibold text-[var(--ink)]">
              {t("git.adminTitle")}
            </h2>
            {connection ? (
              <Badge>
                {t("git.connectedAs", {
                  account: connection.accountLogin || connection.name,
                })}
              </Badge>
            ) : null}
          </div>
          <p className="mt-1 text-sm text-[var(--muted)]">
            {t("git.adminDescription")}
          </p>
        </div>
        {connection ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={removing || saving}
            onClick={() => void onDisconnect()}
            className="text-[var(--danger)] hover:text-[var(--danger)]"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            {t("git.removeConnection")}
          </Button>
        ) : null}
      </div>

      <form onSubmit={onSubmit} className="space-y-4 px-4 py-4 sm:px-5">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant={authMode === "GITHUB_APP" ? "default" : "outline"}
            onClick={() => setAuthMode("GITHUB_APP")}
          >
            {t("git.authModeApp")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant={authMode === "PAT" ? "default" : "outline"}
            onClick={() => setAuthMode("PAT")}
          >
            {t("git.authModePat")}
          </Button>
        </div>

        <div className="rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-xs text-[var(--muted)]">
          <p>{t("git.appSetupHint")}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className="font-medium text-[var(--ink)]">
              {t("git.webhookUrlLabel")}:
            </span>
            <code className="rounded-[var(--radius-chip)] border border-[var(--border)] bg-[var(--panel)] px-2 py-0.5 font-mono text-[11px] text-[var(--ink)]">
              {webhookUrl}
            </code>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-6 px-2 text-xs"
              onClick={() => void onCopyWebhook()}
            >
              {copiedWebhook ? (
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {t("git.copyWebhookUrl")}
            </Button>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="gh-name">{t("git.connectionName")}</Label>
            <Input
              id="gh-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="GitHub"
            />
          </div>
          {authMode === "GITHUB_APP" ? (
            <div className="space-y-1.5">
              <Label htmlFor="gh-app-slug">{t("git.appSlugLabel")}</Label>
              <Input
                id="gh-app-slug"
                value={appSlug}
                onChange={(e) => setAppSlug(e.target.value)}
                placeholder="relay-pms"
              />
            </div>
          ) : null}
        </div>

        {authMode === "GITHUB_APP" ? (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="gh-app-id" required>
                  {t("git.appIdLabel")}
                </Label>
                <Input
                  id="gh-app-id"
                  value={appId}
                  onChange={(e) => setAppId(e.target.value)}
                  placeholder="123456"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="gh-install-id" required>
                  {t("git.installationIdLabel")}
                </Label>
                <Input
                  id="gh-install-id"
                  value={installationId}
                  onChange={(e) => setInstallationId(e.target.value)}
                  placeholder="78901234"
                  required
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label
                htmlFor="gh-private-key"
                required={!connection?.hasPrivateKey}
              >
                {t("git.privateKeyLabel")}
              </Label>
              <Textarea
                id="gh-private-key"
                rows={4}
                value={privateKey}
                onChange={(e) => setPrivateKey(e.target.value)}
                placeholder="-----BEGIN RSA PRIVATE KEY-----"
                className="font-mono text-xs"
              />
              {connection?.hasPrivateKey ? (
                <p className="text-xs text-[var(--muted)]">
                  {t("git.privateKeySavedHint")}
                </p>
              ) : null}
            </div>
          </>
        ) : (
          <div className="space-y-1.5">
            <Label htmlFor="gh-pat" required={!connection?.hasAccessToken}>
              {t("git.patLabel")}
            </Label>
            <PasswordInput
              id="gh-pat"
              value={accessToken}
              onChange={(e) => setAccessToken(e.target.value)}
              placeholder="github_pat_..."
              showLabel={t("common.showPassword")}
              hideLabel={t("common.hidePassword")}
            />
            {connection?.hasAccessToken ? (
              <p className="text-xs text-[var(--muted)]">
                {t("git.patSavedHint")}
              </p>
            ) : null}
          </div>
        )}

        <div className="space-y-1.5 sm:max-w-md">
          <Label htmlFor="gh-webhook-secret">
            {t("git.webhookSecretLabel")}
          </Label>
          <PasswordInput
            id="gh-webhook-secret"
            value={webhookSecret}
            onChange={(e) => setWebhookSecret(e.target.value)}
            placeholder="whsec_..."
            showLabel={t("common.showPassword")}
            hideLabel={t("common.hidePassword")}
          />
          {connection?.hasWebhookSecret ? (
            <p className="text-xs text-[var(--muted)]">
              {t("git.webhookSecretSavedHint")}
            </p>
          ) : null}
        </div>

        {error ? (
          <p className="text-sm text-[var(--danger)]" role="alert">
            {error}
          </p>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="text-xs text-[var(--muted)]">
            {connection
              ? t("git.reposLinkedCount", { count: connection.repositoryCount })
              : null}
          </div>
          <Button type="submit" disabled={saving || removing}>
            {saving ? t("common.saving") : t("git.saveAndVerify")}
          </Button>
        </div>
      </form>
    </section>
  );
}
