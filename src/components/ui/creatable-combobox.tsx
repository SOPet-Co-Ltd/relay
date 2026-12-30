"use client";

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { ChevronDown } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type CreatableComboboxProps = {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  options: string[];
  placeholder?: string;
  required?: boolean;
  maxLength?: number;
  disabled?: boolean;
  className?: string;
  pattern?: string;
  createLabel?: string;
  sanitize?: (value: string) => string;
  mono?: boolean;
  "aria-label"?: string;
};

const defaultSanitize = (value: string) =>
  value.replace(/[^A-Za-z0-9]/g, "");

export function CreatableCombobox({
  id,
  value,
  onChange,
  options,
  placeholder,
  required,
  maxLength = 40,
  disabled,
  className,
  pattern,
  createLabel,
  sanitize = defaultSanitize,
  mono = true,
  "aria-label": ariaLabel,
}: CreatableComboboxProps) {
  const listId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);

  const filtered = useMemo(() => {
    const trimmed = value.trim();
    const q = trimmed.toLowerCase();
    const exact =
      q.length > 0 && options.some((option) => option.toLowerCase() === q);
    if (exact) {
      return options;
    }
    const list = options.filter((option) =>
      q ? option.toLowerCase().includes(q) : true,
    );
    if (trimmed) {
      return [trimmed, ...list.filter((o) => o !== trimmed)];
    }
    return list;
  }, [options, value]);

  useEffect(() => {
    function onPointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, []);

  const highlightKey = `${value}:${open ? "1" : "0"}:${filtered.length}`;
  const [seenHighlightKey, setSeenHighlightKey] = useState(highlightKey);
  if (seenHighlightKey !== highlightKey) {
    setSeenHighlightKey(highlightKey);
    const trimmedLower = value.trim().toLowerCase();
    const matchIndex = trimmedLower
      ? filtered.findIndex(
          (option) => option.toLowerCase() === trimmedLower,
        )
      : -1;
    setHighlight(matchIndex >= 0 ? matchIndex : 0);
  }

  function selectOption(option: string) {
    onChange(option);
    setOpen(false);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (!open && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      setOpen(true);
      return;
    }
    if (!open) return;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setHighlight((prev) =>
        filtered.length === 0 ? 0 : (prev + 1) % filtered.length,
      );
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setHighlight((prev) =>
        filtered.length === 0
          ? 0
          : (prev - 1 + filtered.length) % filtered.length,
      );
    } else if (event.key === "Enter" && filtered[highlight]) {
      event.preventDefault();
      selectOption(filtered[highlight]);
    } else if (event.key === "Escape") {
      setOpen(false);
    }
  }

  const showCreateHint =
    value.trim() &&
    !options.some(
      (option) => option.toLowerCase() === value.trim().toLowerCase(),
    );

  const activeOptionId =
    open && filtered.length > 0 ? `${listId}-option-${highlight}` : undefined;

  return (
    <div ref={rootRef} className="relative">
      <Input
        id={id}
        value={value}
        onChange={(event) => {
          const next = sanitize(event.target.value);
          onChange(next);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        required={required}
        maxLength={maxLength}
        disabled={disabled}
        pattern={pattern}
        aria-label={ariaLabel}
        aria-autocomplete="list"
        aria-controls={listId}
        aria-expanded={open}
        aria-activedescendant={activeOptionId}
        role="combobox"
        autoComplete="off"
        className={cn("pr-8", mono && "font-mono", className)}
      />
      <ChevronDown
        className="pointer-events-none absolute top-1/2 right-2.5 h-4 w-4 -translate-y-1/2 text-[var(--muted)]"
        aria-hidden="true"
      />
      {open && filtered.length > 0 ? (
        <ul
          id={listId}
          role="listbox"
          className="absolute z-20 mt-1 max-h-48 w-full overflow-auto rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--surface-raised)] py-1 shadow-[var(--shadow-overlay)]"
        >
          {filtered.map((option, index) => {
            const isCreate =
              showCreateHint &&
              index === 0 &&
              option.toLowerCase() === value.trim().toLowerCase() &&
              !options.some(
                (existing) =>
                  existing.toLowerCase() === value.trim().toLowerCase(),
              );
            return (
              <li
                key={`${option}-${index}`}
                id={`${listId}-option-${index}`}
                role="option"
                aria-selected={index === highlight}
                className={cn(
                  "flex w-full cursor-pointer items-center px-3 py-1.5 text-left text-sm leading-normal text-[var(--ink)] select-none",
                  mono && "font-mono",
                  index === highlight
                    ? "bg-[var(--hover)]"
                    : "hover:bg-[var(--hover)]",
                )}
                onMouseEnter={() => setHighlight(index)}
                onMouseDown={(event) => {
                  event.preventDefault();
                  selectOption(option);
                }}
              >
                {isCreate
                  ? (createLabel ?? "Create {value}").replace(
                      "{value}",
                      option,
                    )
                  : option}
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
