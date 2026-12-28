import type { ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { LocaleProvider } from "@/i18n/locale-provider";
import en from "@/i18n/messages/en";
import type { ProjectRepositoryView } from "@/lib/services/github";
import { TaskGitPanel } from "./task-git-panel";
import type { TaskGitLinkView } from "./task-types";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

function renderWithLocale(node: ReactNode) {
  return render(
    <LocaleProvider initialLocale="en" initialMessages={en}>
      {node}
    </LocaleProvider>,
  );
}

const sampleRepo: ProjectRepositoryView = {
  id: "repo_1",
  projectId: "proj_1",
  connectionId: "conn_1",
  owner: "acme",
  name: "web-app",
  fullName: "acme/web-app",
  defaultBranch: "main",
  branchTemplate: "{type}/{code}-{slug}",
  isDefault: true,
  autoMoveOnBranch: true,
  autoMoveOnPrOpen: true,
  autoMoveOnPrMerge: true,
  autoLinkPrs: true,
  createdAt: "2026-12-28T00:00:00.000Z",
  updatedAt: "2026-12-28T00:00:00.000Z",
};

const baseProps = {
  taskId: "task_1",
  taskCode: "SP39-Task-001",
  taskTitle: "Add GitHub sync",
  backlogCode: "PBI-001",
  backlogTitle: "GitHub integration",
  backlogKind: "PBI" as const,
  repositories: [sampleRepo],
  canManageGit: true,
  canSyncGit: true,
};

function makeLink(overrides: Partial<TaskGitLinkView> = {}): TaskGitLinkView {
  return {
    id: "link_1",
    taskId: "task_1",
    repositoryId: "repo_1",
    branchName: "feat/SP39-Task-001-github-integration",
    baseBranch: "main",
    branchUrl: "https://github.com/acme/web-app/tree/feat/SP39-Task-001-github-integration",
    branchDeleted: false,
    prNumber: null,
    prTitle: null,
    prUrl: null,
    prState: "NONE",
    reviewState: "NONE",
    ciState: "NONE",
    ciSummary: "",
    headSha: "abc123",
    mergedAt: null,
    mergedBy: null,
    lastSyncedAt: "2026-12-28T00:00:00.000Z",
    createdAt: "2026-12-28T00:00:00.000Z",
    updatedAt: "2026-12-28T00:00:00.000Z",
    repository: {
      id: "repo_1",
      owner: "acme",
      name: "web-app",
      fullName: "acme/web-app",
      defaultBranch: "main",
    },
    ...overrides,
  };
}

describe("TaskGitPanel", () => {
  it("shows empty state with action buttons when repos are linked", () => {
    renderWithLocale(<TaskGitPanel {...baseProps} initialLinks={[]} />);
    expect(screen.getByText("No branches or pull requests linked yet.")).toBeTruthy();
    expect(screen.getByRole("button", { name: /create branch/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /open pr/i })).toBeTruthy();
  });

  it("renders branch-only link", () => {
    renderWithLocale(<TaskGitPanel {...baseProps} initialLinks={[makeLink()]} />);
    expect(screen.getByText("feat/SP39-Task-001-github-integration")).toBeTruthy();
    expect(screen.getByText("web-app")).toBeTruthy();
  });

  it("renders open PR with review and CI status pills", () => {
    renderWithLocale(
      <TaskGitPanel
        {...baseProps}
        initialLinks={[
          makeLink({
            prNumber: 42,
            prTitle: "Add GitHub App sync",
            prUrl: "https://github.com/acme/web-app/pull/42",
            prState: "OPEN",
            reviewState: "APPROVED",
            ciState: "FAILURE",
            ciSummary: "1/3 failing",
          }),
        ]}
      />,
    );
    expect(screen.getByText("#42")).toBeTruthy();
    expect(screen.getByText("Open")).toBeTruthy();
    expect(screen.getByText("Approved")).toBeTruthy();
    expect(screen.getByText("1/3 failing")).toBeTruthy();
  });

  it("renders merged PR state", () => {
    renderWithLocale(
      <TaskGitPanel
        {...baseProps}
        initialLinks={[
          makeLink({
            prNumber: 99,
            prTitle: "Merged PR",
            prUrl: "https://github.com/acme/web-app/pull/99",
            prState: "MERGED",
          }),
        ]}
      />,
    );
    expect(screen.getByText("#99")).toBeTruthy();
    expect(screen.getByText("Merged")).toBeTruthy();
  });
});
