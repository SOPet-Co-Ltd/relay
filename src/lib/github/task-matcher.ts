import type { TaskStatus } from "@/lib/pull-task";

const TASK_CODE_RE = /\b(SP\d+)-task-(\d+)\b|\b(BL)-task-(\d+)\b/gi;

/**
 * Extract unique Relay task codes (e.g. SP39-Task-001, BL-Task-001)
 * normalized to canonical casing while preserving original digit padding.
 */
export function extractTaskCodes(text: string): string[] {
  if (!text) return [];
  const seen = new Set<string>();
  const results: string[] = [];
  TASK_CODE_RE.lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = TASK_CODE_RE.exec(text)) !== null) {
    const code = match[1]
      ? `${match[1].toUpperCase()}-Task-${match[2]}`
      : `BL-Task-${match[4]}`;
    if (!seen.has(code)) {
      seen.add(code);
      results.push(code);
    }
  }
  return results;
}

export function slugifyBranchSegment(text: string, maxLen = 40): string {
  const cleaned = text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!cleaned) return "work";
  return cleaned.slice(0, maxLen).replace(/-+$/g, "") || "work";
}

function sanitizeBranchRef(name: string): string {
  return name
    .trim()
    .replace(/\s+/g, "-")
    .replace(/[~^:?*[\]\\]+/g, "-")
    .replace(/\.{2,}/g, ".")
    .replace(/\/+/g, "/")
    .replace(/^\/+|\/+$/g, "")
    .replace(/\.lock$/i, "")
    .replace(/^-+|-+$/g, "");
}

export function buildBranchName(
  template: string,
  input: {
    code: string;
    title: string;
    backlogKind?: "PBI" | "BUG" | string | null;
  },
): string {
  const type = input.backlogKind === "BUG" ? "fix" : "feat";
  const slug = slugifyBranchSegment(input.title);
  const raw = (template?.trim() || "{type}/{code}-{slug}")
    .replaceAll("{type}", type)
    .replaceAll("{code}", input.code.trim())
    .replaceAll("{slug}", slug);
  return sanitizeBranchRef(raw) || `${type}/${input.code.trim()}`;
}

export function parseGitHubPrUrl(
  url: string,
): { owner: string; repo: string; prNumber: number } | null {
  const match =
    /^https?:\/\/(?:www\.)?github\.com\/([^/\s]+)\/([^/\s]+)\/pull\/(\d+)(?:[/?#].*)?$/i.exec(
      url.trim(),
    );
  if (!match) return null;
  const prNumber = Number(match[3]);
  if (!Number.isInteger(prNumber) || prNumber < 1) return null;
  return {
    owner: match[1],
    repo: match[2].replace(/\.git$/i, ""),
    prNumber,
  };
}

export type GitAutomationEvent = "branch_created" | "pr_opened" | "pr_merged";

export function deriveAutomationTransition(input: {
  event: GitAutomationEvent;
  currentStatus: TaskStatus;
  remainingOpenPrCount: number;
  autoMoveOnBranch: boolean;
  autoMoveOnPrOpen: boolean;
  autoMoveOnPrMerge: boolean;
}): TaskStatus | null {
  if (input.event === "branch_created") {
    return input.autoMoveOnBranch && input.currentStatus === "TODO"
      ? "IN_PROGRESS"
      : null;
  }
  if (input.event === "pr_opened") {
    return input.autoMoveOnPrOpen && input.currentStatus === "TODO"
      ? "IN_PROGRESS"
      : null;
  }
  if (input.event === "pr_merged") {
    if (!input.autoMoveOnPrMerge) return null;
    if (input.remainingOpenPrCount > 0) return null;
    if (
      input.currentStatus === "TODO" ||
      input.currentStatus === "IN_PROGRESS"
    ) {
      return "DEPLOY_UAT_PENDING";
    }
    return null;
  }
  return null;
}
