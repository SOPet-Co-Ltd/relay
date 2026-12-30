"use client";

import * as React from "react";
import { Minus, Plus } from "lucide-react";
import { cn } from "@/lib/utils";

export type NumberInputProps = {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  min?: number;
  max?: number;
  step?: number;
  allowDecimal?: boolean;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  className?: string;
  decreaseLabel?: string;
  increaseLabel?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean | "true" | "false";
};

function clampNumber(
  num: number,
  min?: number,
  max?: number,
): number {
  let next = num;
  if (min !== undefined && next < min) next = min;
  if (max !== undefined && next > max) next = max;
  return next;
}

function formatStepValue(num: number, step: number): string {
  const decimals = String(step).includes(".")
    ? String(step).split(".")[1].length
    : 0;
  return decimals > 0 ? Number(num.toFixed(decimals)).toString() : String(num);
}

export const NumberInput = React.forwardRef<HTMLInputElement, NumberInputProps>(
  (
    {
      id,
      value,
      onChange,
      min,
      max,
      step = 1,
      allowDecimal = false,
      placeholder,
      disabled,
      required,
      className,
      decreaseLabel = "Decrease value",
      increaseLabel = "Increase value",
      "aria-label": ariaLabel,
      "aria-labelledby": ariaLabelledBy,
      "aria-describedby": ariaDescribedBy,
      "aria-invalid": ariaInvalid,
    },
    ref,
  ) => {
    const parsed = Number(value);
    const hasValidNumber = value.trim() !== "" && Number.isFinite(parsed);
    const canDecrement =
      !disabled && (min === undefined || !hasValidNumber || parsed > min);
    const canIncrement =
      !disabled && (max === undefined || !hasValidNumber || parsed < max);

    function handleStep(direction: -1 | 1) {
      if (disabled) return;
      const base = hasValidNumber
        ? parsed
        : min !== undefined
          ? direction === 1
            ? min - step
            : min
          : 0;
      const next = clampNumber(base + direction * step, min, max);
      onChange(formatStepValue(next, step));
    }

    function handleInputChange(raw: string) {
      if (raw === "") {
        onChange("");
        return;
      }
      const allowNegative = min === undefined || min < 0;
      const pattern = allowDecimal
        ? allowNegative
          ? /^-?\d*\.?\d*$/
          : /^\d*\.?\d*$/
        : allowNegative
          ? /^-?\d*$/
          : /^\d*$/;
      if (pattern.test(raw)) {
        onChange(raw);
      }
    }

    function handleBlur() {
      const trimmed = value.trim();
      if (trimmed === "" || trimmed === "-" || trimmed === "." || trimmed === "-.") {
        if (value !== "") onChange("");
        return;
      }
      const num = Number(trimmed);
      if (!Number.isFinite(num)) {
        onChange("");
        return;
      }
      const clamped = clampNumber(num, min, max);
      const formatted = formatStepValue(clamped, step);
      if (formatted !== value) {
        onChange(formatted);
      }
    }

    function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
      if (disabled) return;
      if (e.key === "ArrowUp") {
        e.preventDefault();
        handleStep(1);
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        handleStep(-1);
      } else if (e.key === "Home" && min !== undefined) {
        e.preventDefault();
        onChange(formatStepValue(min, step));
      } else if (e.key === "End" && max !== undefined) {
        e.preventDefault();
        onChange(formatStepValue(max, step));
      }
    }

    return (
      <div
        className={cn(
          "flex h-[var(--control-h)] min-h-[var(--control-h)] w-full min-w-0 items-stretch overflow-hidden rounded-[var(--radius-control)] border border-[var(--border-strong)] bg-[var(--surface-raised)] transition-[border-color,box-shadow] duration-150 focus-within:border-[var(--focus)] focus-within:ring-2 focus-within:ring-[var(--focus)]/25 has-[[aria-invalid=true]]:border-[var(--danger)] has-[[aria-invalid=true]]:focus-within:border-[var(--danger)] has-[[aria-invalid=true]]:focus-within:ring-[var(--danger)]/25",
          disabled && "cursor-not-allowed opacity-50",
          className,
        )}
      >
        <button
          type="button"
          tabIndex={-1}
          disabled={!canDecrement}
          aria-label={decreaseLabel}
          onClick={() => handleStep(-1)}
          className="inline-flex w-8 shrink-0 items-center justify-center border-r border-[var(--border)] text-[var(--muted)] transition-colors hover:bg-[var(--hover)] hover:text-[var(--ink)] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Minus className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
        <input
          ref={ref}
          id={id}
          type="text"
          role="spinbutton"
          inputMode={allowDecimal ? "decimal" : "numeric"}
          value={value}
          onChange={(e) => handleInputChange(e.target.value)}
          onKeyDown={handleKeyDown}
          onBlur={handleBlur}
          placeholder={placeholder}
          disabled={disabled}
          required={required}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={hasValidNumber ? parsed : undefined}
          aria-label={ariaLabel}
          aria-labelledby={ariaLabelledBy}
          aria-describedby={ariaDescribedBy}
          aria-invalid={ariaInvalid}
          className="min-w-0 flex-1 bg-transparent px-2 text-center text-base tabular-nums text-[var(--ink)] placeholder:text-[var(--muted)] outline-none sm:text-[13px]"
        />
        <button
          type="button"
          tabIndex={-1}
          disabled={!canIncrement}
          aria-label={increaseLabel}
          onClick={() => handleStep(1)}
          className="inline-flex w-8 shrink-0 items-center justify-center border-l border-[var(--border)] text-[var(--muted)] transition-colors hover:bg-[var(--hover)] hover:text-[var(--ink)] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    );
  },
);
NumberInput.displayName = "NumberInput";
