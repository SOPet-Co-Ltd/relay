"use client";

import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { SearchInput } from "@/components/ui/search-input";
import { useT } from "@/i18n/locale-provider";
import {
  applyModulePreset,
  IAM_MODULES,
  IAM_PERMISSIONS,
  normalizeIamPermissions,
  READ_ONLY_PERMISSIONS,
  togglePermissionWithDependencies,
  type IamModuleId,
  type IamPermission,
} from "@/lib/iam";
import { cn } from "@/lib/utils";

export function IamPermissionMatrix({
  value,
  onChange,
  disabled = false,
  className,
}: {
  value: readonly IamPermission[];
  onChange: (next: IamPermission[]) => void;
  disabled?: boolean;
  className?: string;
}) {
  const t = useT();
  const [query, setQuery] = useState("");
  const selectedSet = useMemo(() => new Set(value), [value]);

  const filteredModules = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return IAM_MODULES;
    return IAM_MODULES.map((mod) => {
      const modTitle = t(mod.labelKey).toLowerCase();
      const modMatches = modTitle.includes(q) || mod.id.includes(q);
      if (modMatches) return mod;
      const perms = mod.permissions.filter((p) => {
        const label = t(p.labelKey).toLowerCase();
        const desc = t(p.descriptionKey).toLowerCase();
        return (
          p.key.toLowerCase().includes(q) ||
          label.includes(q) ||
          desc.includes(q)
        );
      });
      return { ...mod, permissions: perms };
    }).filter((mod) => mod.permissions.length > 0);
  }, [query, t]);

  function handleToggle(permission: IamPermission, checked: boolean) {
    if (disabled) return;
    onChange(togglePermissionWithDependencies(value, permission, checked));
  }

  function handleModulePreset(
    moduleId: IamModuleId,
    mode: "all" | "view_only" | "none",
  ) {
    if (disabled) return;
    onChange(applyModulePreset(value, moduleId, mode));
  }

  const enabledCount = normalizeIamPermissions(value).length;

  return (
    <div className={cn("space-y-4", className)}>
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
        <SearchInput
          value={query}
          onValueChange={setQuery}
          placeholder={t("iam.searchPlaceholder")}
          aria-label={t("iam.searchPlaceholder")}
          clearLabel={t("issues.clearSearch")}
          wrapperClassName="flex-1"
        />
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[12px] font-medium tabular-nums text-[var(--muted)]">
            {t("iam.enabledCount", {
              count: enabledCount,
              total: IAM_PERMISSIONS.length,
            })}
          </span>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={disabled}
            onClick={() => onChange([...READ_ONLY_PERMISSIONS])}
          >
            {t("iam.readOnly")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={disabled}
            onClick={() => onChange([...IAM_PERMISSIONS])}
          >
            {t("iam.selectAll")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={disabled}
            onClick={() => onChange([])}
          >
            {t("iam.clearAll")}
          </Button>
        </div>
      </div>

      {filteredModules.length === 0 ? (
        <div className="rounded-[var(--radius-panel)] border border-dashed border-[var(--border)] bg-[var(--surface)] px-4 py-8 text-center">
          <p className="text-[13px] font-medium text-[var(--ink)]">
            {t("iam.noMatches")}
          </p>
          <p className="mt-1 text-[12px] text-[var(--muted)]">
            {t("iam.noMatchesHint")}
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--panel)]">
          {filteredModules.map((mod, modIndex) => {
            const fullMod = IAM_MODULES.find((m) => m.id === mod.id)!;
            const modEnabled = fullMod.permissions.filter((p) =>
              selectedSet.has(p.key),
            ).length;
            const hasView = fullMod.permissions.some((p) => p.kind === "view");
            return (
              <section
                key={mod.id}
                aria-label={t(mod.labelKey)}
                className={cn(
                  modIndex > 0 && "border-t border-[var(--border)]",
                )}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 bg-[var(--surface)] px-4 py-2.5">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="text-[13px] font-semibold text-[var(--ink)]">
                        {t(mod.labelKey)}
                      </h3>
                      <span className="text-[11px] font-medium tabular-nums text-[var(--muted)]">
                        {modEnabled} / {fullMod.permissions.length}
                      </span>
                    </div>
                    <p className="text-[12px] text-[var(--muted)]">
                      {t(mod.descriptionKey)}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2 text-[11px]"
                      disabled={disabled}
                      onClick={() => handleModulePreset(mod.id, "all")}
                    >
                      {t("iam.moduleAll")}
                    </Button>
                    {hasView ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-7 px-2 text-[11px]"
                        disabled={disabled}
                        onClick={() => handleModulePreset(mod.id, "view_only")}
                      >
                        {t("iam.moduleViewOnly")}
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2 text-[11px]"
                      disabled={disabled}
                      onClick={() => handleModulePreset(mod.id, "none")}
                    >
                      {t("iam.moduleNone")}
                    </Button>
                  </div>
                </div>

                <div className="divide-y divide-[var(--border)]">
                  {mod.permissions.map((perm) => {
                    const checked = selectedSet.has(perm.key);
                    const inputId = `iam-perm-${perm.key.replace(/[^a-z0-9]/gi, "-")}`;
                    return (
                      <label
                        key={perm.key}
                        htmlFor={inputId}
                        className={cn(
                          "flex min-h-11 cursor-pointer items-start gap-3 px-4 py-2.5 transition-colors hover:bg-[var(--hover)] sm:items-center",
                          disabled && "cursor-not-allowed opacity-70",
                        )}
                      >
                        <Checkbox
                          id={inputId}
                          checked={checked}
                          disabled={disabled}
                          onCheckedChange={(state) =>
                            handleToggle(perm.key, state === true)
                          }
                          aria-label={t(perm.labelKey)}
                          className="mt-0.5 shrink-0 sm:mt-0"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[13px] font-medium text-[var(--ink)]">
                              {t(perm.labelKey)}
                            </span>
                            <Badge
                              className={
                                perm.kind === "view"
                                  ? "border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary)]"
                                  : "border-[var(--border)] bg-[var(--surface)] text-[var(--muted)]"
                              }
                            >
                              {perm.kind === "view"
                                ? t("iam.kindView")
                                : t("iam.kindAction")}
                            </Badge>
                          </div>
                          <p className="mt-0.5 text-[12px] leading-relaxed text-[var(--muted)]">
                            {t(perm.descriptionKey)}
                          </p>
                          <p className="mt-0.5 font-mono text-[11px] text-[var(--muted)] sm:hidden">
                            {perm.key}
                          </p>
                        </div>
                        <span className="hidden shrink-0 font-mono text-[11px] text-[var(--muted)] sm:inline">
                          {perm.key}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
