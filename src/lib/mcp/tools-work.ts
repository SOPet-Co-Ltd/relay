import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import {
  createBacklogItem,
  createEpic,
  getBacklogItem,
  getBacklogNameParts,
  listProjectBacklog,
  listProjectEpics,
  searchWorkspaceBacklogItems,
  updateBacklogItem,
  updateEpic,
} from "@/lib/services/backlog";
import {
  createFunctionalRequirement,
  deleteFunctionalRequirement,
  listFunctionalRequirements,
  listFunctionalRequirementsForBacklogItem,
  updateFunctionalRequirement,
} from "@/lib/services/functional-requirements";
import {
  acknowledgeTicket,
  beginAcknowledgingTicket,
  createTicket,
  getTicket,
  listTickets,
  releaseAcknowledgingTicket,
  requestTicketInfo,
  triageTicket,
  updateTicket,
} from "@/lib/services/tickets";
import {
  backlogItemCreateSchema,
  backlogItemUpdateSchema,
  epicCreateSchema,
  epicUpdateSchema,
  functionalRequirementCreateSchema,
  functionalRequirementUpdateSchema,
  ticketCreateSchema,
  ticketRequestInfoSchema,
  ticketTriageSchema,
  ticketUpdateSchema,
} from "@/lib/validators";
import { getDefaultProject } from "@/lib/workspace";
import { getMcpUser, runTool } from "./helpers";

export function registerWorkTools(server: McpServer) {
  // Tickets (Intake)
  server.registerTool(
    "list_tickets",
    {
      title: "List tickets",
      description:
        "List intake tickets. Filter by mine, status, projectId, and page.",
      inputSchema: z.object({
        mine: z.boolean().optional(),
        status: z.string().optional(),
        projectId: z.string().optional(),
        page: z.number().int().min(1).optional(),
      }),
    },
    async (args, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        return listTickets(user, args);
      }),
  );

  server.registerTool(
    "get_ticket",
    {
      title: "Get ticket",
      description: "Get a ticket including acknowledgement effort hours.",
      inputSchema: z.object({ ticketId: z.string().min(1) }),
    },
    async ({ ticketId }, ctx) =>
      runTool(async () => {
        getMcpUser(ctx);
        return getTicket(ticketId);
      }),
  );

  server.registerTool(
    "create_ticket",
    {
      title: "Create ticket",
      description:
        "Open a ticket (intake). Any authenticated role. Use begin_acknowledging_ticket, acknowledge_ticket, and triage_ticket to move it into backlog.",
      inputSchema: ticketCreateSchema,
    },
    async (args, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        return createTicket(user, ticketCreateSchema.parse(args));
      }),
  );

  server.registerTool(
    "update_ticket",
    {
      title: "Update ticket",
      description:
        "Edit ticket intake fields, respond to NEEDS_INFO (status: OPEN + responseNote), release acknowledging (status: OPEN), or cancel (status: CANCELLED).",
      inputSchema: z.object({
        ticketId: z.string().min(1),
        title: z.string().trim().min(3).max(160).optional(),
        description: z.string().trim().min(10).max(10_000).optional(),
        analysisNotes: z.string().trim().max(10_000).optional(),
        status: z.enum(["OPEN", "CANCELLED"]).optional(),
        responseNote: z.string().trim().min(1).max(4000).optional(),
        requestById: z.string().trim().cuid().optional(),
        recordById: z.string().trim().cuid().optional(),
        affectedAudience: z
          .enum(["SYSTEM_ADMIN", "STORE_STAFF", "STORE_OWNER", "OTHER"])
          .optional(),
        affectedAudienceOther: z.string().trim().max(500).optional(),
        affectedReach: z
          .enum([
            "ONE_PERSON_OR_STORE",
            "SMALL_GROUP",
            "LARGE_GROUP",
            "WIDE_OR_SYSTEM",
          ])
          .optional(),
        affectedEmotion: z
          .enum(["CALM", "MILD_UPSET", "ANGRY", "CRITICAL"])
          .optional(),
        screenshotUrls: z.array(z.string().url()).max(20).optional(),
        wireframeUrls: z.array(z.string().url()).max(20).optional(),
        videoUrls: z.array(z.string().url()).max(20).optional(),
        issueNotes: z.string().trim().max(10_000).optional(),
      }),
    },
    async (args, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        const { ticketId, ...rest } = args;
        return updateTicket(user, ticketId, ticketUpdateSchema.parse(rest));
      }),
  );

  server.registerTool(
    "begin_acknowledging_ticket",
    {
      title: "Begin acknowledging ticket",
      description:
        "Start an acknowledging session (timed effort). Edit the ticket if needed, then call acknowledge_ticket.",
      inputSchema: z.object({ ticketId: z.string().min(1) }),
    },
    async ({ ticketId }, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        return beginAcknowledgingTicket(user, ticketId);
      }),
  );

  server.registerTool(
    "release_acknowledging_ticket",
    {
      title: "Release acknowledging ticket",
      description:
        "Release a claimed acknowledging session back to OPEN without completing acknowledgement.",
      inputSchema: z.object({ ticketId: z.string().min(1) }),
    },
    async ({ ticketId }, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        return releaseAcknowledgingTicket(user, ticketId);
      }),
  );

  server.registerTool(
    "acknowledge_ticket",
    {
      title: "Acknowledge ticket",
      description:
        "Complete acknowledging: sets ACKNOWLEDGED and records effort from session duration.",
      inputSchema: z.object({ ticketId: z.string().min(1) }),
    },
    async ({ ticketId }, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        return acknowledgeTicket(user, ticketId);
      }),
  );

  server.registerTool(
    "request_ticket_info",
    {
      title: "Request ticket info",
      description:
        "Move a ticket to NEEDS_INFO with a question for the opener.",
      inputSchema: ticketRequestInfoSchema.extend({
        ticketId: z.string().min(1),
      }),
    },
    async (args, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        const { ticketId, ...rest } = args;
        return requestTicketInfo(
          user,
          ticketId,
          ticketRequestInfoSchema.parse(rest),
        );
      }),
  );

  server.registerTool(
    "triage_ticket",
    {
      title: "Triage ticket",
      description:
        "Classify type and severity, create a PBI or BUG backlog item, and record effort estimate hours. Optionally pass feature and page (and title) to format the backlog name as [feature][page] - {title}.",
      inputSchema: ticketTriageSchema.extend({
        ticketId: z.string().min(1),
      }),
    },
    async (args, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        const { ticketId, ...rest } = args;
        return triageTicket(user, ticketId, ticketTriageSchema.parse(rest));
      }),
  );

  // Backlog items
  server.registerTool(
    "list_backlog_items",
    {
      title: "List backlog items",
      description:
        "List backlog items for a project with full filtering (kind, planning, epicId, release, status, severity, assignee, scope, q, sort, page). Defaults to the workspace default project.",
      inputSchema: z.object({
        projectId: z.string().optional(),
        kind: z.enum(["PBI", "BUG"]).optional(),
        planning: z.string().optional(),
        epicId: z.string().optional(),
        release: z.string().optional(),
        status: z.string().optional(),
        severity: z.string().optional(),
        assignee: z.string().optional(),
        scope: z.string().optional(),
        q: z.string().optional(),
        sort: z.string().optional(),
        page: z.number().int().min(1).optional(),
      }),
    },
    async (args, ctx) =>
      runTool(async () => {
        getMcpUser(ctx);
        const { projectId: rawProjectId, ...filters } = args;
        const projectId = rawProjectId ?? (await getDefaultProject()).id;
        return listProjectBacklog(projectId, filters);
      }),
  );

  server.registerTool(
    "search_backlog_items",
    {
      title: "Search backlog items",
      description: "Search backlog items across all projects in the workspace.",
      inputSchema: z.object({
        q: z.string().optional(),
        page: z.number().int().min(1).optional(),
      }),
    },
    async (args, ctx) =>
      runTool(async () => {
        getMcpUser(ctx);
        return searchWorkspaceBacklogItems(args);
      }),
  );

  server.registerTool(
    "get_backlog_item",
    {
      title: "Get backlog item",
      description:
        "Get a PBI or BUG by cuid or short code. Includes summarized task effort, tasks, and linked metadata.",
      inputSchema: z.object({
        backlogItemId: z
          .string()
          .min(1)
          .describe("Backlog cuid or code (e.g. iss-0001)"),
      }),
    },
    async ({ backlogItemId }, ctx) =>
      runTool(async () => {
        getMcpUser(ctx);
        return getBacklogItem(backlogItemId);
      }),
  );

  server.registerTool(
    "get_backlog_name_parts",
    {
      title: "Get backlog name parts",
      description:
        "List existing feature and page values from backlog items in a project for consistent [feature][page] - {title} naming.",
      inputSchema: z.object({
        projectId: z.string().optional(),
        feature: z.string().optional(),
      }),
    },
    async ({ projectId: rawProjectId, feature }, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        const projectId = rawProjectId ?? (await getDefaultProject()).id;
        return getBacklogNameParts(user, projectId, { feature });
      }),
  );

  server.registerTool(
    "create_backlog_item",
    {
      title: "Create backlog item",
      description:
        "Create a PBI or BUG directly in a project's backlog. QA, DEVELOPER, PM, and ADMIN can create PBI or BUG. Optionally pass feature and page to format the backlog name as [feature][page] - {title}.",
      inputSchema: backlogItemCreateSchema.extend({
        projectId: z.string().optional(),
      }),
    },
    async (args, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        const { projectId: rawProjectId, ...rest } = args;
        const projectId = rawProjectId ?? (await getDefaultProject()).id;
        return createBacklogItem(
          user,
          projectId,
          backlogItemCreateSchema.parse(rest),
        );
      }),
  );

  server.registerTool(
    "update_backlog_item",
    {
      title: "Update backlog item",
      description:
        "Update any PBI/BUG fields: feature, page (formatted as [feature][page] - {title}), title, description, epicId, functionalRequirementId, severity, userStory, functionalRequirements, acceptanceCriteria, nonFunctionalRequirements, outOfScope, storyPoints, reproductionSteps, expectedResult, actualResult, findings, scope, mediaUrls, status, rank/beforeId/afterId (reorder), or sprintId. Effort and assignees are managed on tasks.",
      inputSchema: backlogItemUpdateSchema.extend({
        backlogItemId: z.string().min(1),
      }),
    },
    async (args, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        const { backlogItemId, ...rest } = args;
        return updateBacklogItem(
          user,
          backlogItemId,
          backlogItemUpdateSchema.parse(rest),
        );
      }),
  );

  // Epics
  server.registerTool(
    "list_epics",
    {
      title: "List epics",
      description:
        "List epics for a project with backlog item counts. Defaults to the workspace default project.",
      inputSchema: z.object({ projectId: z.string().optional() }),
    },
    async (args, ctx) =>
      runTool(async () => {
        getMcpUser(ctx);
        const projectId = args.projectId ?? (await getDefaultProject()).id;
        return listProjectEpics(projectId);
      }),
  );

  server.registerTool(
    "create_epic",
    {
      title: "Create epic",
      description: "Create an epic in a project. Requires PM or ADMIN.",
      inputSchema: epicCreateSchema.extend({
        projectId: z.string().optional(),
      }),
    },
    async (args, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        const { projectId: rawProjectId, ...rest } = args;
        const projectId = rawProjectId ?? (await getDefaultProject()).id;
        return createEpic(user, projectId, epicCreateSchema.parse(rest));
      }),
  );

  server.registerTool(
    "update_epic",
    {
      title: "Update epic",
      description: "Update an epic's title or status. Requires PM or ADMIN.",
      inputSchema: epicUpdateSchema.extend({
        epicId: z.string().min(1),
      }),
    },
    async (args, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        const { epicId, ...rest } = args;
        return updateEpic(user, epicId, epicUpdateSchema.parse(rest));
      }),
  );

  // Functional Requirements
  server.registerTool(
    "list_functional_requirements",
    {
      title: "List functional requirements",
      description:
        "List functional requirements for a project, or those linked to a specific backlogItemId.",
      inputSchema: z.object({
        projectId: z.string().optional(),
        backlogItemId: z.string().optional(),
      }),
    },
    async ({ projectId, backlogItemId }, ctx) =>
      runTool(async () => {
        getMcpUser(ctx);
        if (backlogItemId) {
          const requirements =
            await listFunctionalRequirementsForBacklogItem(backlogItemId);
          return { requirements };
        }
        const resolvedProjectId = projectId ?? (await getDefaultProject()).id;
        return listFunctionalRequirements(resolvedProjectId);
      }),
  );

  server.registerTool(
    "create_functional_requirement",
    {
      title: "Create functional requirement",
      description: "Create a functional requirement in a project.",
      inputSchema: functionalRequirementCreateSchema.extend({
        projectId: z.string().optional(),
      }),
    },
    async (args, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        const { projectId: rawProjectId, ...rest } = args;
        const projectId = rawProjectId ?? (await getDefaultProject()).id;
        return createFunctionalRequirement(
          user,
          projectId,
          functionalRequirementCreateSchema.parse(rest),
        );
      }),
  );

  server.registerTool(
    "update_functional_requirement",
    {
      title: "Update functional requirement",
      description:
        "Update a functional requirement's fields or set its child PBI backlogItemIds.",
      inputSchema: functionalRequirementUpdateSchema.extend({
        requirementId: z.string().min(1),
      }),
    },
    async (args, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        const { requirementId, ...rest } = args;
        return updateFunctionalRequirement(
          user,
          requirementId,
          functionalRequirementUpdateSchema.parse(rest),
        );
      }),
  );

  server.registerTool(
    "delete_functional_requirement",
    {
      title: "Delete functional requirement",
      description: "Delete a functional requirement by id.",
      inputSchema: z.object({ requirementId: z.string().min(1) }),
    },
    async ({ requirementId }, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        return deleteFunctionalRequirement(user, requirementId);
      }),
  );
}
