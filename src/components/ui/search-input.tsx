"use client";

import * as React from "react";
import { Search, X } from "lucide-react";
import { cn } from "@/lib/utils";

export type SearchInputProps = Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  "type" | "value" | "onChange" | "size"
> & {
  value: string;
  onValueChange: (value: string) => void;
  onClear?: () => void;
  clearLabel?: string;
  size?: "sm" | "default";
  wrapperClassName?: string;
};

export const SearchInput = React.forwardRef<HTMLInputElement, SearchInputProps>(
  (
    {
      value,
      onValueChange,
      onClear,
      clearLabel = "Clear search",
      size = "default",
      wrapperClassName,
      className,
      disabled,
      onKeyDown,
      ...props
    },
    ref,
  ) => {
    const isSmall = size === "sm";
    const inputRef = React.useRef<HTMLInputElement>(null);

    const setMergedRef = React.useCallback(
      (node: HTMLInputElement | null) => {
        inputRef.current = node;
        if (typeof ref === "function") {
          ref(node);
        } else if (ref) {
          ref.current = node;
        }
      },
      [ref],
    );

    function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
      onKeyDown?.(e);
      if (e.defaultPrevented) return;
      if (e.key === "Escape" && value.length > 0 && !disabled) {
        e.preventDefault();
        onValueChange("");
        onClear?.();
      }
    }

    return (
      <div
        className={cn(
          "relative flex w-full min-w-0 items-center rounded-[var(--radius-control)] border border-[var(--border-strong)] bg-[var(--surface-raised)] transition-[border-color,box-shadow] duration-150 focus-within:border-[var(--focus)] focus-within:ring-2 focus-within:ring-[var(--focus)]/25 has-[[aria-invalid=true]]:border-[var(--danger)] has-[[aria-invalid=true]]:focus-within:border-[var(--danger)] has-[[aria-invalid=true]]:focus-within:ring-[var(--danger)]/25",
          isSmall
            ? "h-8 min-h-8 [@media(pointer:coarse)]:h-[var(--control-h)] [@media(pointer:coarse)]:min-h-[var(--control-h)]"
            : "h-[var(--control-h)] min-h-[var(--control-h)]",
          disabled && "cursor-not-allowed opacity-50",
          wrapperClassName,
        )}
      >
        <Search
          className={cn(
            "pointer-events-none shrink-0 text-[var(--muted)]",
            isSmall ? "ml-2.5 h-3.5 w-3.5" : "ml-3 h-4 w-4",
          )}
          aria-hidden="true"
        />
        <input
          ref={setMergedRef}
          type="text"
          role="searchbox"
          inputMode="search"
          value={value}
          disabled={disabled}
          onChange={(e) => onValueChange(e.target.value)}
          onKeyDown={handleKeyDown}
          className={cn(
            "h-full w-full min-w-0 flex-1 bg-transparent px-2 text-[var(--ink)] placeholder:text-[var(--muted)] outline-none disabled:cursor-not-allowed",
            isSmall ? "text-base sm:text-[12px]" : "text-base sm:text-[13px]",
            className,
          )}
          {...props}
        />
        {value.length > 0 && !disabled ? (
          <button
            type="button"
            aria-label={clearLabel}
            onClick={() => {
              onValueChange("");
              onClear?.();
              inputRef.current?.focus();
            }}
            className={cn(
              "mr-1 flex shrink-0 items-center justify-center rounded-[var(--radius-chip)] text-[var(--muted)] transition-colors hover:bg-[var(--hover)] hover:text-[var(--ink)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)]/25",
              isSmall ? "h-6 w-6" : "h-7 w-7",
            )}
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        ) : null}
      </div>
    );
  },
);
SearchInput.displayName = "SearchInput";
