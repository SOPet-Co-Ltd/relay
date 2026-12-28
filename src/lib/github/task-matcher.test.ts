import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildBranchName,
  deriveAutomationTransition,
  extractTaskCodes,
  parseGitHubPrUrl,
} from "./task-matcher";

describe("extractTaskCodes", () => {
  it("extracts and normalizes sprint and backlog task codes", () => {
    assert.deepEqual(
      extractTaskCodes(
        "feat/sp39-task-001-auth fixes SP39-TASK-001 and bl-task-042",
      ),
      ["SP39-Task-001", "BL-Task-042"],
    );
  });

  it("returns empty array when no codes match", () => {
    assert.deepEqual(extractTaskCodes("docs: update README"), []);
  });
});

describe("buildBranchName", () => {
  it("uses feat/ for PBI and fix/ for BUG", () => {
    assert.equal(
      buildBranchName("{type}/{code}-{slug}", {
        code: "SP39-Task-001",
        title: "Add GitHub App Sync!",
        backlogKind: "PBI",
      }),
      "feat/SP39-Task-001-add-github-app-sync",
    );
    assert.equal(
      buildBranchName("{type}/{code}-{slug}", {
        code: "SP39-Task-002",
        title: "Fix login crash",
        backlogKind: "BUG",
      }),
      "fix/SP39-Task-002-fix-login-crash",
    );
  });
});

describe("parseGitHubPrUrl", () => {
  it("parses standard GitHub PR URLs", () => {
    assert.deepEqual(
      parseGitHubPrUrl("https://github.com/acme/web-app/pull/42/files"),
      { owner: "acme", repo: "web-app", prNumber: 42 },
    );
    assert.equal(parseGitHubPrUrl("https://gitlab.com/acme/web/-/merge_requests/1"), null);
  });
});

describe("deriveAutomationTransition", () => {
  const allOn = {
    autoMoveOnBranch: true,
    autoMoveOnPrOpen: true,
    autoMoveOnPrMerge: true,
  };

  it("moves TODO to IN_PROGRESS on branch create or PR open", () => {
    assert.equal(
      deriveAutomationTransition({
        event: "branch_created",
        currentStatus: "TODO",
        remainingOpenPrCount: 0,
        ...allOn,
      }),
      "IN_PROGRESS",
    );
    assert.equal(
      deriveAutomationTransition({
        event: "pr_opened",
        currentStatus: "TODO",
        remainingOpenPrCount: 1,
        ...allOn,
      }),
      "IN_PROGRESS",
    );
    assert.equal(
      deriveAutomationTransition({
        event: "pr_opened",
        currentStatus: "IN_QA",
        remainingOpenPrCount: 1,
        ...allOn,
      }),
      null,
    );
  });

  it("moves IN_PROGRESS to DEPLOY_UAT_PENDING only when last PR merges", () => {
    assert.equal(
      deriveAutomationTransition({
        event: "pr_merged",
        currentStatus: "IN_PROGRESS",
        remainingOpenPrCount: 1,
        ...allOn,
      }),
      null,
    );
    assert.equal(
      deriveAutomationTransition({
        event: "pr_merged",
        currentStatus: "IN_PROGRESS",
        remainingOpenPrCount: 0,
        ...allOn,
      }),
      "DEPLOY_UAT_PENDING",
    );
    assert.equal(
      deriveAutomationTransition({
        event: "pr_merged",
        currentStatus: "IN_PROGRESS",
        remainingOpenPrCount: 0,
        ...allOn,
        autoMoveOnPrMerge: false,
      }),
      null,
    );
  });
});
