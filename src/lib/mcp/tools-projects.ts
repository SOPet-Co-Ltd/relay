import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { IAM_PERMISSIONS } from "@/lib/iam";
import { PROJECT_ROLE_VALUES, PROJECT_SECTIONS } from "@/lib/project-access";
import {
  archiveProject,
  createProject,
  getProjectAccess,
  getProjectSummary,
  listProjectMembers,
  listProjectsWithCounts,
  setProjectMembers,
  updateProject,
} from "@/lib/services/projects";
import {
  assignReleaseWork,
  createRelease,
  getRelease,
  listProjectReleases,
  parseReleaseStatusFilter,
  unassignReleaseWork,
  updateRelease,
} from "@/lib/services/releases";
import {
  assignBacklogItems,
  closeSprint,
  createSprint,
  getSprint,
  listProjectSprints,
  saveSprintCadence,
  startSprint,
  unassignBacklogItems,
  updateSprint,
} from "@/lib/services/sprints";
import {
  projectCreateSchema,
  projectUpdateSchema,
  releaseAssignSchema,
  releaseCreateSchema,
  releaseUpdateSchema,
  sprintCadenceSchema,
  sprintCloseSchema,
  sprintCreateSchema,
  sprintItemsSchema,
  sprintUpdateSchema,
} from "@/lib/validators";
import { getDefaultProject } from "@/lib/workspace";
import { getMcpUser, runTool } from "./helpers";

const projectMemberItemSchema = z.object({
  userId: z.string().min(1),
  role: z.enum(PROJECT_ROLE_VALUES),
  iamRoleId: z.string().min(1).nullable().optional(),
  customRoleName: z.string().trim().max(40).optional().default(""),
  useCustomPermissions: z.boolean().optional(),
  permissions: z.array(z.enum(IAM_PERMISSIONS)).optional(),
  visibleSections: z.array(z.enum(PROJECT_SECTIONS)).optional(),
});

export function registerProjectTools(server: McpServer) {
  // Projects
  server.registerTool(
    "list_projects",
    {
      title: "List projects",
      description:
        "List workspace projects with summary counts and active sprint info.",
      inputSchema: z.object({}),
    },
    async (_args, ctx) =>
      runTool(async () => {
        getMcpUser(ctx);
        const projects = await listProjectsWithCounts();
        return { projects };
      }),
  );

  server.registerTool(
    "get_project",
    {
      title: "Get project",
      description: "Get project summary details including counts and active sprint.",
      inputSchema: z.object({ projectId: z.string().min(1) }),
    },
    async ({ projectId }, ctx) =>
      runTool(async () => {
        getMcpUser(ctx);
        return getProjectSummary(projectId);
      }),
  );

  server.registerTool(
    "create_project",
    {
      title: "Create project",
      description: "Create a new workspace project. Requires ADMIN.",
      inputSchema: projectCreateSchema,
    },
    async (args, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        return createProject(user, projectCreateSchema.parse(args));
      }),
  );

  server.registerTool(
    "update_project",
    {
      title: "Update project",
      description: "Update project name, description, or status. Requires ADMIN.",
      inputSchema: z.object({
        projectId: z.string().min(1),
        name: z.string().trim().min(1).max(80).optional(),
        description: z.string().trim().max(2000).optional(),
        status: z.enum(["ACTIVE", "ARCHIVED"]).optional(),
      }),
    },
    async (args, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        const { projectId, ...rest } = args;
        return updateProject(user, projectId, projectUpdateSchema.parse(rest));
      }),
  );

  server.registerTool(
    "archive_project",
    {
      title: "Archive project",
      description: "Archive a project (makes it read-only). Requires ADMIN.",
      inputSchema: z.object({ projectId: z.string().min(1) }),
    },
    async ({ projectId }, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        return archiveProject(user, projectId);
      }),
  );

  server.registerTool(
    "list_project_members",
    {
      title: "List project members",
      description:
        "List members assigned to a project with their project role, custom role name, and visible sections.",
      inputSchema: z.object({ projectId: z.string().min(1) }),
    },
    async ({ projectId }, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        await getProjectAccess({ id: user.id, role: user.role }, projectId);
        const members = await listProjectMembers(projectId);
        return { members };
      }),
  );

  server.registerTool(
    "set_project_members",
    {
      title: "Set project members",
      description:
        "Replace the member list and project-level roles/sections for a project. Requires ADMIN.",
      inputSchema: z.object({
        projectId: z.string().min(1),
        members: z.array(projectMemberItemSchema).max(500),
      }),
    },
    async ({ projectId, members }, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        const updated = await setProjectMembers(user, projectId, members);
        return { members: updated };
      }),
  );

  // Sprints
  server.registerTool(
    "list_sprints",
    {
      title: "List sprints",
      description:
        "List sprints for a project. Defaults to the workspace default project.",
      inputSchema: z.object({
        projectId: z.string().optional(),
        state: z.enum(["PLANNED", "ACTIVE", "CLOSED"]).optional(),
      }),
    },
    async (args, ctx) =>
      runTool(async () => {
        getMcpUser(ctx);
        const projectId = args.projectId ?? (await getDefaultProject()).id;
        return listProjectSprints(projectId, { state: args.state });
      }),
  );

  server.registerTool(
    "get_sprint",
    {
      title: "Get sprint",
      description: "Get full details for a sprint including assigned items.",
      inputSchema: z.object({ sprintId: z.string().min(1) }),
    },
    async ({ sprintId }, ctx) =>
      runTool(async () => {
        getMcpUser(ctx);
        return getSprint(sprintId);
      }),
  );

  server.registerTool(
    "create_sprint",
    {
      title: "Create sprint",
      description: "Create a planned sprint for a project. Requires PM or ADMIN.",
      inputSchema: sprintCreateSchema.extend({
        projectId: z.string().optional(),
      }),
    },
    async (args, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        const { projectId: rawProjectId, ...rest } = args;
        const projectId = rawProjectId ?? (await getDefaultProject()).id;
        return createSprint(user, projectId, sprintCreateSchema.parse(rest));
      }),
  );

  server.registerTool(
    "update_sprint",
    {
      title: "Update sprint",
      description:
        "Update a sprint's name, goal, start date, or end date. Requires PM or ADMIN.",
      inputSchema: sprintUpdateSchema.extend({
        sprintId: z.string().min(1),
      }),
    },
    async (args, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        const { sprintId, ...rest } = args;
        return updateSprint(user, sprintId, sprintUpdateSchema.parse(rest));
      }),
  );

  server.registerTool(
    "save_sprint_cadence",
    {
      title: "Save sprint cadence",
      description:
        "Configure recurring sprint cadence and auto-generate planned sprints. Requires PM or ADMIN.",
      inputSchema: sprintCadenceSchema.extend({
        projectId: z.string().optional(),
      }),
    },
    async (args, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        const { projectId: rawProjectId, ...rest } = args;
        const projectId = rawProjectId ?? (await getDefaultProject()).id;
        return saveSprintCadence(
          user,
          projectId,
          sprintCadenceSchema.parse(rest),
        );
      }),
  );

  server.registerTool(
    "start_sprint",
    {
      title: "Start sprint",
      description: "Start a planned sprint. Requires PM or ADMIN.",
      inputSchema: z.object({ sprintId: z.string().min(1) }),
    },
    async ({ sprintId }, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        return startSprint(user, sprintId);
      }),
  );

  server.registerTool(
    "close_sprint",
    {
      title: "Close sprint",
      description:
        "Close an active sprint and move unfinished items to backlog or another planned sprint. Requires PM or ADMIN.",
      inputSchema: sprintCloseSchema.extend({
        sprintId: z.string().min(1),
      }),
    },
    async (args, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        const { sprintId, ...rest } = args;
        return closeSprint(user, sprintId, sprintCloseSchema.parse(rest));
      }),
  );

  server.registerTool(
    "assign_sprint_items",
    {
      title: "Assign sprint items",
      description: "Assign backlog items to a sprint.",
      inputSchema: sprintItemsSchema.extend({
        sprintId: z.string().min(1),
      }),
    },
    async (args, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        const { sprintId, ...rest } = args;
        return assignBacklogItems(
          user,
          sprintId,
          sprintItemsSchema.parse(rest).itemIds,
        );
      }),
  );

  server.registerTool(
    "unassign_sprint_items",
    {
      title: "Unassign sprint items",
      description: "Remove backlog items from a sprint back to master backlog.",
      inputSchema: sprintItemsSchema.extend({
        sprintId: z.string().min(1),
      }),
    },
    async (args, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        const { sprintId, ...rest } = args;
        return unassignBacklogItems(
          user,
          sprintId,
          sprintItemsSchema.parse(rest).itemIds,
        );
      }),
  );

  // Releases
  server.registerTool(
    "list_releases",
    {
      title: "List releases",
      description:
        "List releases for a project. Defaults to the workspace default project.",
      inputSchema: z.object({
        projectId: z.string().optional(),
        status: z.enum(["PLANNED", "SHIPPED", "CANCELLED"]).optional(),
      }),
    },
    async (args, ctx) =>
      runTool(async () => {
        getMcpUser(ctx);
        const projectId = args.projectId ?? (await getDefaultProject()).id;
        return listProjectReleases(projectId, {
          status: parseReleaseStatusFilter(args.status ?? null),
        });
      }),
  );

  server.registerTool(
    "get_release",
    {
      title: "Get release",
      description: "Get full details for a release including assigned work.",
      inputSchema: z.object({ releaseId: z.string().min(1) }),
    },
    async ({ releaseId }, ctx) =>
      runTool(async () => {
        getMcpUser(ctx);
        return getRelease(releaseId);
      }),
  );

  server.registerTool(
    "create_release",
    {
      title: "Create release",
      description:
        "Create a planned release for a project. Requires DEVELOPER, PM, or ADMIN.",
      inputSchema: releaseCreateSchema.extend({
        projectId: z.string().optional(),
      }),
    },
    async (args, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        const { projectId: rawProjectId, ...rest } = args;
        const projectId = rawProjectId ?? (await getDefaultProject()).id;
        return createRelease(
          user,
          projectId,
          releaseCreateSchema.parse(rest),
        );
      }),
  );

  server.registerTool(
    "update_release",
    {
      title: "Update release",
      description:
        "Update a release's name, release date, or status. When shipping, pass unfinished ('unassign' or 'planned_release') and optional targetReleaseId for items that are not finished yet. Requires PM/ADMIN (or DEVELOPER for planning dates).",
      inputSchema: releaseUpdateSchema.extend({
        releaseId: z.string().min(1),
      }),
    },
    async (args, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        const { releaseId, ...rest } = args;
        return updateRelease(user, releaseId, releaseUpdateSchema.parse(rest));
      }),
  );

  server.registerTool(
    "assign_release",
    {
      title: "Assign work to release",
      description:
        "Assign backlog items (any state on a PLANNED release; completed + sprint-traced on a SHIPPED release) or done tasks to a release. Child tasks follow automatically on planned releases. Requires PM or ADMIN.",
      inputSchema: z.object({
        releaseId: z.string().min(1),
        taskIds: z.array(z.string().min(1)).optional(),
        backlogItemIds: z.array(z.string().min(1)).optional(),
      }),
    },
    async (args, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        const { releaseId, ...rest } = args;
        return assignReleaseWork(
          user,
          releaseId,
          releaseAssignSchema.parse(rest),
        );
      }),
  );

  server.registerTool(
    "unassign_release",
    {
      title: "Unassign work from release",
      description:
        "Unassign tasks or backlog items from a PLANNED release. Requires PM or ADMIN.",
      inputSchema: z.object({
        releaseId: z.string().min(1),
        taskIds: z.array(z.string().min(1)).optional(),
        backlogItemIds: z.array(z.string().min(1)).optional(),
      }),
    },
    async (args, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        const { releaseId, ...rest } = args;
        return unassignReleaseWork(
          user,
          releaseId,
          releaseAssignSchema.parse(rest),
        );
      }),
  );
}
