"use client";

import { STORY_POINT_VALUES } from "@/lib/backlog-rank";
import { cn } from "@/lib/utils";

export type StoryPointPickerProps = {
  value: string;
  onChange: (value: string) => void;
  values?: readonly number[];
  disabled?: boolean;
  compact?: boolean;
  "aria-label"?: string;
};

export function StoryPointPicker({
  value,
  onChange,
  values = STORY_POINT_VALUES,
  disabled,
  compact = false,
  "aria-label": ariaLabel = "Story points",
}: StoryPointPickerProps) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className="flex flex-wrap gap-1.5"
    >
      {values.map((pts) => {
        const active = value === String(pts);
        return (
          <button
            key={pts}
            type="button"
            disabled={disabled}
            aria-pressed={active}
            onClick={() => onChange(active ? "" : String(pts))}
            className={cn(
              "inline-flex items-center justify-center border font-mono font-semibold outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-[var(--focus)]/30 disabled:cursor-not-allowed disabled:opacity-50",
              compact
                ? "h-7 min-w-8 rounded-[var(--radius-chip)] px-1.5 text-[11px]"
                : "h-8 min-w-9 rounded-[var(--radius-control)] px-2 text-[12px]",
              active
                ? "border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-fg)]"
                : "border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--border-strong)] hover:bg-[var(--hover)]",
            )}
          >
            {pts}
          </button>
        );
      })}
    </div>
  );
}
