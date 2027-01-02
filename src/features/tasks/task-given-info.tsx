"use client";

import { useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { ScopeBadge } from "@/components/scope-badge";
import { SeverityBadge } from "@/components/severity-badge";
import { HoverPrefetchLink } from "@/components/hover-prefetch-link";
import { useT } from "@/i18n/locale-provider";
import { scopeLabel } from "@/i18n/labels";
import { TicketIntakeReadonly } from "@/features/tickets/ticket-intake-readonly";
import type { TicketDetail } from "@/features/tickets/ticket-types";
import type { TaskDetail } from "./task-types";

function FieldBlock({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0 space-y-1">
      <h3 className="text-[12px] font-semibold text-[var(--ink)]">{label}</h3>
      <div className="min-w-0 text-[13px] text-[var(--ink)] [overflow-wrap:anywhere]">
        {children}
      </div>
    </div>
  );
}

export function TaskGivenInfo({ task }: { task: TaskDetail }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const item = task.backlogItem;
  const ticket = task.sourceTicket;

  return (
    <section className="max-w-3xl rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--surface)]">
      <h2 className="m-0">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((prev) => !prev)}
          className="flex w-full items-center justify-between gap-3 rounded-[var(--radius-panel)] px-4 py-3 text-left transition-colors hover:bg-[var(--hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)]"
        >
          <span className="flex min-w-0 items-start gap-2">
            {open ? (
              <ChevronDown className="mt-0.5 h-4 w-4 shrink-0 text-[var(--muted)]" aria-hidden="true" />
            ) : (
              <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-[var(--muted)]" aria-hidden="true" />
            )}
            <span className="block min-w-0">
              <span className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-[var(--ink)]">
                <span>{t("tasks.givenInfoTitle")}</span>
                <span className="rounded-[var(--radius-chip)] border border-[var(--border)] bg-[var(--panel)] px-1.5 py-0.5 font-mono text-[11px] font-medium text-[var(--muted)]">
                  {item.code}
                </span>
              </span>
              <span className="mt-0.5 block text-xs font-normal text-[var(--muted)] [overflow-wrap:anywhere]">
                {t("tasks.givenInfoHint")}
              </span>
            </span>
          </span>
          <span className="shrink-0 text-[12px] font-medium text-[var(--primary)]">
            {open ? t("tasks.hideBacklogSpec") : t("tasks.showBacklogSpec")}
          </span>
        </button>
      </h2>

      {open ? (
        <div className="space-y-4 border-t border-[var(--border)] px-4 py-4">
          <div className="flex justify-end">
            <HoverPrefetchLink
              href={`/backlog/${item.id}`}
              className="text-[12px] font-medium text-[var(--primary)] hover:underline"
            >
              {t("tasks.openBacklogSpec")}
            </HoverPrefetchLink>
          </div>

      {item.description?.trim() ? (
        <FieldBlock label={t("backlog.fieldDescription")}>
          <p className="whitespace-pre-wrap">{item.description}</p>
        </FieldBlock>
      ) : null}

      {item.kind === "PBI" ? (
        <>
          {item.userStory?.trim() ? (
            <FieldBlock label={t("tickets.userStory")}>
              <p className="whitespace-pre-wrap">{item.userStory}</p>
            </FieldBlock>
          ) : null}
          {item.functionalRequirements?.trim() ? (
            <FieldBlock label={t("tickets.functionalRequirements")}>
              <p className="whitespace-pre-wrap">
                {item.functionalRequirements}
              </p>
            </FieldBlock>
          ) : null}
          {item.acceptanceCriteria?.trim() ? (
            <FieldBlock label={t("backlog.acceptanceCriteria")}>
              <p className="whitespace-pre-wrap">
                {item.acceptanceCriteria}
              </p>
            </FieldBlock>
          ) : null}
        </>
      ) : (
        <>
          {item.reproductionSteps?.trim() ? (
            <FieldBlock label={t("tickets.reproductionSteps")}>
              <p className="whitespace-pre-wrap">{item.reproductionSteps}</p>
            </FieldBlock>
          ) : null}
          {item.expectedResult?.trim() ? (
            <FieldBlock label={t("tickets.expectedResult")}>
              <p className="whitespace-pre-wrap">{item.expectedResult}</p>
            </FieldBlock>
          ) : null}
          {item.actualResult?.trim() ? (
            <FieldBlock label={t("tickets.actualResult")}>
              <p className="whitespace-pre-wrap">{item.actualResult}</p>
            </FieldBlock>
          ) : null}
          {item.findings?.trim() ? (
            <FieldBlock label={t("tickets.findings")}>
              <p className="whitespace-pre-wrap">{item.findings}</p>
            </FieldBlock>
          ) : null}
          {item.severity ? (
            <FieldBlock label={t("issues.severity")}>
              <SeverityBadge severity={item.severity} />
            </FieldBlock>
          ) : null}
          {item.scope ? (
            <FieldBlock label={t("issues.scope")}>
              <ScopeBadge scope={item.scope} />
              <span className="ml-2 text-[12px] text-[var(--muted)]">
                {scopeLabel(item.scope, t)}
              </span>
            </FieldBlock>
          ) : null}
          {item.mediaUrls && item.mediaUrls.length > 0 ? (
            <FieldBlock label={t("issues.mediaUrls")}>
              <ul className="min-w-0 list-inside list-disc space-y-1">
                {item.mediaUrls.map((url) => (
                  <li key={url} className="min-w-0">
                    <a
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="break-all underline [overflow-wrap:anywhere]"
                    >
                      {url}
                    </a>
                  </li>
                ))}
              </ul>
            </FieldBlock>
          ) : null}
        </>
      )}

      {item.effortEstimate != null ? (
        <FieldBlock label={t("backlog.effortEstimate")}>
          <p className="tabular-nums">
            {t("tasks.effortMinutes", { minutes: item.effortEstimate })}
          </p>
        </FieldBlock>
      ) : null}

      {ticket ? (
        <div className="space-y-3 border-t border-[var(--border)] pt-4">
          <p className="text-[12px] text-[var(--muted)]">
            {t("tasks.fromTicket")}{" "}
            <HoverPrefetchLink
              href={`/tickets/${ticket.id}`}
              className="text-[var(--ink)] hover:underline"
            >
              {ticket.title}
            </HoverPrefetchLink>
          </p>
          {ticket.description?.trim() &&
          ticket.description.trim() !== item.description?.trim() ? (
            <FieldBlock label={t("tickets.fieldDescription")}>
              <p className="whitespace-pre-wrap">{ticket.description}</p>
            </FieldBlock>
          ) : null}
          {ticket.analysisNotes?.trim() ? (
            <FieldBlock label={t("tickets.analysisNotes")}>
              <p className="whitespace-pre-wrap">{ticket.analysisNotes}</p>
            </FieldBlock>
          ) : null}
          <TicketIntakeReadonly ticket={ticket as TicketDetail} />
        </div>
      ) : null}
        </div>
      ) : null}
    </section>
  );
}
