"use client";

import { useEffect, useState } from "react";
import { CreatableCombobox } from "@/components/ui/creatable-combobox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/i18n/locale-provider";
import {
  BACKLOG_NAME_SEGMENT_MAX_LENGTH,
  BACKLOG_RAW_TITLE_MAX_LENGTH,
  BACKLOG_RAW_TITLE_MIN_LENGTH,
  sanitizeBacklogNameSegment,
} from "@/lib/backlog-name";
import { cn } from "@/lib/utils";

type NamePartsResponse = {
  features: string[];
  pages: string[];
};

type BacklogNameFieldsProps = {
  projectId: string;
  feature: string;
  page: string;
  title: string;
  onFeatureChange: (value: string) => void;
  onPageChange: (value: string) => void;
  onTitleChange: (value: string) => void;
  requireStructure?: boolean;
  idPrefix?: string;
  titlePlaceholder?: string;
  showTitleInput?: boolean;
  disabled?: boolean;
};

export function BacklogNameFields({
  projectId,
  feature,
  page,
  title,
  onFeatureChange,
  onPageChange,
  onTitleChange,
  requireStructure = true,
  idPrefix = "backlog",
  titlePlaceholder,
  showTitleInput = true,
  disabled = false,
}: BacklogNameFieldsProps) {
  const t = useT();
  const [features, setFeatures] = useState<string[]>([]);
  const [pages, setPages] = useState<string[]>([]);

  useEffect(() => {
    if (!projectId) return;
    const controller = new AbortController();
    const params = new URLSearchParams();
    if (feature.trim()) params.set("feature", feature.trim());
    const query = params.toString();

    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/projects/${encodeURIComponent(projectId)}/backlog/name-parts${query ? `?${query}` : ""}`,
          { signal: controller.signal },
        );
        if (!res.ok) return;
        const data = (await res.json()) as NamePartsResponse;
        setFeatures(data.features ?? []);
        setPages(data.pages ?? []);
      } catch {
        // Ignore abort or transient fetch failures for suggestions
      }
    }, 200);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [projectId, feature]);

  const featureTrimmed = feature.trim();
  const pageTrimmed = page.trim();
  const titleTrimmed = title.trim();
  const showStructuredPreview =
    requireStructure || Boolean(featureTrimmed || pageTrimmed);
  const structureRequired =
    requireStructure || Boolean(featureTrimmed || pageTrimmed);

  const featureId = `${idPrefix}-feature`;
  const pageId = `${idPrefix}-page`;
  const titleId = `${idPrefix}-title`;

  return (
    <div className="space-y-3">
      <div className="rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5">
        <p className="text-[11px] font-medium text-[var(--muted)]">
          {t("backlog.namePreview")}
        </p>
        <p
          id={`${idPrefix}-name-preview`}
          className="mt-0.5 text-[14px] leading-relaxed break-words"
        >
          {showStructuredPreview ? (
            <>
              <span
                className={cn(
                  featureTrimmed
                    ? "font-medium text-[var(--ink)]"
                    : "text-[var(--muted)]",
                )}
              >
                [{featureTrimmed || t("backlog.featureLabel")}]
              </span>
              <span
                className={cn(
                  pageTrimmed
                    ? "font-medium text-[var(--ink)]"
                    : "text-[var(--muted)]",
                )}
              >
                [{pageTrimmed || t("backlog.pageLabel")}]
              </span>
              <span className="text-[var(--muted)]"> - </span>
              <span
                className={cn(
                  titleTrimmed
                    ? "font-medium text-[var(--ink)]"
                    : "text-[var(--muted)]",
                )}
              >
                {titleTrimmed || t("backlog.fieldTitle")}
              </span>
            </>
          ) : (
            <span
              className={cn(
                titleTrimmed
                  ? "font-medium text-[var(--ink)]"
                  : "text-[var(--muted)]",
              )}
            >
              {titleTrimmed || t("backlog.fieldTitle")}
            </span>
          )}
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={featureId} required={structureRequired}>
            {t("backlog.featureLabel")}
          </Label>
          <CreatableCombobox
            id={featureId}
            value={feature}
            onChange={onFeatureChange}
            options={features}
            placeholder={t("backlog.featurePlaceholder")}
            required={structureRequired}
            maxLength={BACKLOG_NAME_SEGMENT_MAX_LENGTH}
            disabled={disabled}
            sanitize={sanitizeBacklogNameSegment}
            mono={false}
            createLabel={t("backlog.createOption")}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={pageId} required={structureRequired}>
            {t("backlog.pageLabel")}
          </Label>
          <CreatableCombobox
            id={pageId}
            value={page}
            onChange={onPageChange}
            options={pages}
            placeholder={t("backlog.pagePlaceholder")}
            required={structureRequired}
            maxLength={BACKLOG_NAME_SEGMENT_MAX_LENGTH}
            disabled={disabled}
            sanitize={sanitizeBacklogNameSegment}
            mono={false}
            createLabel={t("backlog.createOption")}
          />
        </div>
      </div>

      {showTitleInput ? (
        <div className="space-y-1.5">
          <Label htmlFor={titleId} required>
            {t("backlog.fieldTitle")}
          </Label>
          <Input
            id={titleId}
            value={title}
            onChange={(event) => onTitleChange(event.target.value)}
            placeholder={titlePlaceholder ?? t("backlog.titlePlaceholder")}
            required
            minLength={BACKLOG_RAW_TITLE_MIN_LENGTH}
            maxLength={BACKLOG_RAW_TITLE_MAX_LENGTH}
            disabled={disabled}
            className="text-[14px]"
          />
        </div>
      ) : null}
    </div>
  );
}
