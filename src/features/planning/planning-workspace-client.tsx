"use client";

import { useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Link2,
  Pencil,
  Pin,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { HoverPrefetchLink } from "@/components/hover-prefetch-link";
import { MediaUrlsField, cleanMediaUrls } from "@/components/media-urls-field";
import { ProjectSubNav } from "@/components/project-sub-nav";
import { StatusBadge } from "@/components/status-badge";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DateRangePicker } from "@/components/ui/date-range-picker";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { SearchInput } from "@/components/ui/search-input";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/ui/page-header";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { StoryPointPicker } from "@/components/ui/story-point-picker";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/i18n/locale-provider";
import { localizedIssueScopes, mapApiError } from "@/i18n/labels";
import { STORY_POINT_VALUES } from "@/lib/backlog-rank";
import {
  computePhaseTimelineBounds,
  formatPhaseHours,
  timelineBarGeometry,
  type PhaseSprintRef,
} from "@/lib/phase-planning";
import type { SerializedPhase } from "@/lib/services/phases";
import type { TicketUserOption } from "@/lib/services/ticket-users";
import type { AppIssueScope } from "@/lib/types";
import { cn } from "@/lib/utils";

const NONE = "__none__";
const UNASSIGNED = "__unassigned__";

const AUDIENCE_VALUES = [
  "SYSTEM_ADMIN",
  "STORE_STAFF",
  "STORE_OWNER",
  "OTHER",
] as const;

const REACH_VALUES = [
  "ONE_PERSON_OR_STORE",
  "SMALL_GROUP",
  "LARGE_GROUP",
  "WIDE_OR_SYSTEM",
] as const;

const EMOTION_VALUES = ["CALM", "MILD_UPSET", "ANGRY", "CRITICAL"] as const;

export type PlanningTab = "hierarchy" | "requirements" | "timeline";

export type PlanningPbiOption = {
  id: string;
  code: string;
  title: string;
  kind: string;
  status: string;
  functionalRequirementId: string | null;
};

export type PlanningRequirementItem = {
  id: string;
  seq: number;
  phaseId: string | null;
  phase: {
    id: string;
    name: string;
    startDate: string | null;
    endDate: string | null;
  } | null;
  funcReqId: string;
  workItemType: string;
  pageModule: string;
  title: string;
  description: string;
  requestById: string | null;
  recordById: string;
  affectedAudience: (typeof AUDIENCE_VALUES)[number] | null;
  affectedAudienceOther: string;
  affectedReach: (typeof REACH_VALUES)[number] | null;
  affectedEmotion: (typeof EMOTION_VALUES)[number] | null;
  screenshotUrls: string[];
  wireframeUrls: string[];
  createdAt: string;
  updatedAt: string;
  requestBy: { id: string; name: string; username: string } | null;
  recordBy: { id: string; name: string; username: string };
  backlogItems: PlanningPbiOption[];
};

function formatDateRange(start: string | null, end: string | null): string {
  if (start && end) return `${start} – ${end}`;
  if (start) return `${start} – …`;
  if (end) return `… – ${end}`;
  return "—";
}

function monthTicks(minDate: string, maxDate: string) {
  const start = new Date(`${minDate}T00:00:00Z`);
  const end = new Date(`${maxDate}T00:00:00Z`);
  const ticks: Array<{ label: string; date: string }> = [];
  const cursor = new Date(
    Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1),
  );
  const fmt = new Intl.DateTimeFormat("en-US", {
    month: "short",
    year: "2-digit",
    timeZone: "UTC",
  });
  let guard = 0;
  while (cursor <= end && guard < 36) {
    const iso = cursor.toISOString().slice(0, 10);
    ticks.push({
      label: fmt.format(cursor),
      date: iso >= minDate ? iso : minDate,
    });
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    guard += 1;
  }
  return ticks;
}

function bangkokTodayIsoFallback(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export function PlanningWorkspaceClient({
  project,
  phases,
  requirements,
  pbis,
  sprints,
  users,
  currentUserId,
  canManage,
  canManagePhases: canManagePhasesProp,
  canManageRequirements: canManageRequirementsProp,
  canCreatePbi,
  initialTab = "hierarchy",
  initialFrId = null,
  todayIso: todayIsoProp,
}: {
  project: { id: string; key: string; name: string; status: string };
  phases: SerializedPhase[];
  requirements: PlanningRequirementItem[];
  pbis: PlanningPbiOption[];
  sprints: PhaseSprintRef[];
  users: TicketUserOption[];
  currentUserId: string;
  canManage: boolean;
  canManagePhases?: boolean;
  canManageRequirements?: boolean;
  canCreatePbi: boolean;
  initialTab?: PlanningTab;
  initialFrId?: string | null;
  todayIso?: string;
}) {
  const canManagePhases = canManagePhasesProp ?? canManage;
  const canManageRequirements = canManageRequirementsProp ?? canManage;
  const t = useT();
  const router = useRouter();

  const [tab, setTab] = useState<PlanningTab>(initialTab);
  const [viewingFrId, setViewingFrId] = useState<string | null>(() =>
    initialFrId && requirements.some((r) => r.id === initialFrId)
      ? initialFrId
      : null,
  );
  const [collapsedPhaseIds, setCollapsedPhaseIds] = useState<string[]>([]);
  const [unassignedExpanded, setUnassignedExpanded] = useState(true);
  const [pending, setPending] = useState(false);

  // Requirements table filters
  const [reqSearch, setReqSearch] = useState("");
  const [reqPhaseFilter, setReqPhaseFilter] = useState<string>("all");
  const [reqLinkFilter, setReqLinkFilter] = useState<
    "all" | "linked" | "unlinked"
  >("all");

  // Phase dialog state
  const [phaseDialogOpen, setPhaseDialogOpen] = useState(false);
  const [editingPhase, setEditingPhase] = useState<SerializedPhase | null>(
    null,
  );
  const [phaseName, setPhaseName] = useState("");
  const [phaseDesc, setPhaseDesc] = useState("");
  const [phaseStart, setPhaseStart] = useState("");
  const [phaseEnd, setPhaseEnd] = useState("");
  const [phaseFrIds, setPhaseFrIds] = useState<string[]>([]);
  const [phaseSprintIds, setPhaseSprintIds] = useState<string[]>([]);
  const [phaseFrSearch, setPhaseFrSearch] = useState("");
  const [phaseError, setPhaseError] = useState<string | null>(null);
  const [deletePhaseTarget, setDeletePhaseTarget] =
    useState<SerializedPhase | null>(null);

  // FR dialog state (simplified core + collapsible more details)
  const [frDialogOpen, setFrDialogOpen] = useState(false);
  const [editingFr, setEditingFr] = useState<PlanningRequirementItem | null>(
    null,
  );
  const [frFuncReqId, setFrFuncReqId] = useState("");
  const [frPageModule, setFrPageModule] = useState("");
  const [frTitle, setFrTitle] = useState("");
  const [frPhaseId, setFrPhaseId] = useState("");
  const [frMoreOpen, setFrMoreOpen] = useState(false);
  const [frWorkItemType, setFrWorkItemType] = useState(
    "Functional Requirement",
  );
  const [frDescription, setFrDescription] = useState("");
  const [frRequestById, setFrRequestById] = useState("");
  const [frRecordById, setFrRecordById] = useState(currentUserId);
  const [frAudience, setFrAudience] = useState("");
  const [frAudienceOther, setFrAudienceOther] = useState("");
  const [frReach, setFrReach] = useState("");
  const [frEmotion, setFrEmotion] = useState("");
  const [frScreenshots, setFrScreenshots] = useState<string[]>([""]);
  const [frWireframes, setFrWireframes] = useState<string[]>([""]);
  const [frPbiIds, setFrPbiIds] = useState<string[]>([]);
  const [frPbiSearch, setFrPbiSearch] = useState("");
  const [frError, setFrError] = useState<string | null>(null);
  const [deleteFrTarget, setDeleteFrTarget] =
    useState<PlanningRequirementItem | null>(null);

  // Quick Add PBI dialog state
  const [quickPbiFr, setQuickPbiFr] = useState<{
    id: string;
    funcReqId: string;
    title: string;
    phaseName: string | null;
  } | null>(null);
  const [quickPbiTitle, setQuickPbiTitle] = useState("");
  const [quickPbiDesc, setQuickPbiDesc] = useState("");
  const [quickPbiPoints, setQuickPbiPoints] = useState("");
  const [quickPbiScope, setQuickPbiScope] = useState<AppIssueScope | "">("");
  const [quickPbiError, setQuickPbiError] = useState<string | null>(null);

  const phaseNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of phases) map.set(p.id, p.name);
    return map;
  }, [phases]);

  const frCodeById = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of requirements) map.set(r.id, r.funcReqId);
    return map;
  }, [requirements]);

  const fullFrById = useMemo(() => {
    const map = new Map<string, PlanningRequirementItem>();
    for (const r of requirements) map.set(r.id, r);
    return map;
  }, [requirements]);

  const viewingFr = viewingFrId ? (fullFrById.get(viewingFrId) ?? null) : null;

  const pbiById = useMemo(() => {
    const map = new Map<string, PlanningPbiOption>();
    for (const p of pbis) map.set(p.id, p);
    return map;
  }, [pbis]);

  function openViewFr(id: string) {
    setViewingFrId(id);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("fr", id);
      window.history.replaceState(null, "", url.toString());
    }
  }

  function closeViewFr() {
    setViewingFrId(null);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.delete("fr");
      window.history.replaceState(null, "", url.toString());
    }
  }

  const unassignedFrs = useMemo(
    () => requirements.filter((r) => !r.phaseId),
    [requirements],
  );

  const summary = useMemo(() => {
    let totalMinutes = 0;
    let overrunCount = 0;
    for (const p of phases) {
      totalMinutes += p.rollup.totalMinutes;
      if ((p.rollup.endDateDiffDays ?? 0) > 0) overrunCount += 1;
    }
    return {
      phases: phases.length,
      frs: requirements.length,
      pbis: pbis.length,
      totalMinutes,
      overrunCount,
    };
  }, [phases, requirements.length, pbis.length]);

  const derivedSprintIdsForEditingPhase = useMemo(() => {
    if (!editingPhase) return new Set<string>();
    const set = new Set<string>();
    for (const s of editingPhase.rollup.linkedSprints) {
      if (s.source === "derived" || s.source === "both") {
        set.add(s.id);
      }
    }
    return set;
  }, [editingPhase]);

  const filteredPhaseFrOptions = useMemo(() => {
    const q = phaseFrSearch.trim().toLowerCase();
    if (!q) return requirements;
    return requirements.filter(
      (fr) =>
        fr.funcReqId.toLowerCase().includes(q) ||
        fr.title.toLowerCase().includes(q) ||
        fr.pageModule.toLowerCase().includes(q),
    );
  }, [requirements, phaseFrSearch]);

  const filteredFrPbiOptions = useMemo(() => {
    const q = frPbiSearch.trim().toLowerCase();
    if (!q) return pbis;
    return pbis.filter(
      (p) =>
        p.code.toLowerCase().includes(q) || p.title.toLowerCase().includes(q),
    );
  }, [pbis, frPbiSearch]);

  const filteredRequirements = useMemo(() => {
    const q = reqSearch.trim().toLowerCase();
    return requirements.filter((r) => {
      if (reqPhaseFilter === UNASSIGNED && r.phaseId) return false;
      if (
        reqPhaseFilter !== "all" &&
        reqPhaseFilter !== UNASSIGNED &&
        r.phaseId !== reqPhaseFilter
      ) {
        return false;
      }
      if (reqLinkFilter === "linked" && r.backlogItems.length === 0) {
        return false;
      }
      if (reqLinkFilter === "unlinked" && r.backlogItems.length > 0) {
        return false;
      }
      if (!q) return true;
      return (
        r.funcReqId.toLowerCase().includes(q) ||
        r.title.toLowerCase().includes(q) ||
        r.pageModule.toLowerCase().includes(q) ||
        r.backlogItems.some(
          (b) =>
            b.code.toLowerCase().includes(q) ||
            b.title.toLowerCase().includes(q),
        )
      );
    });
  }, [requirements, reqPhaseFilter, reqLinkFilter, reqSearch]);

  const timelineBounds = useMemo(
    () => computePhaseTimelineBounds(phases),
    [phases],
  );

  const ticks = useMemo(
    () =>
      timelineBounds
        ? monthTicks(timelineBounds.minDate, timelineBounds.maxDate)
        : [],
    [timelineBounds],
  );

  const todayIso = useMemo(
    () => todayIsoProp || bangkokTodayIsoFallback(),
    [todayIsoProp],
  );
  const todayLeftPct = useMemo(() => {
    if (!timelineBounds) return null;
    if (todayIso < timelineBounds.minDate || todayIso > timelineBounds.maxDate) {
      return null;
    }
    return timelineBarGeometry(todayIso, todayIso, timelineBounds).leftPct;
  }, [timelineBounds, todayIso]);

  function selectTab(next: PlanningTab) {
    setTab(next);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (next === "hierarchy") {
        url.searchParams.delete("tab");
      } else {
        url.searchParams.set("tab", next);
      }
      window.history.replaceState(null, "", url.toString());
    }
  }

  function togglePhaseExpand(id: string) {
    setCollapsedPhaseIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  // --- Phase modal handlers ---
  function openCreatePhase() {
    setEditingPhase(null);
    setPhaseError(null);
    setPhaseName("");
    setPhaseDesc("");
    setPhaseStart("");
    setPhaseEnd("");
    setPhaseFrIds([]);
    setPhaseSprintIds([]);
    setPhaseFrSearch("");
    setPhaseDialogOpen(true);
  }

  function openEditPhase(phase: SerializedPhase) {
    setEditingPhase(phase);
    setPhaseError(null);
    setPhaseName(phase.name);
    setPhaseDesc(phase.description);
    setPhaseStart(phase.startDate ?? "");
    setPhaseEnd(phase.endDate ?? "");
    setPhaseFrIds(phase.functionalRequirements.map((fr) => fr.id));
    setPhaseSprintIds(phase.pinnedSprintIds ?? []);
    setPhaseFrSearch("");
    setPhaseDialogOpen(true);
  }

  async function onSubmitPhase(e: FormEvent) {
    e.preventDefault();
    if (phaseName.trim().length < 2) return;
    if (phaseStart && phaseEnd && phaseEnd < phaseStart) {
      setPhaseError(t("phases.dateRangeInvalid"));
      return;
    }
    setPending(true);
    setPhaseError(null);
    const payload = {
      name: phaseName.trim(),
      description: phaseDesc.trim(),
      startDate: phaseStart || null,
      endDate: phaseEnd || null,
      functionalRequirementIds: phaseFrIds,
      sprintIds: phaseSprintIds,
    };
    try {
      const res = await fetch(
        editingPhase
          ? `/api/phases/${editingPhase.id}`
          : `/api/projects/${project.id}/phases`,
        {
          method: editingPhase ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setPhaseError(
          mapApiError(
            typeof data.error === "string"
              ? data.error
              : t("errors.updateFailed"),
            t,
          ),
        );
        return;
      }
      toast.success(
        editingPhase ? t("phases.updatedToast") : t("phases.createdToast"),
      );
      setPhaseDialogOpen(false);
      router.refresh();
    } catch {
      setPhaseError(t("errors.updateFailed"));
    } finally {
      setPending(false);
    }
  }

  async function onConfirmDeletePhase() {
    if (!deletePhaseTarget) return;
    setPending(true);
    try {
      const res = await fetch(`/api/phases/${deletePhaseTarget.id}`, {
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
      toast.success(t("phases.deletedToast"));
      setDeletePhaseTarget(null);
      router.refresh();
    } catch {
      toast.error(t("errors.updateFailed"));
    } finally {
      setPending(false);
    }
  }

  // --- FR modal handlers ---
  function openCreateFr(defaultPhaseId = "") {
    setEditingFr(null);
    setFrError(null);
    setFrFuncReqId("");
    setFrPageModule("");
    setFrTitle("");
    setFrPhaseId(defaultPhaseId);
    setFrMoreOpen(false);
    setFrWorkItemType("Functional Requirement");
    setFrDescription("");
    setFrRequestById("");
    setFrRecordById(currentUserId);
    setFrAudience("");
    setFrAudienceOther("");
    setFrReach("");
    setFrEmotion("");
    setFrScreenshots([""]);
    setFrWireframes([""]);
    setFrPbiIds([]);
    setFrPbiSearch("");
    setFrDialogOpen(true);
  }

  function openEditFr(row: PlanningRequirementItem) {
    setEditingFr(row);
    setFrError(null);
    setFrFuncReqId(row.funcReqId);
    setFrPageModule(row.pageModule);
    setFrTitle(row.title);
    setFrPhaseId(row.phaseId ?? "");
    const hasExtra = Boolean(
      row.description ||
        row.requestById ||
        row.affectedAudience ||
        row.affectedReach ||
        row.affectedEmotion ||
        row.screenshotUrls.length > 0 ||
        row.wireframeUrls.length > 0,
    );
    setFrMoreOpen(hasExtra);
    setFrWorkItemType(row.workItemType);
    setFrDescription(row.description);
    setFrRequestById(row.requestById ?? "");
    setFrRecordById(row.recordById);
    setFrAudience(row.affectedAudience ?? "");
    setFrAudienceOther(row.affectedAudienceOther);
    setFrReach(row.affectedReach ?? "");
    setFrEmotion(row.affectedEmotion ?? "");
    setFrScreenshots(row.screenshotUrls.length > 0 ? row.screenshotUrls : [""]);
    setFrWireframes(row.wireframeUrls.length > 0 ? row.wireframeUrls : [""]);
    setFrPbiIds(row.backlogItems.map((b) => b.id));
    setFrPbiSearch("");
    setFrDialogOpen(true);
  }

  async function onSubmitFr(e: FormEvent) {
    e.preventDefault();
    if (frTitle.trim().length < 2) return;
    setPending(true);
    setFrError(null);
    const payload = {
      funcReqId: frFuncReqId.trim() || undefined,
      workItemType: frWorkItemType.trim() || "Functional Requirement",
      pageModule: frPageModule.trim(),
      title: frTitle.trim(),
      description: frDescription.trim(),
      requestById: frRequestById || null,
      recordById: frRecordById || undefined,
      affectedAudience: frAudience || null,
      affectedAudienceOther:
        frAudience === "OTHER" ? frAudienceOther.trim() : "",
      affectedReach: frReach || null,
      affectedEmotion: frEmotion || null,
      screenshotUrls: cleanMediaUrls(frScreenshots),
      wireframeUrls: cleanMediaUrls(frWireframes),
      phaseId: frPhaseId || null,
      backlogItemIds: frPbiIds,
    };
    try {
      const res = await fetch(
        editingFr
          ? `/api/functional-requirements/${editingFr.id}`
          : `/api/projects/${project.id}/functional-requirements`,
        {
          method: editingFr ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFrError(
          mapApiError(
            typeof data.error === "string"
              ? data.error
              : t("errors.updateFailed"),
            t,
          ),
        );
        return;
      }
      toast.success(
        editingFr ? t("requirements.updatedToast") : t("requirements.createdToast"),
      );
      setFrDialogOpen(false);
      router.refresh();
    } catch {
      setFrError(t("errors.updateFailed"));
    } finally {
      setPending(false);
    }
  }

  async function onConfirmDeleteFr() {
    if (!deleteFrTarget) return;
    setPending(true);
    try {
      const res = await fetch(
        `/api/functional-requirements/${deleteFrTarget.id}`,
        { method: "DELETE" },
      );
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
      toast.success(t("requirements.deletedToast"));
      setDeleteFrTarget(null);
      router.refresh();
    } catch {
      toast.error(t("errors.updateFailed"));
    } finally {
      setPending(false);
    }
  }

  // --- Quick Add PBI handlers ---
  function openQuickPbi(fr: {
    id: string;
    funcReqId: string;
    title: string;
    phaseName: string | null;
  }) {
    setQuickPbiFr(fr);
    setQuickPbiTitle("");
    setQuickPbiDesc("");
    setQuickPbiPoints("");
    setQuickPbiScope("");
    setQuickPbiError(null);
  }

  async function onSubmitQuickPbi(e: FormEvent) {
    e.preventDefault();
    if (!quickPbiFr || quickPbiTitle.trim().length < 3) return;
    setPending(true);
    setQuickPbiError(null);
    try {
      const res = await fetch(`/api/projects/${project.id}/backlog`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "PBI",
          title: quickPbiTitle.trim(),
          description: quickPbiDesc.trim() || undefined,
          storyPoints: quickPbiPoints ? Number(quickPbiPoints) : undefined,
          scope: quickPbiScope || undefined,
          functionalRequirementId: quickPbiFr.id,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setQuickPbiError(
          mapApiError(
            typeof data.error === "string"
              ? data.error
              : t("errors.updateFailed"),
            t,
          ),
        );
        return;
      }
      toast.success(t("planning.pbiCreatedToast"));
      setQuickPbiFr(null);
      router.refresh();
    } catch {
      setQuickPbiError(t("errors.updateFailed"));
    } finally {
      setPending(false);
    }
  }

  function renderDiffBadge(diffDays: number | null) {
    if (diffDays === null) return null;
    if (diffDays > 0) {
      return (
        <span className="inline-flex items-center gap-1 rounded-[var(--radius-chip)] bg-[color-mix(in_srgb,var(--danger)_10%,var(--panel))] px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-[var(--danger)]">
          <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
          {t("phases.diffLate", { days: diffDays })}
        </span>
      );
    }
    if (diffDays < 0) {
      return (
        <span className="inline-flex items-center rounded-[var(--radius-chip)] bg-[color-mix(in_srgb,var(--success)_10%,var(--panel))] px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-[var(--success)]">
          {t("phases.diffEarly", { days: Math.abs(diffDays) })}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center rounded-[var(--radius-chip)] bg-[var(--surface)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--muted)]">
        {t("phases.diffOnTime")}
      </span>
    );
  }

  const frHasExtraDetails = Boolean(
    editingFr &&
      (editingFr.description ||
        editingFr.requestById ||
        editingFr.affectedAudience ||
        editingFr.affectedReach ||
        editingFr.affectedEmotion ||
        editingFr.screenshotUrls.length > 0 ||
        editingFr.wireframeUrls.length > 0),
  );

  return (
    <div className="space-y-4">
      <Breadcrumbs
        items={[
          { href: `/projects/${project.id}`, label: project.key },
          { label: t("planning.title") },
        ]}
      />
      <PageHeader
        eyebrow={project.key}
        title={t("planning.title")}
        description={t("planning.subtitle")}
        actions={
          canManagePhases || canManageRequirements ? (
            <div className="flex flex-wrap items-center gap-2">
              {canManageRequirements ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => openCreateFr("")}
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  {t("requirements.newRequirement")}
                </Button>
              ) : null}
              {canManagePhases ? (
                <Button type="button" size="sm" onClick={openCreatePhase}>
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  {t("phases.newPhase")}
                </Button>
              ) : null}
            </div>
          ) : null
        }
      />

      <ProjectSubNav projectId={project.id} active="phases" />

      {/* Compact single-bar summary strip */}
      <dl className="flex flex-wrap items-center gap-x-6 gap-y-2 border-y border-[var(--border)] py-2.5 text-[13px]">
        <div className="flex items-baseline gap-1.5">
          <dd className="font-semibold tabular-nums text-[var(--ink)]">
            {summary.phases}
          </dd>
          <dt className="text-[12px] text-[var(--muted)]">
            {t("phases.summaryTotal")}
          </dt>
        </div>
        <div className="flex items-baseline gap-1.5">
          <dd className="font-semibold tabular-nums text-[var(--ink)]">
            {summary.frs}
          </dd>
          <dt className="text-[12px] text-[var(--muted)]">
            {t("planning.summaryFrs")}
          </dt>
        </div>
        <div className="flex items-baseline gap-1.5">
          <dd className="font-semibold tabular-nums text-[var(--ink)]">
            {summary.pbis}
          </dd>
          <dt className="text-[12px] text-[var(--muted)]">
            {t("planning.summaryPbis")}
          </dt>
        </div>
        <div className="flex items-baseline gap-1.5">
          <dd className="font-semibold tabular-nums text-[var(--ink)]">
            {formatPhaseHours(summary.totalMinutes)}
          </dd>
          <dt className="text-[12px] text-[var(--muted)]">
            {t("phases.summaryEffort")}
          </dt>
        </div>
        {summary.overrunCount > 0 ? (
          <div className="flex items-baseline gap-1.5">
            <dd className="font-semibold tabular-nums text-[var(--danger)]">
              {summary.overrunCount}
            </dd>
            <dt className="text-[12px] text-[var(--danger)]">
              {t("phases.summaryOverrun")}
            </dt>
          </div>
        ) : null}
      </dl>

      {/* Underline view switcher tabs */}
      <div
        role="tablist"
        aria-label={t("planning.title")}
        className="flex items-center gap-5 border-b border-[var(--border)]"
      >
        {(["hierarchy", "requirements", "timeline"] as const).map((key) => {
          const active = tab === key;
          const label =
            key === "hierarchy"
              ? t("planning.tabHierarchy")
              : key === "requirements"
                ? t("planning.tabRequirements")
                : t("planning.tabTimeline");
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => selectTab(key)}
              className={cn(
                "-mb-px border-b-2 px-0.5 py-2 text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)]",
                active
                  ? "border-[var(--primary)] font-semibold text-[var(--primary)]"
                  : "border-transparent text-[var(--muted)] hover:text-[var(--ink)]",
              )}
            >
              {label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: HIERARCHY (Phase -> FR -> PBI) */}
      {tab === "hierarchy" ? (
        phases.length === 0 && requirements.length === 0 ? (
          <EmptyState
            title={t("planning.emptyWorkspace")}
            action={
              canManagePhases ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={openCreatePhase}
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  {t("phases.newPhase")}
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="space-y-4">
            {phases.map((phase) => {
              const expanded = !collapsedPhaseIds.includes(phase.id);
              const { rollup } = phase;
              return (
                <section
                  key={phase.id}
                  className="overflow-hidden rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--panel)]"
                >
                  {/* Phase header */}
                  <div className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
                    <button
                      type="button"
                      onClick={() => togglePhaseExpand(phase.id)}
                      aria-expanded={expanded}
                      className="flex min-w-0 flex-1 items-start gap-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)]"
                    >
                      {expanded ? (
                        <ChevronDown
                          className="mt-0.5 h-4 w-4 shrink-0 text-[var(--muted)]"
                          aria-hidden="true"
                        />
                      ) : (
                        <ChevronRight
                          className="mt-0.5 h-4 w-4 shrink-0 text-[var(--muted)]"
                          aria-hidden="true"
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-[14px] leading-[1.4] font-semibold text-[var(--ink)]">
                            {phase.name}
                          </h2>
                          {renderDiffBadge(rollup.endDateDiffDays)}
                        </div>
                        {phase.description ? (
                          <p className="mt-0.5 text-[12px] leading-[1.55] text-[var(--muted)]">
                            {phase.description}
                          </p>
                        ) : null}
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12px] text-[var(--muted)] tabular-nums">
                          <span>
                            {formatDateRange(phase.startDate, phase.endDate)}
                          </span>
                          <span>
                            {rollup.frCount} FR · {rollup.pbiCount} PBI ·{" "}
                            {rollup.doneTaskCount}/{rollup.taskCount}{" "}
                            {t("phases.tasksLabel")} ·{" "}
                            {formatPhaseHours(rollup.totalMinutes)}
                          </span>
                        </div>
                      </div>
                    </button>

                    <div className="flex shrink-0 items-center gap-1">
                      {canManagePhases ? (
                        <>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 px-2 text-[12px] text-[var(--primary)] hover:bg-[var(--primary-soft)] hover:text-[var(--primary)]"
                            onClick={() => openCreateFr(phase.id)}
                          >
                            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                            {t("planning.addFrShort")}
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            aria-label={t("phases.editPhase")}
                            onClick={() => openEditPhase(phase)}
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-[var(--muted)] hover:text-[var(--danger)]"
                            aria-label={t("common.delete")}
                            onClick={() => setDeletePhaseTarget(phase)}
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </Button>
                        </>
                      ) : null}
                    </div>
                  </div>

                  {expanded ? (
                    <div className="border-t border-[var(--border)]">
                      {/* Linked Sprints strip (hybrid: derived + pinned) */}
                      {rollup.linkedSprints.length > 0 ? (
                        <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] bg-[var(--surface)]/60 px-4 py-2 text-[12px]">
                          <span className="font-medium text-[var(--muted)]">
                            {t("planning.sprintsInlineLabel")}:
                          </span>
                          {rollup.linkedSprints.map((sprint) => (
                            <HoverPrefetchLink
                              key={sprint.id}
                              href={`/sprints/${sprint.id}`}
                              className="inline-flex items-center gap-1.5 rounded-[var(--radius-chip)] border border-[var(--border)] bg-[var(--panel)] px-2 py-0.5 text-[11px] transition-colors hover:border-[var(--border-strong)]"
                            >
                              {sprint.source === "pinned" ? (
                                <Pin
                                  className="h-3 w-3 shrink-0 text-[var(--muted)]"
                                  aria-hidden="true"
                                />
                              ) : null}
                              <span className="font-medium text-[var(--ink)]">
                                {sprint.name}
                              </span>
                              <span className="text-[var(--muted)] tabular-nums">
                                {sprint.startDate} – {sprint.endDate}
                              </span>
                              {sprint.overrunDays !== null &&
                              sprint.overrunDays > 0 ? (
                                <span className="font-medium tabular-nums text-[var(--danger)]">
                                  +{sprint.overrunDays}d
                                </span>
                              ) : null}
                            </HoverPrefetchLink>
                          ))}
                        </div>
                      ) : null}

                      {/* Nested FR -> PBI rows */}
                      {phase.functionalRequirements.length === 0 ? (
                        <div className="flex items-center justify-between gap-2 px-4 py-3 text-[12px] text-[var(--muted)]">
                          <span>{t("phases.noLinkedFrs")}</span>
                          {canManageRequirements ? (
                            <button
                              type="button"
                              onClick={() => openCreateFr(phase.id)}
                              className="font-medium text-[var(--primary)] hover:underline"
                            >
                              {t("planning.addFirstFr")}
                            </button>
                          ) : null}
                        </div>
                      ) : (
                        <ul className="divide-y divide-[var(--border)]">
                          {phase.functionalRequirements.map((fr) => {
                            const fullFr = fullFrById.get(fr.id);
                            return (
                              <li key={fr.id} className="px-4 py-2.5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-[13px] leading-[1.55]">
                                    <button
                                      type="button"
                                      onClick={() => openViewFr(fr.id)}
                                      className="inline-flex min-w-0 flex-wrap items-center gap-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)] group"
                                    >
                                      <span className="font-mono text-[12px] font-semibold text-[var(--primary)] group-hover:underline">
                                        {fr.funcReqId}
                                      </span>
                                      <span className="font-medium text-[var(--ink)] group-hover:text-[var(--primary)] group-hover:underline">
                                        {fr.title}
                                      </span>
                                    </button>
                                    {fr.pageModule ? (
                                      <span className="rounded-[var(--radius-chip)] bg-[var(--surface)] px-1.5 py-0.5 text-[11px] text-[var(--muted)]">
                                        {fr.pageModule}
                                      </span>
                                    ) : null}
                                    <span className="text-[11px] text-[var(--muted)] tabular-nums">
                                      {fr.backlogItems.length} PBI
                                    </span>
                                  </div>

                                  <div className="flex shrink-0 items-center gap-1">
                                    {canCreatePbi ? (
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        className="h-7 px-2 text-[12px] text-[var(--muted)] hover:text-[var(--primary)]"
                                        onClick={() =>
                                          openQuickPbi({
                                            id: fr.id,
                                            funcReqId: fr.funcReqId,
                                            title: fr.title,
                                            phaseName: phase.name,
                                          })
                                        }
                                      >
                                        <Plus
                                          className="h-3.5 w-3.5"
                                          aria-hidden="true"
                                        />
                                        {t("planning.addPbiShort")}
                                      </Button>
                                    ) : null}
                                    {canManageRequirements && fullFr ? (
                                      <>
                                        <Button
                                          type="button"
                                          variant="ghost"
                                          size="icon"
                                          className="h-7 w-7"
                                          aria-label={t(
                                            "requirements.editRequirement",
                                          )}
                                          onClick={() => openEditFr(fullFr)}
                                        >
                                          <Pencil
                                            className="h-3.5 w-3.5"
                                            aria-hidden="true"
                                          />
                                        </Button>
                                        <Button
                                          type="button"
                                          variant="ghost"
                                          size="icon"
                                          className="h-7 w-7 text-[var(--muted)] hover:text-[var(--danger)]"
                                          aria-label={t("common.delete")}
                                          onClick={() =>
                                            setDeleteFrTarget(fullFr)
                                          }
                                        >
                                          <Trash2
                                            className="h-3.5 w-3.5"
                                            aria-hidden="true"
                                          />
                                        </Button>
                                      </>
                                    ) : null}
                                  </div>
                                </div>

                                {/* PBIs under this FR */}
                                {fr.backlogItems.length > 0 ? (
                                  <ul className="mt-1.5 ml-3 divide-y divide-[var(--border)]/60 border-l border-[var(--border)] pl-3">
                                    {fr.backlogItems.map((pbi) => {
                                      const activeTasks = pbi.tasks.filter(
                                        (tk) => tk.status !== "CANCELLED",
                                      );
                                      const doneCount = activeTasks.filter(
                                        (tk) => tk.status === "DONE",
                                      ).length;
                                      return (
                                        <li
                                          key={pbi.id}
                                          className="flex flex-wrap items-center justify-between gap-2 py-1.5 text-[12px]"
                                        >
                                          <div className="flex min-w-0 flex-1 items-center gap-2">
                                            <HoverPrefetchLink
                                              href={`/backlog/${pbi.id}`}
                                              className="shrink-0 font-mono text-[11px] font-medium text-[var(--muted)] hover:text-[var(--primary)] hover:underline"
                                            >
                                              {pbi.code}
                                            </HoverPrefetchLink>
                                            <HoverPrefetchLink
                                              href={`/backlog/${pbi.id}`}
                                              className="truncate text-[var(--ink)] hover:text-[var(--primary)] hover:underline"
                                            >
                                              {pbi.title}
                                            </HoverPrefetchLink>
                                          </div>
                                          <div className="flex shrink-0 items-center gap-2.5 text-[11px] text-[var(--muted)] tabular-nums">
                                            {pbi.sprint ? (
                                              <HoverPrefetchLink
                                                href={`/sprints/${pbi.sprint.id}`}
                                                className="hover:text-[var(--primary)] hover:underline"
                                              >
                                                {pbi.sprint.name}
                                              </HoverPrefetchLink>
                                            ) : null}
                                            {activeTasks.length > 0 ? (
                                              <span>
                                                {doneCount}/{activeTasks.length}
                                              </span>
                                            ) : null}
                                            <StatusBadge
                                              status={
                                                pbi.status as Parameters<
                                                  typeof StatusBadge
                                                >[0]["status"]
                                              }
                                              kind="issue"
                                            />
                                          </div>
                                        </li>
                                      );
                                    })}
                                  </ul>
                                ) : null}
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  ) : null}
                </section>
              );
            })}

            {/* Unassigned FRs */}
            {unassignedFrs.length > 0 ? (
              <section className="overflow-hidden rounded-[var(--radius-panel)] border border-dashed border-[var(--border-strong)] bg-[var(--panel)]">
                <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                  <button
                    type="button"
                    onClick={() => setUnassignedExpanded((v) => !v)}
                    aria-expanded={unassignedExpanded}
                    className="flex items-center gap-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)]"
                  >
                    {unassignedExpanded ? (
                      <ChevronDown
                        className="h-4 w-4 text-[var(--muted)]"
                        aria-hidden="true"
                      />
                    ) : (
                      <ChevronRight
                        className="h-4 w-4 text-[var(--muted)]"
                        aria-hidden="true"
                      />
                    )}
                    <h2 className="text-[13px] font-semibold text-[var(--muted)]">
                      {t("planning.unassignedFrs")} ({unassignedFrs.length})
                    </h2>
                  </button>
                  {canManageRequirements ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2 text-[12px] text-[var(--muted)] hover:text-[var(--primary)]"
                      onClick={() => openCreateFr("")}
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      {t("planning.addFrShort")}
                    </Button>
                  ) : null}
                </div>
                {unassignedExpanded ? (
                  <ul className="divide-y divide-[var(--border)] border-t border-[var(--border)]">
                    {unassignedFrs.map((fr) => (
                      <li key={fr.id} className="px-4 py-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-[13px] leading-[1.55]">
                            <button
                              type="button"
                              onClick={() => openViewFr(fr.id)}
                              className="inline-flex min-w-0 flex-wrap items-center gap-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)] group"
                            >
                              <span className="font-mono text-[12px] font-semibold text-[var(--primary)] group-hover:underline">
                                {fr.funcReqId}
                              </span>
                              <span className="font-medium text-[var(--ink)] group-hover:text-[var(--primary)] group-hover:underline">
                                {fr.title}
                              </span>
                            </button>
                            {fr.pageModule ? (
                              <span className="rounded-[var(--radius-chip)] bg-[var(--surface)] px-1.5 py-0.5 text-[11px] text-[var(--muted)]">
                                {fr.pageModule}
                              </span>
                            ) : null}
                            <span className="text-[11px] text-[var(--muted)] tabular-nums">
                              {fr.backlogItems.length} PBI
                            </span>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            {canCreatePbi ? (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="h-7 px-2 text-[12px] text-[var(--muted)] hover:text-[var(--primary)]"
                                onClick={() =>
                                  openQuickPbi({
                                    id: fr.id,
                                    funcReqId: fr.funcReqId,
                                    title: fr.title,
                                    phaseName: null,
                                  })
                                }
                              >
                                <Plus
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                                {t("planning.addPbiShort")}
                              </Button>
                            ) : null}
                            {canManageRequirements ? (
                              <>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7"
                                  aria-label={t("requirements.editRequirement")}
                                  onClick={() => openEditFr(fr)}
                                >
                                  <Pencil
                                    className="h-3.5 w-3.5"
                                    aria-hidden="true"
                                  />
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7 text-[var(--muted)] hover:text-[var(--danger)]"
                                  aria-label={t("common.delete")}
                                  onClick={() => setDeleteFrTarget(fr)}
                                >
                                  <Trash2
                                    className="h-3.5 w-3.5"
                                    aria-hidden="true"
                                  />
                                </Button>
                              </>
                            ) : null}
                          </div>
                        </div>
                        {fr.backlogItems.length > 0 ? (
                          <ul className="mt-1.5 ml-3 divide-y divide-[var(--border)]/60 border-l border-[var(--border)] pl-3">
                            {fr.backlogItems.map((pbi) => (
                              <li
                                key={pbi.id}
                                className="flex flex-wrap items-center justify-between gap-2 py-1.5 text-[12px]"
                              >
                                <div className="flex min-w-0 flex-1 items-center gap-2">
                                  <HoverPrefetchLink
                                    href={`/backlog/${pbi.id}`}
                                    className="shrink-0 font-mono text-[11px] font-medium text-[var(--muted)] hover:text-[var(--primary)] hover:underline"
                                  >
                                    {pbi.code}
                                  </HoverPrefetchLink>
                                  <HoverPrefetchLink
                                    href={`/backlog/${pbi.id}`}
                                    className="truncate text-[var(--ink)] hover:text-[var(--primary)] hover:underline"
                                  >
                                    {pbi.title}
                                  </HoverPrefetchLink>
                                </div>
                                <StatusBadge
                                  status={
                                    pbi.status as Parameters<
                                      typeof StatusBadge
                                    >[0]["status"]
                                  }
                                  kind="issue"
                                />
                              </li>
                            ))}
                          </ul>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </section>
            ) : null}
          </div>
        )
      ) : null}

      {/* TAB 2: REQUIREMENTS TABLE */}
      {tab === "requirements" ? (
        <div className="space-y-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
            <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
              <Select value={reqPhaseFilter} onValueChange={setReqPhaseFilter}>
                <SelectTrigger
                  aria-label={t("requirements.fieldPhase")}
                  className="h-[var(--control-h)] w-auto min-w-[130px] flex-1 bg-[var(--panel)] text-[12px] sm:h-8 sm:min-w-[140px] sm:flex-none"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">
                    {t("planning.filterAllPhases")}
                  </SelectItem>
                  <SelectItem value={UNASSIGNED}>
                    {t("planning.unassignedOption")}
                  </SelectItem>
                  {phases.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select
                value={reqLinkFilter}
                onValueChange={(v) =>
                  setReqLinkFilter(v as "all" | "linked" | "unlinked")
                }
              >
                <SelectTrigger
                  aria-label={t("requirements.colLinkedPbi")}
                  className="h-[var(--control-h)] w-auto min-w-[120px] flex-1 bg-[var(--panel)] text-[12px] sm:h-8 sm:flex-none"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">
                    {t("requirements.filterAll")}
                  </SelectItem>
                  <SelectItem value="linked">
                    {t("requirements.filterLinked")}
                  </SelectItem>
                  <SelectItem value="unlinked">
                    {t("requirements.filterUnlinked")}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            <SearchInput
              size="sm"
              value={reqSearch}
              onValueChange={setReqSearch}
              placeholder={t("requirements.searchPlaceholder")}
              aria-label={t("requirements.searchPlaceholder")}
              clearLabel={t("issues.clearSearch")}
              wrapperClassName="w-full bg-[var(--panel)] sm:w-[220px]"
            />
          </div>

          {filteredRequirements.length === 0 ? (
            <EmptyState
              title={
                requirements.length === 0
                  ? t("requirements.emptyFirst")
                  : t("requirements.empty")
              }
            />
          ) : (
            <div className="overflow-x-auto rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--panel)]">
              <table className="min-w-full text-left text-[13px]">
                <caption className="sr-only">{t("requirements.title")}</caption>
                <thead className="bg-[var(--surface)]">
                  <tr className="border-b border-[var(--border)] text-[11px] font-semibold text-[var(--muted)]">
                    <th scope="col" className="px-4 py-2.5 whitespace-nowrap">
                      {t("requirements.colId")}
                    </th>
                    <th
                      scope="col"
                      className="hidden px-3 py-2.5 whitespace-nowrap md:table-cell"
                    >
                      {t("requirements.colModule")}
                    </th>
                    <th scope="col" className="px-3 py-2.5">
                      {t("requirements.colTitle")}
                    </th>
                    <th
                      scope="col"
                      className="hidden px-3 py-2.5 whitespace-nowrap sm:table-cell"
                    >
                      {t("planning.colPhase")}
                    </th>
                    <th scope="col" className="px-3 py-2.5 whitespace-nowrap">
                      {t("requirements.colLinkedPbi")}
                    </th>
                    {canManageRequirements || canCreatePbi ? (
                      <th scope="col" className="px-4 py-2.5 text-right">
                        <span className="sr-only">{t("admin.colAction")}</span>
                      </th>
                    ) : null}
                  </tr>
                </thead>
                <tbody>
                  {filteredRequirements.map((row) => (
                    <tr
                      key={row.id}
                      className="border-b border-[var(--border)] transition-colors last:border-b-0 hover:bg-[var(--hover)]"
                    >
                      <td className="px-4 py-2.5 font-mono text-[12px] font-semibold whitespace-nowrap text-[var(--primary)]">
                        <button
                          type="button"
                          onClick={() => openViewFr(row.id)}
                          className="hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)]"
                        >
                          {row.funcReqId}
                        </button>
                      </td>
                      <td className="hidden px-3 py-2.5 text-[12px] text-[var(--muted)] md:table-cell">
                        {row.pageModule || "—"}
                      </td>
                      <td className="px-3 py-2.5 leading-[1.55] font-medium text-[var(--ink)]">
                        <button
                          type="button"
                          onClick={() => openViewFr(row.id)}
                          className="text-left hover:text-[var(--primary)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)]"
                        >
                          {row.title}
                        </button>
                      </td>
                      <td className="hidden px-3 py-2.5 text-[12px] whitespace-nowrap sm:table-cell">
                        {row.phase ? (
                          <span className="rounded-[var(--radius-chip)] bg-[var(--surface)] px-2 py-0.5 text-[11px] text-[var(--ink)]">
                            {row.phase.name}
                          </span>
                        ) : (
                          <span className="text-[var(--muted)]">—</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-wrap items-center gap-1">
                          {row.backlogItems.map((pbi) => (
                            <HoverPrefetchLink
                              key={pbi.id}
                              href={`/backlog/${pbi.id}`}
                              title={pbi.title}
                              className="inline-flex items-center gap-1 rounded-[var(--radius-chip)] bg-[var(--primary-soft)] px-2 py-0.5 font-mono text-[11px] font-medium whitespace-nowrap text-[var(--primary)] hover:underline"
                            >
                              <Link2 className="h-3 w-3" aria-hidden="true" />
                              {pbi.code}
                            </HoverPrefetchLink>
                          ))}
                          {canCreatePbi ? (
                            <button
                              type="button"
                              onClick={() =>
                                openQuickPbi({
                                  id: row.id,
                                  funcReqId: row.funcReqId,
                                  title: row.title,
                                  phaseName: row.phase?.name ?? null,
                                })
                              }
                              className="inline-flex items-center gap-0.5 rounded-[var(--radius-chip)] border border-dashed border-[var(--border-strong)] px-1.5 py-0.5 text-[11px] text-[var(--muted)] transition-colors hover:border-[var(--primary)] hover:text-[var(--primary)]"
                            >
                              <Plus className="h-3 w-3" aria-hidden="true" />
                              PBI
                            </button>
                          ) : null}
                        </div>
                      </td>
                      {canManageRequirements ? (
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7"
                              aria-label={t("requirements.editRequirement")}
                              onClick={() => openEditFr(row)}
                            >
                              <Pencil
                                className="h-3.5 w-3.5"
                                aria-hidden="true"
                              />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 text-[var(--muted)] hover:text-[var(--danger)]"
                              aria-label={t("common.delete")}
                              onClick={() => setDeleteFrTarget(row)}
                            >
                              <Trash2
                                className="h-3.5 w-3.5"
                                aria-hidden="true"
                              />
                            </Button>
                          </div>
                        </td>
                      ) : canCreatePbi ? (
                        <td className="px-4 py-2.5" />
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : null}

      {/* TAB 3: TIMELINE (GANTT) */}
      {tab === "timeline" ? (
        phases.length === 0 ? (
          <EmptyState
            title={t("phases.empty")}
            action={
              canManagePhases ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={openCreatePhase}
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  {t("phases.newPhase")}
                </Button>
              ) : undefined
            }
          />
        ) : (
          <section className="overflow-x-auto rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--panel)]">
            {!timelineBounds ? (
              <div className="p-6 text-center text-[13px] text-[var(--muted)]">
                {t("phases.timelineNoDates")}
              </div>
            ) : (
              <div className="min-w-[700px]">
                {/* Legend */}
                <div className="flex flex-wrap items-center gap-4 border-b border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-[11px] text-[var(--muted)]">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-4 rounded-[var(--radius-chip)] bg-[var(--primary)]" />
                    {t("phases.legendPlanned")}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-4 rounded-[var(--radius-chip)] bg-[var(--muted)] opacity-55" />
                    {t("phases.legendSprint")}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-4 rounded-[var(--radius-chip)] bg-[var(--danger)]" />
                    {t("phases.legendOverrun")}
                  </span>
                  {todayLeftPct !== null ? (
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-3 w-0 border-l border-dashed border-[var(--primary)]" />
                      {t("planning.legendToday")}
                    </span>
                  ) : null}
                  <span className="ml-auto font-mono text-[11px]">
                    {timelineBounds.minDate} – {timelineBounds.maxDate}
                  </span>
                </div>

                {/* Month header */}
                <div className="grid grid-cols-[10rem_minmax(0,1fr)] border-b border-[var(--border)] bg-[var(--surface)] sm:grid-cols-[15rem_minmax(0,1fr)]">
                  <div className="sticky left-0 z-10 bg-[var(--surface)] px-3 py-2 text-[11px] font-semibold text-[var(--muted)] sm:px-4">
                    {t("phases.colPhase")}
                  </div>
                  <div className="relative h-8">
                    {ticks.map((tick) => {
                      const pos = timelineBarGeometry(
                        tick.date,
                        tick.date,
                        timelineBounds,
                      );
                      return (
                        <span
                          key={tick.date}
                          style={{ left: `${pos.leftPct}%` }}
                          className="absolute top-1/2 -translate-y-1/2 border-l border-[var(--border)] pl-1.5 whitespace-nowrap text-[11px] text-[var(--muted)]"
                        >
                          {tick.label}
                        </span>
                      );
                    })}
                  </div>
                </div>

                {/* Rows with shared vertical grid & Today marker */}
                <div className="divide-y divide-[var(--border)]">
                  {phases.map((phase) => {
                    const plannedGeom =
                      phase.startDate && phase.endDate
                        ? timelineBarGeometry(
                            phase.startDate,
                            phase.endDate,
                            timelineBounds,
                          )
                        : null;
                    const endMarkerPct =
                      plannedGeom ? plannedGeom.leftPct + plannedGeom.widthPct : null;

                    return (
                      <div key={phase.id} className="py-3 pr-3 sm:pr-4">
                        <div className="grid grid-cols-[10rem_minmax(0,1fr)] items-center gap-2 sm:grid-cols-[15rem_minmax(0,1fr)] sm:gap-3">
                          <div className="sticky left-0 z-10 min-w-0 bg-[var(--panel)] pl-3 pr-2 sm:pl-4">
                            <div className="truncate text-[13px] font-semibold text-[var(--ink)]">
                              {phase.name}
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--muted)] tabular-nums">
                              <span>
                                {formatDateRange(phase.startDate, phase.endDate)}
                              </span>
                              {renderDiffBadge(phase.rollup.endDateDiffDays)}
                            </div>
                          </div>
                          <div className="relative h-7 rounded-[var(--radius-chip)] bg-[var(--surface)]/70">
                            {ticks.map((tick) => {
                              const pos = timelineBarGeometry(
                                tick.date,
                                tick.date,
                                timelineBounds,
                              );
                              return (
                                <div
                                  key={tick.date}
                                  style={{ left: `${pos.leftPct}%` }}
                                  className="pointer-events-none absolute top-0 bottom-0 border-l border-[var(--border)]/60"
                                />
                              );
                            })}
                            {todayLeftPct !== null ? (
                              <div
                                style={{ left: `${todayLeftPct}%` }}
                                className="pointer-events-none absolute top-0 bottom-0 z-10 border-l border-dashed border-[var(--primary)]/80"
                              />
                            ) : null}
                            {plannedGeom ? (
                              <div
                                style={{
                                  left: `${plannedGeom.leftPct}%`,
                                  width: `${plannedGeom.widthPct}%`,
                                }}
                                title={`${phase.name}: ${phase.startDate} – ${phase.endDate}`}
                                className="absolute top-1 bottom-1 truncate rounded-[var(--radius-chip)] bg-[var(--primary)] px-2 text-[11px] leading-5 font-medium text-[var(--primary-fg)]"
                              >
                                {phase.name}
                              </div>
                            ) : (
                              <span className="px-2 text-[11px] leading-7 text-[var(--muted)]">
                                {t("phases.noPeriodSet")}
                              </span>
                            )}
                          </div>
                        </div>

                        {phase.rollup.linkedSprints.length > 0 ? (
                          <div className="mt-1.5 space-y-1.5">
                            {phase.rollup.linkedSprints.map((sprint) => {
                              const sGeom = timelineBarGeometry(
                                sprint.startDate,
                                sprint.endDate,
                                timelineBounds,
                              );
                              const isLate =
                                phase.endDate !== null &&
                                sprint.endDate > phase.endDate;
                              const normalEnd =
                                isLate && phase.endDate
                                  ? phase.endDate
                                  : sprint.endDate;
                              const inBoundsGeom =
                                isLate &&
                                phase.endDate &&
                                sprint.startDate <= phase.endDate
                                  ? timelineBarGeometry(
                                      sprint.startDate,
                                      normalEnd,
                                      timelineBounds,
                                    )
                                  : null;

                              return (
                                <div
                                  key={sprint.id}
                                  className="grid grid-cols-[10rem_minmax(0,1fr)] items-center gap-2 sm:grid-cols-[15rem_minmax(0,1fr)] sm:gap-3"
                                >
                                  <div className="sticky left-0 z-10 min-w-0 bg-[var(--panel)] pl-5 pr-2 sm:pl-7">
                                    <div className="flex items-center gap-1">
                                      {sprint.source === "pinned" ? (
                                        <Pin
                                          className="h-3 w-3 shrink-0 text-[var(--muted)]"
                                          aria-hidden="true"
                                        />
                                      ) : null}
                                      <HoverPrefetchLink
                                        href={`/sprints/${sprint.id}`}
                                        className="truncate text-[12px] font-medium text-[var(--muted)] hover:text-[var(--primary)] hover:underline"
                                      >
                                        {sprint.name}
                                      </HoverPrefetchLink>
                                      {sprint.overrunDays !== null &&
                                      sprint.overrunDays > 0 ? (
                                        <span className="shrink-0 text-[11px] font-medium tabular-nums text-[var(--danger)]">
                                          +{sprint.overrunDays}d
                                        </span>
                                      ) : null}
                                    </div>
                                    <div className="text-[11px] text-[var(--muted)] tabular-nums">
                                      {sprint.startDate} – {sprint.endDate}
                                    </div>
                                  </div>
                                  <div className="relative h-5 rounded-[var(--radius-chip)] bg-[var(--surface)]/50">
                                    {ticks.map((tick) => {
                                      const pos = timelineBarGeometry(
                                        tick.date,
                                        tick.date,
                                        timelineBounds,
                                      );
                                      return (
                                        <div
                                          key={tick.date}
                                          style={{ left: `${pos.leftPct}%` }}
                                          className="pointer-events-none absolute top-0 bottom-0 border-l border-[var(--border)]/40"
                                        />
                                      );
                                    })}
                                    {endMarkerPct !== null ? (
                                      <div
                                        style={{ left: `${endMarkerPct}%` }}
                                        className="pointer-events-none absolute top-0 bottom-0 border-l border-[var(--border-strong)]"
                                      />
                                    ) : null}
                                    {todayLeftPct !== null ? (
                                      <div
                                        style={{ left: `${todayLeftPct}%` }}
                                        className="pointer-events-none absolute top-0 bottom-0 z-10 border-l border-dashed border-[var(--primary)]/80"
                                      />
                                    ) : null}
                                    {isLate && inBoundsGeom ? (
                                      <>
                                        <div
                                          style={{
                                            left: `${inBoundsGeom.leftPct}%`,
                                            width: `${inBoundsGeom.widthPct}%`,
                                          }}
                                          className="absolute top-0.5 bottom-0.5 rounded-l-[var(--radius-chip)] bg-[var(--muted)] opacity-45"
                                        />
                                        <div
                                          style={{
                                            left: `${inBoundsGeom.leftPct + inBoundsGeom.widthPct}%`,
                                            width: `${Math.max(
                                              1,
                                              sGeom.leftPct +
                                                sGeom.widthPct -
                                                (inBoundsGeom.leftPct +
                                                  inBoundsGeom.widthPct),
                                            )}%`,
                                          }}
                                          title={t("phases.diffLate", {
                                            days: sprint.overrunDays ?? 0,
                                          })}
                                          className="absolute top-0.5 bottom-0.5 rounded-r-[var(--radius-chip)] bg-[var(--danger)]"
                                        />
                                      </>
                                    ) : (
                                      <div
                                        style={{
                                          left: `${sGeom.leftPct}%`,
                                          width: `${sGeom.widthPct}%`,
                                        }}
                                        title={`${sprint.name}: ${sprint.startDate} – ${sprint.endDate}`}
                                        className={cn(
                                          "absolute top-0.5 bottom-0.5 rounded-[var(--radius-chip)]",
                                          isLate
                                            ? "bg-[var(--danger)]"
                                            : "bg-[var(--muted)] opacity-50",
                                        )}
                                      />
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </section>
        )
      ) : null}

      {/* MODAL 1: PHASE CREATE / EDIT */}
      {canManagePhases ? (
        <Dialog open={phaseDialogOpen} onOpenChange={setPhaseDialogOpen}>
          <DialogContent className="flex max-h-[90dvh] w-[min(42rem,calc(100vw-2rem))] flex-col overflow-hidden p-0">
            <div className="border-b border-[var(--border)] px-5 py-4">
              <DialogTitle>
                {editingPhase ? t("phases.editPhase") : t("phases.newPhase")}
              </DialogTitle>
              <DialogDescription>
                {t("phases.dialogSubtitle")}
              </DialogDescription>
            </div>
            <form
              onSubmit={onSubmitPhase}
              className="flex min-h-0 flex-1 flex-col overflow-hidden"
            >
              <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
                <div className="space-y-1.5">
                  <Label htmlFor="phase-name" required>
                    {t("phases.fieldName")}
                  </Label>
                  <Input
                    id="phase-name"
                    value={phaseName}
                    onChange={(e) => setPhaseName(e.target.value)}
                    placeholder={t("phases.namePlaceholder")}
                    required
                    minLength={2}
                    maxLength={120}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="phase-desc">
                    {t("phases.fieldDetail")}
                  </Label>
                  <Textarea
                    id="phase-desc"
                    value={phaseDesc}
                    onChange={(e) => setPhaseDesc(e.target.value)}
                    rows={2}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="phase-period">
                    {t("phases.fieldPeriod")}
                  </Label>
                  <DateRangePicker
                    id="phase-period"
                    start={phaseStart}
                    end={phaseEnd}
                    clearable
                    onChange={({ start, end }) => {
                      setPhaseStart(start);
                      setPhaseEnd(end);
                    }}
                  />
                </div>

                {/* Hybrid Sprints checklist */}
                <div className="space-y-2 border-t border-[var(--border)] pt-4">
                  <div className="flex items-center justify-between gap-2">
                    <Label>{t("planning.fieldLinkedSprints")}</Label>
                    <span className="text-[11px] text-[var(--muted)]">
                      {t("planning.linkedSprintsHint")}
                    </span>
                  </div>
                  {sprints.length === 0 ? (
                    <p className="text-[12px] text-[var(--muted)]">
                      {t("planning.noProjectSprints")}
                    </p>
                  ) : (
                    <ul className="max-h-40 divide-y divide-[var(--border)] overflow-y-auto rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--panel)]">
                      {sprints.map((sprint) => {
                        const checked = phaseSprintIds.includes(sprint.id);
                        const isDerived =
                          derivedSprintIdsForEditingPhase.has(sprint.id);
                        return (
                          <li key={sprint.id}>
                            <label className="flex cursor-pointer items-center gap-2.5 px-3 py-2 text-[12px] transition-colors hover:bg-[var(--hover)]">
                              <Checkbox
                                checked={checked}
                                onCheckedChange={() =>
                                  setPhaseSprintIds((prev) =>
                                    prev.includes(sprint.id)
                                      ? prev.filter((id) => id !== sprint.id)
                                      : [...prev, sprint.id],
                                  )
                                }
                              />
                              <span className="font-medium text-[var(--ink)]">
                                {sprint.name}
                              </span>
                              <span className="text-[11px] text-[var(--muted)] tabular-nums">
                                {sprint.startDate} – {sprint.endDate}
                              </span>
                              {isDerived ? (
                                <span className="ml-auto rounded-[var(--radius-chip)] bg-[var(--surface)] px-1.5 py-0.5 text-[10px] text-[var(--muted)]">
                                  {t("planning.viaPbiBadge")}
                                </span>
                              ) : null}
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>

                {/* Linked FRs checklist */}
                <div className="space-y-2 border-t border-[var(--border)] pt-4">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="phase-fr-search">
                      {t("phases.fieldLinkedFrs")}
                    </Label>
                    {phaseFrIds.length > 0 ? (
                      <span className="text-[11px] font-medium text-[var(--primary)]">
                        {phaseFrIds.length}
                      </span>
                    ) : null}
                  </div>
                  {requirements.length === 0 ? (
                    <p className="text-[12px] text-[var(--muted)]">
                      {t("phases.noLinkedFrs")}
                    </p>
                  ) : (
                    <div className="space-y-2">
                      <SearchInput
                        id="phase-fr-search"
                        size="sm"
                        value={phaseFrSearch}
                        onValueChange={setPhaseFrSearch}
                        placeholder={t("requirements.searchPlaceholder")}
                        aria-label={t("requirements.searchPlaceholder")}
                        clearLabel={t("issues.clearSearch")}
                      />
                      <ul className="max-h-40 divide-y divide-[var(--border)] overflow-y-auto rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--panel)]">
                        {filteredPhaseFrOptions.map((fr) => {
                          const checked = phaseFrIds.includes(fr.id);
                          const otherPhase =
                            fr.phaseId && fr.phaseId !== editingPhase?.id
                              ? phaseNameById.get(fr.phaseId)
                              : null;
                          return (
                            <li key={fr.id}>
                              <label className="flex cursor-pointer items-center gap-2.5 px-3 py-2 text-[12px] transition-colors hover:bg-[var(--hover)]">
                                <Checkbox
                                  checked={checked}
                                  onCheckedChange={() =>
                                    setPhaseFrIds((prev) =>
                                      prev.includes(fr.id)
                                        ? prev.filter((id) => id !== fr.id)
                                        : [...prev, fr.id],
                                    )
                                  }
                                />
                                <span className="font-mono text-[11px] font-semibold whitespace-nowrap text-[var(--primary)]">
                                  {fr.funcReqId}
                                </span>
                                <span className="min-w-0 flex-1 truncate text-[var(--ink)]">
                                  {fr.title}
                                </span>
                                {otherPhase ? (
                                  <span className="shrink-0 text-[10px] text-[var(--muted)]">
                                    {otherPhase}
                                  </span>
                                ) : null}
                              </label>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  )}
                </div>

                {phaseError ? (
                  <p role="alert" className="text-[13px] text-[var(--danger)]">
                    {phaseError}
                  </p>
                ) : null}
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-[var(--border)] bg-[var(--surface)] px-5 py-3">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={pending}
                  onClick={() => setPhaseDialogOpen(false)}
                >
                  {t("common.cancel")}
                </Button>
                <Button type="submit" size="sm" disabled={pending}>
                  {pending
                    ? t("common.saving")
                    : editingPhase
                      ? t("common.save")
                      : t("phases.newPhase")}
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      ) : null}

      {/* MODAL 2: SIMPLIFIED FR CREATE / EDIT */}
      {canManageRequirements ? (
        <Dialog open={frDialogOpen} onOpenChange={setFrDialogOpen}>
          <DialogContent className="flex max-h-[90dvh] w-[min(42rem,calc(100vw-2rem))] flex-col overflow-hidden p-0">
            <div className="border-b border-[var(--border)] px-5 py-4">
              <DialogTitle>
                {editingFr
                  ? t("requirements.editRequirement")
                  : t("requirements.newRequirement")}
              </DialogTitle>
              <DialogDescription>
                {t("planning.frDialogSubtitle")}
              </DialogDescription>
            </div>
            <form
              onSubmit={onSubmitFr}
              className="flex min-h-0 flex-1 flex-col overflow-hidden"
            >
              <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
                {/* 4 core fields always visible */}
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="pl-fr-id">
                      {t("requirements.fieldFuncReqId")}
                    </Label>
                    <Input
                      id="pl-fr-id"
                      value={frFuncReqId}
                      onChange={(e) => setFrFuncReqId(e.target.value)}
                      placeholder="FR-001"
                      maxLength={60}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="pl-fr-module">
                      {t("requirements.fieldPageModule")}
                    </Label>
                    <Input
                      id="pl-fr-module"
                      value={frPageModule}
                      onChange={(e) => setFrPageModule(e.target.value)}
                      placeholder="Home"
                      maxLength={160}
                    />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="pl-fr-title" required>
                    {t("requirements.fieldTitle")}
                  </Label>
                  <Input
                    id="pl-fr-title"
                    value={frTitle}
                    onChange={(e) => setFrTitle(e.target.value)}
                    required
                    minLength={2}
                    maxLength={200}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="pl-fr-phase">
                    {t("requirements.fieldPhase")}
                  </Label>
                  <Select
                    value={frPhaseId || NONE}
                    onValueChange={(v) => setFrPhaseId(v === NONE ? "" : v)}
                  >
                    <SelectTrigger id="pl-fr-phase">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>
                        {t("requirements.noneSelected")}
                      </SelectItem>
                      {phases.map((p) => (
                        <SelectItem key={p.id} value={p.id}>
                          {p.name}
                          {p.startDate && p.endDate
                            ? ` (${p.startDate} – ${p.endDate})`
                            : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* Always-visible multi-PBI picker */}
                <div className="space-y-2 border-t border-[var(--border)] pt-3">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="pl-fr-pbi-search">
                      {t("requirements.fieldLinkedPbi")}
                    </Label>
                    {frPbiIds.length > 0 ? (
                      <span className="rounded-[var(--radius-chip)] bg-[var(--primary-soft)] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--primary)]">
                        {frPbiIds.length}
                      </span>
                    ) : null}
                  </div>
                  {frPbiIds.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {frPbiIds.map((id) => {
                        const pbi = pbiById.get(id);
                        if (!pbi) return null;
                        return (
                          <span
                            key={id}
                            className="inline-flex items-center gap-1 rounded-[var(--radius-chip)] bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] text-[var(--primary)]"
                          >
                            <span className="font-mono font-semibold">
                              {pbi.code}
                            </span>
                            <span className="max-w-[12rem] truncate text-[var(--ink)]">
                              {pbi.title}
                            </span>
                            <button
                              type="button"
                              aria-label={t("common.remove")}
                              onClick={() =>
                                setFrPbiIds((prev) =>
                                  prev.filter((item) => item !== id),
                                )
                              }
                              className="rounded-full p-0.5 text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--danger)]"
                            >
                              <X className="h-3 w-3" aria-hidden="true" />
                            </button>
                          </span>
                        );
                      })}
                    </div>
                  ) : null}
                  {pbis.length === 0 ? (
                    <p className="text-[12px] text-[var(--muted)]">
                      {t("requirements.noPbi")}
                    </p>
                  ) : (
                    <div className="space-y-2">
                      <SearchInput
                        id="pl-fr-pbi-search"
                        size="sm"
                        value={frPbiSearch}
                        onValueChange={setFrPbiSearch}
                        placeholder={t("requirements.searchPbiPlaceholder")}
                        aria-label={t("requirements.searchPbiPlaceholder")}
                        clearLabel={t("issues.clearSearch")}
                      />
                      <ul className="max-h-40 divide-y divide-[var(--border)] overflow-y-auto rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--panel)]">
                        {filteredFrPbiOptions.map((pbi) => {
                          const checked = frPbiIds.includes(pbi.id);
                          const otherFr =
                            pbi.functionalRequirementId &&
                            pbi.functionalRequirementId !== editingFr?.id
                              ? frCodeById.get(pbi.functionalRequirementId)
                              : null;
                          return (
                            <li key={pbi.id}>
                              <label className="flex cursor-pointer items-center gap-2.5 px-3 py-2 text-[12px] transition-colors hover:bg-[var(--hover)]">
                                <Checkbox
                                  checked={checked}
                                  onCheckedChange={() =>
                                    setFrPbiIds((prev) =>
                                      prev.includes(pbi.id)
                                        ? prev.filter((id) => id !== pbi.id)
                                        : [...prev, pbi.id],
                                    )
                                  }
                                />
                                <span className="font-mono text-[11px] font-semibold whitespace-nowrap text-[var(--primary)]">
                                  {pbi.code}
                                </span>
                                <span className="min-w-0 flex-1 truncate text-[var(--ink)]">
                                  {pbi.title}
                                </span>
                                {otherFr ? (
                                  <span className="shrink-0 font-mono text-[10px] text-[var(--muted)]">
                                    {otherFr}
                                  </span>
                                ) : null}
                              </label>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  )}
                </div>

                {/* Collapsible More details */}
                <div className="border-t border-[var(--border)] pt-3">
                  <button
                    type="button"
                    aria-expanded={frMoreOpen}
                    onClick={() => setFrMoreOpen((v) => !v)}
                    className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--muted)] hover:text-[var(--ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)]"
                  >
                    {frMoreOpen ? (
                      <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <ChevronRight
                        className="h-3.5 w-3.5"
                        aria-hidden="true"
                      />
                    )}
                    {t("planning.moreDetails")}
                    {!frMoreOpen && frHasExtraDetails ? (
                      <span className="h-1.5 w-1.5 rounded-full bg-[var(--primary)]" />
                    ) : null}
                  </button>

                  {frMoreOpen ? (
                    <div className="mt-3 space-y-4">
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="space-y-1.5">
                          <Label htmlFor="pl-fr-type">
                            {t("requirements.fieldWorkItemType")}
                          </Label>
                          <Input
                            id="pl-fr-type"
                            value={frWorkItemType}
                            onChange={(e) => setFrWorkItemType(e.target.value)}
                            maxLength={80}
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="pl-fr-req-by">
                            {t("requirements.fieldRequestBy")}
                          </Label>
                          <Select
                            value={frRequestById || NONE}
                            onValueChange={(v) =>
                              setFrRequestById(v === NONE ? "" : v)
                            }
                          >
                            <SelectTrigger id="pl-fr-req-by">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value={NONE}>
                                {t("requirements.noneSelected")}
                              </SelectItem>
                              {users.map((u) => (
                                <SelectItem key={u.id} value={u.id}>
                                  {u.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="pl-fr-desc">
                          {t("requirements.fieldDescription")}
                        </Label>
                        <Textarea
                          id="pl-fr-desc"
                          value={frDescription}
                          onChange={(e) => setFrDescription(e.target.value)}
                          rows={3}
                        />
                      </div>

                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="space-y-1.5">
                          <Label htmlFor="pl-fr-rec-by">
                            {t("requirements.fieldRecordBy")}
                          </Label>
                          <Select
                            value={frRecordById}
                            onValueChange={setFrRecordById}
                          >
                            <SelectTrigger id="pl-fr-rec-by">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {users.map((u) => (
                                <SelectItem key={u.id} value={u.id}>
                                  {u.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="pl-fr-audience">
                            {t("tickets.fields.affectedAudience")}
                          </Label>
                          <Select
                            value={frAudience || NONE}
                            onValueChange={(v) =>
                              setFrAudience(v === NONE ? "" : v)
                            }
                          >
                            <SelectTrigger id="pl-fr-audience">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value={NONE}>
                                {t("requirements.noneSelected")}
                              </SelectItem>
                              {AUDIENCE_VALUES.map((v) => (
                                <SelectItem key={v} value={v}>
                                  {t(`tickets.affectedAudience.${v}_label`)}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="pl-fr-reach">
                            {t("tickets.fields.affectedReach")}
                          </Label>
                          <Select
                            value={frReach || NONE}
                            onValueChange={(v) =>
                              setFrReach(v === NONE ? "" : v)
                            }
                          >
                            <SelectTrigger id="pl-fr-reach">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value={NONE}>
                                {t("requirements.noneSelected")}
                              </SelectItem>
                              {REACH_VALUES.map((v) => (
                                <SelectItem key={v} value={v}>
                                  {t(`tickets.affectedReach.${v}_label`)}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="pl-fr-emotion">
                            {t("tickets.fields.affectedEmotion")}
                          </Label>
                          <Select
                            value={frEmotion || NONE}
                            onValueChange={(v) =>
                              setFrEmotion(v === NONE ? "" : v)
                            }
                          >
                            <SelectTrigger id="pl-fr-emotion">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value={NONE}>
                                {t("requirements.noneSelected")}
                              </SelectItem>
                              {EMOTION_VALUES.map((v) => (
                                <SelectItem key={v} value={v}>
                                  {t(`tickets.affectedEmotion.${v}_label`)}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        {frAudience === "OTHER" ? (
                          <div className="space-y-1.5 sm:col-span-2">
                            <Label htmlFor="pl-fr-audience-other">
                              {t("tickets.fields.affectedAudienceOther")}
                            </Label>
                            <Input
                              id="pl-fr-audience-other"
                              value={frAudienceOther}
                              onChange={(e) =>
                                setFrAudienceOther(e.target.value)
                              }
                              maxLength={200}
                            />
                          </div>
                        ) : null}
                      </div>

                      <MediaUrlsField
                        urls={frScreenshots}
                        onChange={setFrScreenshots}
                        label={t("requirements.fieldScreenshots")}
                        showPolicyHints={false}
                      />
                      <MediaUrlsField
                        urls={frWireframes}
                        onChange={setFrWireframes}
                        label={t("requirements.fieldWireframes")}
                        showPolicyHints={false}
                      />
                    </div>
                  ) : null}
                </div>

                {frError ? (
                  <p role="alert" className="text-[13px] text-[var(--danger)]">
                    {frError}
                  </p>
                ) : null}
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-[var(--border)] bg-[var(--surface)] px-5 py-3">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={pending}
                  onClick={() => setFrDialogOpen(false)}
                >
                  {t("common.cancel")}
                </Button>
                <Button type="submit" size="sm" disabled={pending}>
                  {pending
                    ? t("common.saving")
                    : editingFr
                      ? t("common.save")
                      : t("requirements.newRequirement")}
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      ) : null}

      {/* MODAL 3: QUICK ADD PBI UNDER FR */}
      {canCreatePbi ? (
        <Dialog
          open={Boolean(quickPbiFr)}
          onOpenChange={(open) => {
            if (!open) setQuickPbiFr(null);
          }}
        >
          <DialogContent className="flex max-h-[90dvh] w-[min(34rem,calc(100vw-2rem))] flex-col overflow-hidden p-0">
            <div className="border-b border-[var(--border)] px-5 py-4">
              <DialogTitle>{t("planning.quickPbiTitle")}</DialogTitle>
              <DialogDescription>
                {quickPbiFr ? (
                  <span className="inline-flex flex-wrap items-center gap-1.5">
                    {quickPbiFr.phaseName ? (
                      <span>{quickPbiFr.phaseName} ›</span>
                    ) : null}
                    <span className="font-mono font-semibold text-[var(--primary)]">
                      {quickPbiFr.funcReqId}
                    </span>
                    <span>{quickPbiFr.title}</span>
                  </span>
                ) : null}
              </DialogDescription>
            </div>
            <form onSubmit={onSubmitQuickPbi} className="space-y-4 px-5 py-4">
              <div className="space-y-1.5">
                <Label htmlFor="qpbi-title" required>
                  {t("backlog.fieldTitle")}
                </Label>
                <Input
                  id="qpbi-title"
                  value={quickPbiTitle}
                  onChange={(e) => setQuickPbiTitle(e.target.value)}
                  required
                  minLength={3}
                  maxLength={160}
                  autoFocus
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="qpbi-desc">
                  {t("backlog.fieldDescription")}
                </Label>
                <Textarea
                  id="qpbi-desc"
                  value={quickPbiDesc}
                  onChange={(e) => setQuickPbiDesc(e.target.value)}
                  rows={2}
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>{t("tickets.storyPoints")}</Label>
                  <StoryPointPicker
                    value={quickPbiPoints}
                    onChange={setQuickPbiPoints}
                    values={STORY_POINT_VALUES.slice(0, 6)}
                    compact
                    aria-label={t("tickets.storyPoints")}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="qpbi-scope">{t("issues.colScope")}</Label>
                  <Select
                    value={quickPbiScope || NONE}
                    onValueChange={(v) =>
                      setQuickPbiScope(v === NONE ? "" : (v as AppIssueScope))
                    }
                  >
                    <SelectTrigger id="qpbi-scope" className="h-8 text-[12px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>
                        {t("backlog.noScope")}
                      </SelectItem>
                      {localizedIssueScopes(t).map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {quickPbiError ? (
                <p role="alert" className="text-[13px] text-[var(--danger)]">
                  {quickPbiError}
                </p>
              ) : null}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-3">
                {quickPbiFr ? (
                  <HoverPrefetchLink
                    href={`/projects/${project.id}/backlog/new?fr=${quickPbiFr.id}`}
                    className="inline-flex items-center gap-1 text-[12px] text-[var(--muted)] hover:text-[var(--primary)] hover:underline"
                  >
                    {t("planning.openFullPbiForm")}
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </HoverPrefetchLink>
                ) : (
                  <span />
                )}
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={pending}
                    onClick={() => setQuickPbiFr(null)}
                  >
                    {t("common.cancel")}
                  </Button>
                  <Button type="submit" size="sm" disabled={pending}>
                    {pending ? t("common.creating") : t("planning.createPbi")}
                  </Button>
                </div>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      ) : null}

      {/* MODAL 4: FR DETAIL DIALOG (all roles) */}
      <Dialog
        open={Boolean(viewingFr)}
        onOpenChange={(open) => {
          if (!open) closeViewFr();
        }}
      >
        <DialogContent className="flex max-h-[90dvh] w-[min(42rem,calc(100vw-2rem))] flex-col overflow-hidden p-0">
          {viewingFr ? (
            <>
              <div className="border-b border-[var(--border)] px-5 py-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-[var(--radius-chip)] bg-[var(--primary-soft)] px-2 py-0.5 font-mono text-[12px] font-semibold text-[var(--primary)]">
                    {viewingFr.funcReqId}
                  </span>
                  {viewingFr.phase ? (
                    <span className="rounded-[var(--radius-chip)] bg-[var(--surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--ink)]">
                      {viewingFr.phase.name}
                    </span>
                  ) : null}
                  {viewingFr.pageModule ? (
                    <span className="rounded-[var(--radius-chip)] bg-[var(--surface)] px-2 py-0.5 text-[11px] text-[var(--muted)]">
                      {viewingFr.pageModule}
                    </span>
                  ) : null}
                  <span className="text-[11px] text-[var(--muted)]">
                    {viewingFr.workItemType}
                  </span>
                </div>
                <DialogTitle className="mt-2 text-[16px] leading-[1.4]">
                  {viewingFr.title}
                </DialogTitle>
                <DialogDescription className="sr-only">
                  {t("planning.viewFrDetails")}
                </DialogDescription>
              </div>

              <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
                {/* Description */}
                <div className="space-y-1.5">
                  <h3 className="text-[11px] font-semibold text-[var(--muted)]">
                    {t("requirements.fieldDescription")}
                  </h3>
                  {viewingFr.description ? (
                    <p className="whitespace-pre-wrap text-[13px] leading-[1.6] text-[var(--ink)] [overflow-wrap:anywhere]">
                      {viewingFr.description}
                    </p>
                  ) : (
                    <p className="text-[13px] text-[var(--muted)]">
                      {t("planning.noDescription")}
                    </p>
                  )}
                </div>

                {/* Metadata */}
                <dl className="grid gap-3 border-t border-[var(--border)] pt-4 text-[12px] sm:grid-cols-3">
                  <div>
                    <dt className="text-[var(--muted)]">
                      {t("requirements.fieldRequestBy")}
                    </dt>
                    <dd className="mt-0.5 font-medium text-[var(--ink)]">
                      {viewingFr.requestBy?.name ?? "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--muted)]">
                      {t("requirements.fieldRecordBy")}
                    </dt>
                    <dd className="mt-0.5 font-medium text-[var(--ink)]">
                      {viewingFr.recordBy.name}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--muted)]">
                      {t("requirements.colCreated")}
                    </dt>
                    <dd className="mt-0.5 font-medium tabular-nums text-[var(--ink)]">
                      {viewingFr.createdAt.slice(0, 10)}
                    </dd>
                  </div>
                  {viewingFr.affectedAudience ? (
                    <div>
                      <dt className="text-[var(--muted)]">
                        {t("tickets.fields.affectedAudience")}
                      </dt>
                      <dd className="mt-0.5 font-medium text-[var(--ink)]">
                        {t(
                          `tickets.affectedAudience.${viewingFr.affectedAudience}_label`,
                        )}
                        {viewingFr.affectedAudience === "OTHER" &&
                        viewingFr.affectedAudienceOther
                          ? ` (${viewingFr.affectedAudienceOther})`
                          : ""}
                      </dd>
                    </div>
                  ) : null}
                  {viewingFr.affectedReach ? (
                    <div>
                      <dt className="text-[var(--muted)]">
                        {t("tickets.fields.affectedReach")}
                      </dt>
                      <dd className="mt-0.5 font-medium text-[var(--ink)]">
                        {t(
                          `tickets.affectedReach.${viewingFr.affectedReach}_label`,
                        )}
                      </dd>
                    </div>
                  ) : null}
                  {viewingFr.affectedEmotion ? (
                    <div>
                      <dt className="text-[var(--muted)]">
                        {t("tickets.fields.affectedEmotion")}
                      </dt>
                      <dd className="mt-0.5 font-medium text-[var(--ink)]">
                        {t(
                          `tickets.affectedEmotion.${viewingFr.affectedEmotion}_label`,
                        )}
                      </dd>
                    </div>
                  ) : null}
                </dl>

                {/* Media links */}
                {viewingFr.screenshotUrls.length > 0 ||
                viewingFr.wireframeUrls.length > 0 ? (
                  <div className="grid gap-4 border-t border-[var(--border)] pt-4 sm:grid-cols-2">
                    {viewingFr.screenshotUrls.length > 0 ? (
                      <div className="space-y-1.5">
                        <h3 className="text-[11px] font-semibold text-[var(--muted)]">
                          {t("requirements.fieldScreenshots")}
                        </h3>
                        <ul className="space-y-1 text-[12px]">
                          {viewingFr.screenshotUrls.map((url) => (
                            <li key={url}>
                              <a
                                href={url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 break-all text-[var(--primary)] hover:underline"
                              >
                                {url}
                                <ExternalLink
                                  className="h-3 w-3 shrink-0"
                                  aria-hidden="true"
                                />
                              </a>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                    {viewingFr.wireframeUrls.length > 0 ? (
                      <div className="space-y-1.5">
                        <h3 className="text-[11px] font-semibold text-[var(--muted)]">
                          {t("requirements.fieldWireframes")}
                        </h3>
                        <ul className="space-y-1 text-[12px]">
                          {viewingFr.wireframeUrls.map((url) => (
                            <li key={url}>
                              <a
                                href={url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 break-all text-[var(--primary)] hover:underline"
                              >
                                {url}
                                <ExternalLink
                                  className="h-3 w-3 shrink-0"
                                  aria-hidden="true"
                                />
                              </a>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {/* Linked PBIs */}
                <div className="space-y-2 border-t border-[var(--border)] pt-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-[12px] font-semibold text-[var(--ink)]">
                      {t("requirements.fieldLinkedPbi")} (
                      {viewingFr.backlogItems.length})
                    </h3>
                    {canCreatePbi ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-7 px-2 text-[12px] text-[var(--primary)] hover:bg-[var(--primary-soft)] hover:text-[var(--primary)]"
                        onClick={() => {
                          const target = viewingFr;
                          closeViewFr();
                          openQuickPbi({
                            id: target.id,
                            funcReqId: target.funcReqId,
                            title: target.title,
                            phaseName: target.phase?.name ?? null,
                          });
                        }}
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        {t("planning.addPbiShort")}
                      </Button>
                    ) : null}
                  </div>
                  {viewingFr.backlogItems.length === 0 ? (
                    <p className="text-[12px] text-[var(--muted)]">
                      {t("requirements.noPbi")}
                    </p>
                  ) : (
                    <ul className="divide-y divide-[var(--border)] rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--panel)]">
                      {viewingFr.backlogItems.map((pbi) => (
                        <li
                          key={pbi.id}
                          className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[12px]"
                        >
                          <HoverPrefetchLink
                            href={`/backlog/${pbi.id}`}
                            className="flex min-w-0 flex-1 items-center gap-2 hover:text-[var(--primary)] hover:underline"
                          >
                            <span className="shrink-0 font-mono font-semibold text-[var(--primary)]">
                              {pbi.code}
                            </span>
                            <span className="truncate text-[var(--ink)]">
                              {pbi.title}
                            </span>
                          </HoverPrefetchLink>
                          <StatusBadge
                            status={
                              pbi.status as Parameters<
                                typeof StatusBadge
                              >[0]["status"]
                            }
                            kind="issue"
                          />
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-[var(--border)] bg-[var(--surface)] px-5 py-3">
                {canManageRequirements ? (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      const target = viewingFr;
                      closeViewFr();
                      openEditFr(target);
                    }}
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    {t("requirements.editRequirement")}
                  </Button>
                ) : null}
                <Button type="button" size="sm" onClick={closeViewFr}>
                  {t("common.close")}
                </Button>
              </div>
            </>
          ) : null}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deletePhaseTarget)}
        title={t("phases.deleteTitle")}
        description={t("phases.deleteBody", {
          name: deletePhaseTarget?.name ?? "",
        })}
        confirmLabel={t("common.delete")}
        cancelLabel={t("common.cancel")}
        danger
        pending={pending}
        onOpenChange={(open) => {
          if (!open) setDeletePhaseTarget(null);
        }}
        onConfirm={onConfirmDeletePhase}
      />

      <ConfirmDialog
        open={Boolean(deleteFrTarget)}
        title={t("requirements.deleteTitle")}
        description={t("requirements.deleteBody", {
          id: deleteFrTarget?.funcReqId ?? "",
          title: deleteFrTarget?.title ?? "",
        })}
        confirmLabel={t("common.delete")}
        cancelLabel={t("common.cancel")}
        danger
        pending={pending}
        onOpenChange={(open) => {
          if (!open) setDeleteFrTarget(null);
        }}
        onConfirm={onConfirmDeleteFr}
      />
    </div>
  );
}
