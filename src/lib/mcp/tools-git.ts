import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import {
  createOrLinkTaskPr,
  createTaskBranch,
  listProjectRepositories,
  listTaskGitLinks,
  syncTaskGitLinks,
} from "@/lib/services/github";
import { getDefaultProject } from "@/lib/workspace";
import { getMcpUser, runTool } from "./helpers";

export function registerGitTools(server: McpServer) {
  server.registerTool(
    "list_project_repositories",
    {
      title: "List project Git repositories",
      description:
        "List GitHub repositories linked to a Relay project. Defaults to the workspace default project.",
      inputSchema: z.object({
        projectId: z.string().optional(),
      }),
    },
    async (args, extra) =>
      runTool(async () => {
        getMcpUser(extra);
        const projectId = args.projectId ?? (await getDefaultProject()).id;
        return listProjectRepositories(projectId);
      }),
  );

  server.registerTool(
    "get_task_git_links",
    {
      title: "Get task Git links",
      description:
        "List branches, pull requests, review states, and CI check statuses linked to a Relay task.",
      inputSchema: z.object({
        taskId: z.string().min(1),
      }),
    },
    async (args, extra) =>
      runTool(async () => {
        getMcpUser(extra);
        return listTaskGitLinks(args.taskId);
      }),
  );

  server.registerTool(
    "create_task_branch",
    {
      title: "Create GitHub branch for task",
      description:
        "Create a branch on GitHub for a Relay task using the repository's branch template (or a custom branch name) and link it to the task.",
      inputSchema: z.object({
        taskId: z.string().min(1),
        repositoryId: z.string().min(1),
        branchName: z.string().trim().min(1).max(200).optional(),
        baseBranch: z.string().trim().min(1).max(120).optional(),
      }),
    },
    async (args, extra) =>
      runTool(async () => {
        const user = getMcpUser(extra);
        return createTaskBranch(user, args.taskId, {
          repositoryId: args.repositoryId,
          branchName: args.branchName,
          baseBranch: args.baseBranch,
        });
      }),
  );

  server.registerTool(
    "create_task_pr",
    {
      title: "Open or link GitHub pull request for task",
      description:
        "Open a new pull request on GitHub for a task branch or link an existing GitHub PR URL.",
      inputSchema: z.object({
        taskId: z.string().min(1),
        mode: z.enum(["create", "link"]),
        repositoryId: z.string().min(1).optional(),
        headBranch: z.string().trim().min(1).max(200).optional(),
        baseBranch: z.string().trim().min(1).max(120).optional(),
        title: z.string().trim().min(1).max(256).optional(),
        body: z.string().trim().max(16000).optional(),
        draft: z.boolean().optional(),
        prUrl: z.string().trim().min(1).max(500).optional(),
        prNumber: z.number().int().positive().optional(),
      }),
    },
    async (args, extra) =>
      runTool(async () => {
        const user = getMcpUser(extra);
        if (args.mode === "create") {
          if (!args.repositoryId || !args.headBranch) {
            throw new Error(
              "repositoryId and headBranch are required when mode is 'create'",
            );
          }
          return createOrLinkTaskPr(user, args.taskId, {
            mode: "create",
            repositoryId: args.repositoryId,
            headBranch: args.headBranch,
            baseBranch: args.baseBranch,
            title: args.title,
            body: args.body,
            draft: args.draft,
          });
        }
        return createOrLinkTaskPr(user, args.taskId, {
          mode: "link",
          repositoryId: args.repositoryId,
          prUrl: args.prUrl,
          prNumber: args.prNumber,
        });
      }),
  );

  server.registerTool(
    "sync_task_git_status",
    {
      title: "Sync task Git/PR/CI status",
      description:
        "Refresh PR state, review state, and CI check status from GitHub for all links on a task and run merge automation if applicable.",
      inputSchema: z.object({
        taskId: z.string().min(1),
      }),
    },
    async (args, extra) =>
      runTool(async () => {
        const user = getMcpUser(extra);
        return syncTaskGitLinks(user, args.taskId);
      }),
  );
}
