"use client";

import * as React from "react";
import { Eye, EyeOff } from "lucide-react";
import { cn } from "@/lib/utils";

export type PasswordInputProps = Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  "type"
> & {
  wrapperClassName?: string;
  showLabel?: string;
  hideLabel?: string;
};

export const PasswordInput = React.forwardRef<
  HTMLInputElement,
  PasswordInputProps
>(
  (
    {
      wrapperClassName,
      className,
      showLabel = "Show password",
      hideLabel = "Hide password",
      disabled,
      ...props
    },
    ref,
  ) => {
    const [visible, setVisible] = React.useState(false);

    return (
      <div
        className={cn(
          "relative flex h-[var(--control-h)] min-h-[var(--control-h)] w-full min-w-0 items-center rounded-[var(--radius-control)] border border-[var(--border-strong)] bg-[var(--surface-raised)] transition-[border-color,box-shadow] duration-150 focus-within:border-[var(--focus)] focus-within:ring-2 focus-within:ring-[var(--focus)]/25 has-[[aria-invalid=true]]:border-[var(--danger)] has-[[aria-invalid=true]]:focus-within:border-[var(--danger)] has-[[aria-invalid=true]]:focus-within:ring-[var(--danger)]/25",
          disabled && "cursor-not-allowed opacity-50",
          wrapperClassName,
        )}
      >
        <input
          ref={ref}
          type={visible ? "text" : "password"}
          disabled={disabled}
          className={cn(
            "h-full w-full min-w-0 flex-1 bg-transparent pl-2.5 pr-1 text-base text-[var(--ink)] placeholder:text-[var(--muted)] outline-none disabled:cursor-not-allowed sm:text-[13px]",
            className,
          )}
          {...props}
        />
        <button
          type="button"
          disabled={disabled}
          aria-label={visible ? hideLabel : showLabel}
          aria-pressed={visible}
          onClick={() => setVisible((v) => !v)}
          className="mr-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-chip)] text-[var(--muted)] transition-colors hover:bg-[var(--hover)] hover:text-[var(--ink)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)]/25 disabled:pointer-events-none"
        >
          {visible ? (
            <EyeOff className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Eye className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
      </div>
    );
  },
);
PasswordInput.displayName = "PasswordInput";
