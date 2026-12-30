"use client";

import * as React from "react";
import { Check, Minus } from "lucide-react";
import { cn } from "@/lib/utils";

export type CheckboxProps = {
  id?: string;
  checked: boolean;
  indeterminate?: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  className?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
};

export const Checkbox = React.forwardRef<HTMLButtonElement, CheckboxProps>(
  (
    {
      id,
      checked,
      indeterminate = false,
      onCheckedChange,
      disabled,
      className,
      "aria-label": ariaLabel,
      "aria-labelledby": ariaLabelledBy,
    },
    ref,
  ) => {
    const isOn = checked || indeterminate;
    return (
      <button
        ref={ref}
        id={id}
        type="button"
        role="checkbox"
        aria-checked={indeterminate ? "mixed" : checked}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        disabled={disabled}
        data-state={
          indeterminate ? "indeterminate" : checked ? "checked" : "unchecked"
        }
        onClick={(e) => {
          e.stopPropagation();
          if (disabled) return;
          onCheckedChange(indeterminate ? true : !checked);
        }}
        className={cn(
          "inline-flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-chip)] border border-[var(--border-strong)] bg-[var(--surface-raised)] text-[var(--primary-fg)] outline-none transition-colors duration-150",
          "hover:border-[var(--primary)]/70 focus-visible:border-[var(--focus)] focus-visible:ring-2 focus-visible:ring-[var(--focus)]/30",
          "disabled:cursor-not-allowed disabled:opacity-50",
          isOn && "border-[var(--primary)] bg-[var(--primary)] hover:border-[var(--primary-hover)] hover:bg-[var(--primary-hover)]",
          className,
        )}
      >
        {indeterminate ? (
          <Minus className="h-3 w-3 stroke-[2.5]" aria-hidden="true" />
        ) : checked ? (
          <Check className="h-3 w-3 stroke-[2.5]" aria-hidden="true" />
        ) : null}
      </button>
    );
  },
);
Checkbox.displayName = "Checkbox";
