"use client";

import { useMemo, useState } from "react";
import { Copy, Plus, RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { IamPermissionMatrix } from "@/components/admin/iam-permission-matrix";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/i18n/locale-provider";
import { mapApiError, roleLabel } from "@/i18n/labels";
import {
  IAM_PERMISSIONS,
  permissionsEqual,
  type IamPermission,
} from "@/lib/iam";
import { PROJECT_ROLE_VALUES, type ProjectRole } from "@/lib/project-access";
import type { IamRoleView } from "@/lib/services/iam-roles";
import { cn } from "@/lib/utils";

type RoleDraft = {
  name: string;
  description: string;
  baseRole: ProjectRole;
  permissions: IamPermission[];
};

function draftFromRole(role: IamRoleView): RoleDraft {
  return {
    name: role.name,
    description: role.description,
    baseRole: role.baseRole,
    permissions: [...role.permissions],
  };
}

export function AdminRolesClient({
  initialRoles,
}: {
  initialRoles: IamRoleView[];
}) {
  const t = useT();
  const [roles, setRoles] = useState<IamRoleView[]>(initialRoles);
  const [selectedId, setSelectedId] = useState<string>(
    initialRoles[0]?.id ?? "",
  );
  const selectedRole = useMemo(
    () => roles.find((r) => r.id === selectedId) ?? roles[0] ?? null,
    [roles, selectedId],
  );
  const [draft, setDraft] = useState<RoleDraft>(() =>
    selectedRole
      ? draftFromRole(selectedRole)
      : {
          name: "",
          description: "",
          baseRole: "DEVELOPER",
          permissions: [],
        },
  );
  const [pending, setPending] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [newBaseRole, setNewBaseRole] = useState<ProjectRole>("DEVELOPER");
  const [newPermissions, setNewPermissions] = useState<IamPermission[]>([]);
  const [resetOpen, setResetOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  const builtInRoles = useMemo(
    () => roles.filter((r) => r.builtInKey != null),
    [roles],
  );
  const customRoles = useMemo(
    () => roles.filter((r) => r.builtInKey == null),
    [roles],
  );

  const isDirty = selectedRole
    ? draft.name.trim() !== selectedRole.name ||
      draft.description.trim() !== selectedRole.description ||
      draft.baseRole !== selectedRole.baseRole ||
      !permissionsEqual(draft.permissions, selectedRole.permissions)
    : false;

  function selectRole(role: IamRoleView) {
    setSelectedId(role.id);
    setDraft(draftFromRole(role));
  }

  function openCreateDialog(seed?: IamRoleView) {
    setNewName(seed ? `${seed.name} Copy` : "");
    setNewDescription(seed ? seed.description : "");
    setNewBaseRole(seed ? seed.baseRole : "DEVELOPER");
    setNewPermissions(seed ? [...seed.permissions] : []);
    setCreateOpen(true);
  }

  async function handleCreate() {
    setPending(true);
    try {
      const res = await fetch("/api/admin/roles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newName.trim(),
          description: newDescription.trim(),
          baseRole: newBaseRole,
          permissions: newPermissions,
        }),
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
      const created = data.role as IamRoleView;
      setRoles((prev) => [...prev, created]);
      selectRole(created);
      setCreateOpen(false);
      toast.success(t("iam.roleCreated", { name: created.name }));
    } catch {
      toast.error(t("errors.updateFailed"));
    } finally {
      setPending(false);
    }
  }

  async function handleSave() {
    if (!selectedRole) return;
    setPending(true);
    try {
      const res = await fetch(`/api/admin/roles/${selectedRole.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: draft.name.trim(),
          description: draft.description.trim(),
          ...(selectedRole.builtInKey ? {} : { baseRole: draft.baseRole }),
          permissions: draft.permissions,
        }),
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
      const updated = data.role as IamRoleView;
      setRoles((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      setDraft(draftFromRole(updated));
      toast.success(t("iam.roleSaved", { name: updated.name }));
    } catch {
      toast.error(t("errors.updateFailed"));
    } finally {
      setPending(false);
    }
  }

  async function handleReset() {
    if (!selectedRole || !selectedRole.builtInKey) return;
    setResetOpen(false);
    setPending(true);
    try {
      const res = await fetch(`/api/admin/roles/${selectedRole.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resetToDefault: true }),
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
      const updated = data.role as IamRoleView;
      setRoles((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      setDraft(draftFromRole(updated));
      toast.success(t("iam.roleResetDone", { name: updated.name }));
    } catch {
      toast.error(t("errors.updateFailed"));
    } finally {
      setPending(false);
    }
  }

  async function handleDelete() {
    if (!selectedRole || selectedRole.builtInKey) return;
    setDeleteOpen(false);
    setPending(true);
    try {
      const res = await fetch(`/api/admin/roles/${selectedRole.id}`, {
        method: "DELETE",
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
      const deletedName = selectedRole.name;
      const nextRoles = roles.filter((r) => r.id !== selectedRole.id);
      setRoles(nextRoles);
      if (nextRoles[0]) selectRole(nextRoles[0]);
      toast.success(t("iam.roleDeleted", { name: deletedName }));
    } catch {
      toast.error(t("errors.updateFailed"));
    } finally {
      setPending(false);
    }
  }

  function renderRoleItem(role: IamRoleView) {
    const active = selectedRole?.id === role.id;
    return (
      <button
        key={role.id}
        type="button"
        onClick={() => selectRole(role)}
        className={cn(
          "flex w-full items-center justify-between gap-2 rounded-[var(--radius-control)] px-3 py-2 text-left transition-colors",
          active
            ? "bg-[var(--primary-soft)] text-[var(--primary)]"
            : "text-[var(--ink)] hover:bg-[var(--hover)]",
        )}
      >
        <div className="min-w-0">
          <p className="truncate text-[13px] font-medium">{role.name}</p>
          <p className="text-[11px] tabular-nums text-[var(--muted)]">
            {t("iam.roleMeta", {
              perms: role.permissions.length,
              total: IAM_PERMISSIONS.length,
              members: role.memberCount,
            })}
          </p>
        </div>
        {role.builtInKey ? (
          <Badge className="shrink-0">{t("iam.presetBadge")}</Badge>
        ) : null}
      </button>
    );
  }

  return (
    <div className="w-full space-y-5">
      <PageHeader
        eyebrow={t("admin.eyebrow")}
        title={t("iam.rolesTitle")}
        description={t("iam.rolesSubtitle")}
        actions={
          <Button type="button" onClick={() => openCreateDialog()}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            {t("iam.newCustomRole")}
          </Button>
        }
      />

      <div className="grid gap-5 lg:grid-cols-[17rem_minmax(0,1fr)]">
        <aside className="space-y-4">
          <div className="space-y-1">
            <p className="px-2 text-[11px] font-semibold text-[var(--muted)]">
              {t("iam.presetRolesHeading")}
            </p>
            <div className="space-y-0.5">{builtInRoles.map(renderRoleItem)}</div>
          </div>
          <div className="space-y-1 border-t border-[var(--border)] pt-3">
            <p className="px-2 text-[11px] font-semibold text-[var(--muted)]">
              {t("iam.customRolesHeading")}
            </p>
            {customRoles.length === 0 ? (
              <p className="px-2 py-2 text-[12px] text-[var(--muted)]">
                {t("iam.noCustomRoles")}
              </p>
            ) : (
              <div className="space-y-0.5">
                {customRoles.map(renderRoleItem)}
              </div>
            )}
          </div>
        </aside>

        {selectedRole ? (
          <div className="min-w-0 space-y-4">
            <div className="space-y-4 rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--panel)] p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-[15px] font-semibold text-[var(--ink)]">
                      {selectedRole.name}
                    </h2>
                    <Badge
                      className={
                        selectedRole.builtInKey
                          ? "border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary)]"
                          : undefined
                      }
                    >
                      {selectedRole.builtInKey
                        ? t("iam.presetBadge")
                        : t("iam.customBadge")}
                    </Badge>
                  </div>
                  <p className="text-[12px] text-[var(--muted)]">
                    {t("iam.liveInheritanceHint", {
                      count: selectedRole.memberCount,
                    })}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={pending}
                    onClick={() => openCreateDialog(selectedRole)}
                  >
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    {t("iam.duplicateRole")}
                  </Button>
                  {selectedRole.builtInKey ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={pending}
                      onClick={() => setResetOpen(true)}
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      {t("iam.resetDefaults")}
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant="danger"
                      disabled={pending}
                      onClick={() => setDeleteOpen(true)}
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      {t("iam.deleteRole")}
                    </Button>
                  )}
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="iam-role-name">{t("iam.roleName")}</Label>
                  <Input
                    id="iam-role-name"
                    value={draft.name}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, name: e.target.value }))
                    }
                    maxLength={60}
                    disabled={pending}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="iam-role-base">
                    {t("iam.baseWorkflowRole")}
                  </Label>
                  <Select
                    value={draft.baseRole}
                    disabled={pending || Boolean(selectedRole.builtInKey)}
                    onValueChange={(value) =>
                      setDraft((prev) => ({
                        ...prev,
                        baseRole: value as ProjectRole,
                      }))
                    }
                  >
                    <SelectTrigger id="iam-role-base" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PROJECT_ROLE_VALUES.map((r) => (
                        <SelectItem key={r} value={r}>
                          {roleLabel(r, t)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="iam-role-desc">
                    {t("iam.roleDescription")}
                  </Label>
                  <Textarea
                    id="iam-role-desc"
                    rows={2}
                    maxLength={240}
                    value={draft.description}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        description: e.target.value,
                      }))
                    }
                    disabled={pending}
                  />
                </div>
              </div>
            </div>

            <IamPermissionMatrix
              value={draft.permissions}
              disabled={pending}
              onChange={(permissions) =>
                setDraft((prev) => ({ ...prev, permissions }))
              }
            />

            {isDirty ? (
              <div className="sticky bottom-3 z-20 flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-panel)] border border-[var(--border-strong)] bg-[var(--panel)] px-4 py-3 shadow-[var(--shadow-overlay)]">
                <p className="text-[13px] font-medium text-[var(--ink)]">
                  {t("iam.unsavedRoleChanges")}
                </p>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={pending}
                    onClick={() => setDraft(draftFromRole(selectedRole))}
                  >
                    {t("common.discard")}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={pending || draft.name.trim().length < 2}
                    onClick={handleSave}
                  >
                    {pending ? t("common.saving") : t("iam.saveRole")}
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-lg space-y-4">
          <div>
            <DialogTitle>{t("iam.newCustomRole")}</DialogTitle>
            <DialogDescription>{t("iam.newCustomRoleHint")}</DialogDescription>
          </div>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="new-role-name" required>
                {t("iam.roleName")}
              </Label>
              <Input
                id="new-role-name"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                maxLength={60}
                placeholder={t("iam.roleNamePlaceholder")}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-role-base">
                {t("iam.baseWorkflowRole")}
              </Label>
              <Select
                value={newBaseRole}
                onValueChange={(value) => setNewBaseRole(value as ProjectRole)}
              >
                <SelectTrigger id="new-role-base" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PROJECT_ROLE_VALUES.map((r) => (
                    <SelectItem key={r} value={r}>
                      {roleLabel(r, t)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-[11px] text-[var(--muted)]">
                {t("iam.baseWorkflowRoleHint")}
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-role-desc">
                {t("iam.roleDescription")}
              </Label>
              <Textarea
                id="new-role-desc"
                rows={2}
                maxLength={240}
                value={newDescription}
                onChange={(e) => setNewDescription(e.target.value)}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="ghost"
              disabled={pending}
              onClick={() => setCreateOpen(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              disabled={pending || newName.trim().length < 2}
              onClick={handleCreate}
            >
              {pending ? t("common.creating") : t("iam.createRole")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={resetOpen}
        title={t("iam.resetDefaults")}
        description={t("iam.resetDefaultsConfirm", {
          name: selectedRole?.name ?? "",
        })}
        confirmLabel={t("iam.resetDefaults")}
        cancelLabel={t("common.cancel")}
        pending={pending}
        onOpenChange={setResetOpen}
        onConfirm={handleReset}
      />

      <ConfirmDialog
        open={deleteOpen}
        title={t("iam.deleteRole")}
        description={t("iam.deleteRoleConfirm", {
          name: selectedRole?.name ?? "",
          count: selectedRole?.memberCount ?? 0,
        })}
        confirmLabel={t("iam.deleteRole")}
        cancelLabel={t("common.cancel")}
        danger
        pending={pending}
        onOpenChange={setDeleteOpen}
        onConfirm={handleDelete}
      />
    </div>
  );
}
