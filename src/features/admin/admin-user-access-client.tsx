"use client";

import { useMemo, useState } from "react";
import { RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { IamPermissionMatrix } from "@/components/admin/iam-permission-matrix";
import { Badge } from "@/components/ui/badge";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/ui/page-header";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useT } from "@/i18n/locale-provider";
import { mapApiError } from "@/i18n/labels";
import {
  IAM_PERMISSIONS,
  permissionsEqual,
  type IamPermission,
} from "@/lib/iam";
import type { IamRoleView } from "@/lib/services/iam-roles";
import type { UserProjectAccessEntry } from "@/lib/services/projects";
import { cn } from "@/lib/utils";

type ProjectDraft = {
  isMember: boolean;
  iamRoleId: string;
  customRoleName: string;
  useCustomPermissions: boolean;
  permissions: IamPermission[];
};

function buildDraftMap(
  projects: UserProjectAccessEntry[],
  iamRoles: IamRoleView[],
): Record<string, ProjectDraft> {
  const fallbackRoleId =
    iamRoles.find((r) => r.builtInKey === "DEVELOPER")?.id ??
    iamRoles[0]?.id ??
    "";
  const map: Record<string, ProjectDraft> = {};
  for (const p of projects) {
    const roleId = p.iamRoleId ?? fallbackRoleId;
    const role = iamRoles.find((r) => r.id === roleId);
    map[p.projectId] = {
      isMember: p.isMember,
      iamRoleId: roleId,
      customRoleName: p.customRoleName,
      useCustomPermissions: p.useCustomPermissions,
      permissions: p.useCustomPermissions
        ? [...p.permissions]
        : [...(role?.permissions ?? p.permissions)],
    };
  }
  return map;
}

export function AdminUserAccessClient({
  targetUser,
  iamRoles,
  initialProjects,
}: {
  targetUser: {
    id: string;
    name: string;
    username: string;
    role: string;
    active: boolean;
  };
  iamRoles: IamRoleView[];
  initialProjects: UserProjectAccessEntry[];
}) {
  const t = useT();
  const [projects, setProjects] = useState(initialProjects);
  const [drafts, setDrafts] = useState<Record<string, ProjectDraft>>(() =>
    buildDraftMap(initialProjects, iamRoles),
  );
  const [selectedProjectId, setSelectedProjectId] = useState<string>(
    initialProjects.find((p) => p.isMember)?.projectId ??
      initialProjects[0]?.projectId ??
      "",
  );
  const [pending, setPending] = useState(false);

  const roleById = useMemo(
    () => new Map(iamRoles.map((r) => [r.id, r])),
    [iamRoles],
  );
  const baseline = useMemo(
    () => buildDraftMap(projects, iamRoles),
    [projects, iamRoles],
  );

  const isDirty = useMemo(() => {
    for (const project of projects) {
      const a = baseline[project.projectId];
      const b = drafts[project.projectId];
      if (!a || !b) continue;
      if (a.isMember !== b.isMember) return true;
      if (!b.isMember) continue;
      if (a.iamRoleId !== b.iamRoleId) return true;
      if (a.customRoleName.trim() !== b.customRoleName.trim()) return true;
      if (a.useCustomPermissions !== b.useCustomPermissions) return true;
      if (
        b.useCustomPermissions &&
        !permissionsEqual(a.permissions, b.permissions)
      ) {
        return true;
      }
    }
    return false;
  }, [projects, baseline, drafts]);

  const selectedProject =
    projects.find((p) => p.projectId === selectedProjectId) ?? null;
  const activeDraft = selectedProject ? drafts[selectedProject.projectId] : null;
  const activeRole = activeDraft ? roleById.get(activeDraft.iamRoleId) : null;

  function patchDraft(projectId: string, patch: Partial<ProjectDraft>) {
    setDrafts((prev) => {
      const current = prev[projectId];
      if (!current) return prev;
      return { ...prev, [projectId]: { ...current, ...patch } };
    });
  }

  function handleSelectRole(projectId: string, roleId: string) {
    const role = roleById.get(roleId);
    if (!role) return;
    patchDraft(projectId, {
      iamRoleId: role.id,
      useCustomPermissions: false,
      permissions: [...role.permissions],
    });
  }

  function handleResetToRole(projectId: string) {
    const draft = drafts[projectId];
    if (!draft) return;
    const role = roleById.get(draft.iamRoleId);
    patchDraft(projectId, {
      useCustomPermissions: false,
      permissions: [...(role?.permissions ?? [])],
    });
  }

  function handlePermissionsChange(
    projectId: string,
    permissions: IamPermission[],
  ) {
    const draft = drafts[projectId];
    if (!draft) return;
    const role = roleById.get(draft.iamRoleId);
    const matchesRole = role
      ? permissionsEqual(permissions, role.permissions)
      : false;
    patchDraft(projectId, {
      useCustomPermissions: !matchesRole,
      permissions,
    });
  }

  async function handleSave() {
    setPending(true);
    try {
      const memberships = Object.entries(drafts)
        .filter(([, draft]) => draft.isMember)
        .map(([projectId, draft]) => ({
          projectId,
          iamRoleId: draft.iamRoleId,
          customRoleName: draft.customRoleName.trim(),
          useCustomPermissions: draft.useCustomPermissions,
          permissions: draft.useCustomPermissions ? draft.permissions : [],
        }));
      const res = await fetch(`/api/admin/users/${targetUser.id}/access`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ memberships }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(
          mapApiError(
            typeof data.error === "string"
              ? data.error
              : t("errors.updateFailed"),
            t,
          ),
        );
        return;
      }
      const nextProjects = data.projects as UserProjectAccessEntry[];
      setProjects(nextProjects);
      setDrafts(buildDraftMap(nextProjects, iamRoles));
      toast.success(t("iam.userAccessSaved", { name: targetUser.name }));
    } catch {
      toast.error(t("errors.updateFailed"));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="w-full space-y-5">
      <Breadcrumbs
        items={[
          { href: "/admin", label: t("nav.people") },
          { label: `${targetUser.name} · ${t("iam.permissionsTitle")}` },
        ]}
      />
      <PageHeader
        eyebrow={`@${targetUser.username}`}
        title={t("iam.userAccessTitle", { name: targetUser.name })}
        description={t("iam.userAccessSubtitle")}
      />

      {targetUser.role === "ADMIN" ? (
        <div className="rounded-[var(--radius-panel)] border border-[var(--primary)] bg-[var(--primary-soft)] px-4 py-3 text-[13px] text-[var(--primary)]">
          {t("iam.adminBypassNotice")}
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[17rem_minmax(0,1fr)]">
          <aside className="space-y-1">
            <p className="px-2 pb-1 text-[11px] font-semibold text-[var(--muted)]">
              {t("nav.projects")}
            </p>
            {projects.length === 0 ? (
              <p className="px-2 py-2 text-[12px] text-[var(--muted)]">
                {t("iam.noProjects")}
              </p>
            ) : (
              projects.map((project) => {
                const draft = drafts[project.projectId]!;
                const role = roleById.get(draft.iamRoleId);
                const selected = project.projectId === selectedProjectId;
                const enabledCount = draft.isMember
                  ? draft.useCustomPermissions
                    ? draft.permissions.length
                    : (role?.permissions.length ?? 0)
                  : 0;
                return (
                  <div
                    key={project.projectId}
                    className={cn(
                      "flex items-center gap-2 rounded-[var(--radius-control)] px-2.5 py-2 transition-colors",
                      selected
                        ? "bg-[var(--primary-soft)]"
                        : "hover:bg-[var(--hover)]",
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedProjectId(project.projectId)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="inline-flex shrink-0 rounded-[var(--radius-chip)] bg-[var(--surface)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--muted)]">
                          {project.key}
                        </span>
                        <span
                          className={cn(
                            "truncate text-[13px] font-medium",
                            selected
                              ? "text-[var(--primary)]"
                              : "text-[var(--ink)]",
                          )}
                        >
                          {project.name}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-[11px] tabular-nums text-[var(--muted)]">
                        {draft.isMember
                          ? `${draft.customRoleName.trim() || role?.name || "—"} · ${enabledCount}/${IAM_PERMISSIONS.length}`
                          : t("iam.notAMember")}
                      </p>
                    </button>
                    <Switch
                      checked={draft.isMember}
                      disabled={pending}
                      aria-label={t("iam.toggleProjectMembership", {
                        project: project.name,
                      })}
                      onCheckedChange={(checked) => {
                        patchDraft(project.projectId, { isMember: checked });
                        setSelectedProjectId(project.projectId);
                      }}
                    />
                  </div>
                );
              })
            )}
          </aside>

          <div className="min-w-0 space-y-4">
            {!selectedProject || !activeDraft ? (
              <div className="rounded-[var(--radius-panel)] border border-dashed border-[var(--border)] bg-[var(--surface)] px-4 py-10 text-center text-[13px] text-[var(--muted)]">
                {t("iam.selectProjectPrompt")}
              </div>
            ) : !activeDraft.isMember ? (
              <div className="space-y-3 rounded-[var(--radius-panel)] border border-dashed border-[var(--border)] bg-[var(--surface)] px-6 py-12 text-center">
                <p className="text-[14px] font-semibold text-[var(--ink)]">
                  {t("iam.notMemberTitle", { project: selectedProject.name })}
                </p>
                <p className="text-[13px] text-[var(--muted)]">
                  {t("iam.notMemberHint")}
                </p>
                <Button
                  type="button"
                  disabled={pending}
                  onClick={() =>
                    patchDraft(selectedProject.projectId, { isMember: true })
                  }
                >
                  {t("iam.addToProject", { project: selectedProject.name })}
                </Button>
              </div>
            ) : (
              <>
                <div className="space-y-4 rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--panel)] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex rounded-[var(--radius-chip)] bg-[var(--surface)] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--muted)]">
                        {selectedProject.key}
                      </span>
                      <h2 className="text-[15px] font-semibold text-[var(--ink)]">
                        {selectedProject.name}
                      </h2>
                      <Badge
                        className={
                          activeDraft.useCustomPermissions
                            ? "border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary)]"
                            : undefined
                        }
                      >
                        {activeDraft.useCustomPermissions
                          ? t("iam.customOverrideBadge")
                          : t("iam.inheritingBadge", {
                              role: activeRole?.name ?? "—",
                            })}
                      </Badge>
                    </div>
                    {activeDraft.useCustomPermissions ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        disabled={pending}
                        onClick={() =>
                          handleResetToRole(selectedProject.projectId)
                        }
                      >
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        {t("iam.resetToRole")}
                      </Button>
                    ) : null}
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="user-iam-role">{t("iam.roleLabel")}</Label>
                      <Select
                        value={activeDraft.iamRoleId}
                        disabled={pending}
                        onValueChange={(value) =>
                          handleSelectRole(selectedProject.projectId, value)
                        }
                      >
                        <SelectTrigger id="user-iam-role" className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {iamRoles.map((role) => (
                            <SelectItem key={role.id} value={role.id}>
                              {role.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="user-custom-role-label">
                        {t("projects.memberCustomRole")}
                      </Label>
                      <Input
                        id="user-custom-role-label"
                        value={activeDraft.customRoleName}
                        maxLength={40}
                        disabled={pending}
                        placeholder={t("projects.memberCustomRolePlaceholder")}
                        onChange={(e) =>
                          patchDraft(selectedProject.projectId, {
                            customRoleName: e.target.value,
                          })
                        }
                      />
                    </div>
                  </div>
                </div>

                <IamPermissionMatrix
                  value={
                    activeDraft.useCustomPermissions
                      ? activeDraft.permissions
                      : (activeRole?.permissions ?? activeDraft.permissions)
                  }
                  disabled={pending}
                  onChange={(next) =>
                    handlePermissionsChange(selectedProject.projectId, next)
                  }
                />
              </>
            )}

            {isDirty ? (
              <div className="sticky bottom-3 z-20 flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-panel)] border border-[var(--border-strong)] bg-[var(--panel)] px-4 py-3 shadow-[var(--shadow-overlay)]">
                <p className="text-[13px] font-medium text-[var(--ink)]">
                  {t("iam.unsavedChanges")}
                </p>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={pending}
                    onClick={() => setDrafts(buildDraftMap(projects, iamRoles))}
                  >
                    {t("common.discard")}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={pending}
                    onClick={handleSave}
                  >
                    {pending ? t("common.saving") : t("iam.savePermissions")}
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
