import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import {
  listThreadMessages,
  postThreadMessage,
  resolveBacklogThread,
  resolveIssueThread,
  resolveTaskThread,
} from "@/lib/services/chat";
import { ServiceError } from "@/lib/services/errors";
import { getIssueDetail, listIssues } from "@/lib/services/issues";
import {
  changeTaskStatus,
  claimTask,
  completeDevTask,
  createBacklogTask,
  createBacklogTasks,
  deleteTask,
  getProjectBoard,
  getTask,
  handoffTaskToQa,
  listTasks,
  pullBacklogItem,
  recordTaskQaResult,
  resendTaskToDeveloper,
  sendTaskToQa,
  updateTask,
  updateTaskWorkLogEffort,
} from "@/lib/services/tasks";
import { importTestCases } from "@/lib/services/test-case-import";
import {
  createTestCase,
  deleteTestCase,
  getTestCaseCodeParts,
  getTestCaseDetail,
  listTestCases,
  updateTestCase,
} from "@/lib/services/test-cases";
import { createTicket } from "@/lib/services/tickets";
import { updateBacklogItem } from "@/lib/services/backlog";
import { resolveBacklogItemId } from "@/lib/resolve-issue-id";
import {
  issueCreateSchema,
  issueStatusSchema,
  messageSchema,
  taskBatchCreateSchema,
  taskCompleteSchema,
  taskCreateSchema,
  taskQaHandoffSchema,
  taskQaResultSchema,
  taskResendToDevSchema,
  taskSendToQaSchema,
  taskStatusSchema,
  taskUpdateSchema,
  taskWorkLogEffortUpdateSchema,
  testCaseCreateSchema,
  testCaseUpdateSchema,
} from "@/lib/validators";
import { getDefaultProject } from "@/lib/workspace";
import { getMcpUser, runTool } from "./helpers";

export function registerExecutionTools(server: McpServer) {
  // Tasks & Board
  server.registerTool(
    "get_project_board",
    {
      title: "Get project board",
      description:
        "Get the kanban task board for a project with sprints and filtered tasks. Defaults to the workspace default project.",
      inputSchema: z.object({
        projectId: z.string().optional(),
        sprintId: z.string().optional(),
        kind: z.enum(["PBI", "BUG"]).optional(),
        status: z
          .enum([
            "TODO",
            "IN_PROGRESS",
            "DEPLOY_UAT_PENDING",
            "IN_QA",
            "EVALUATING",
            "FAILED_QA",
            "DONE",
            "CANCELLED",
          ])
          .optional(),
        ownerId: z.string().optional(),
        q: z.string().optional(),
      }),
    },
    async (args, ctx) =>
      runTool(async () => {
        getMcpUser(ctx);
        const { projectId: rawProjectId, ...filters } = args;
        const projectId = rawProjectId ?? (await getDefaultProject()).id;
        return getProjectBoard(projectId, filters);
      }),
  );

  server.registerTool(
    "list_tasks",
    {
      title: "List tasks",
      description:
        "List tasks for a project or sprint. Includes developer and QA effort hours.",
      inputSchema: z.object({
        projectId: z.string().optional(),
        sprintId: z.string().optional(),
        status: z
          .enum([
            "TODO",
            "IN_PROGRESS",
            "DEPLOY_UAT_PENDING",
            "IN_QA",
            "EVALUATING",
            "FAILED_QA",
            "DONE",
            "CANCELLED",
          ])
          .optional(),
        kind: z.enum(["PBI", "BUG"]).optional(),
        ownerId: z.string().optional(),
      }),
    },
    async (args, ctx) =>
      runTool(async () => {
        getMcpUser(ctx);
        const projectId =
          args.projectId ??
          (args.sprintId ? undefined : (await getDefaultProject()).id);
        return listTasks({ ...args, projectId });
      }),
  );

  server.registerTool(
    "get_task",
    {
      title: "Get task",
      description:
        "Get a task including developerEffortHours, qaEffortHours, work logs, and linked test cases.",
      inputSchema: z.object({ taskId: z.string().min(1) }),
    },
    async ({ taskId }, ctx) =>
      runTool(async () => {
        getMcpUser(ctx);
        return getTask(taskId);
      }),
  );

  server.registerTool(
    "pull_backlog_item",
    {
      title: "Pull backlog item",
      description:
        "Pull an active-sprint item to create or reopen a task (QA, DEVELOPER, PM, and ADMIN).",
      inputSchema: z.object({ backlogItemId: z.string().min(1) }),
    },
    async ({ backlogItemId }, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        return pullBacklogItem(user, backlogItemId);
      }),
  );

  server.registerTool(
    "create_task",
    {
      title: "Create task",
      description:
        "Create a DEV, QA, or PM task on a backlog item. QA, DEVELOPER, PM, and ADMIN.",
      inputSchema: taskCreateSchema.extend({
        backlogItemId: z.string().min(1),
      }),
    },
    async (args, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        const { backlogItemId, ...rest } = args;
        return createBacklogTask(
          user,
          backlogItemId,
          taskCreateSchema.parse(rest),
        );
      }),
  );

  server.registerTool(
    "create_tasks",
    {
      title: "Batch create tasks",
      description: "Create multiple tasks (up to 20) on a backlog item at once.",
      inputSchema: taskBatchCreateSchema.extend({
        backlogItemId: z.string().min(1),
      }),
    },
    async (args, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        const { backlogItemId, ...rest } = args;
        return createBacklogTasks(
          user,
          backlogItemId,
          taskBatchCreateSchema.parse(rest).tasks,
        );
      }),
  );

  server.registerTool(
    "update_task",
    {
      title: "Update task",
      description:
        "Update task title, description, relatedLinks, startDate, endDate, effortMinutes, developerEffortHours, or ownerId. Updating effortMinutes/developerEffortHours requires tasks.edit_own_effort (or tasks.edit_any) and only applies once effort has been submitted.",
      inputSchema: taskUpdateSchema.extend({
        taskId: z.string().min(1),
      }),
    },
    async (args, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        const { taskId, ...rest } = args;
        return updateTask(user, taskId, taskUpdateSchema.parse(rest));
      }),
  );

  server.registerTool(
    "update_task_work_log_effort",
    {
      title: "Update task work log effort",
      description:
        "Edit effortMinutes on a submitted task work log entry at any time. Requires tasks.edit_own_effort for your own entries or tasks.edit_any for any entry.",
      inputSchema: taskWorkLogEffortUpdateSchema.extend({
        taskId: z.string().min(1),
        workLogId: z.string().min(1),
      }),
    },
    async (args, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        const { taskId, workLogId, ...rest } = args;
        return updateTaskWorkLogEffort(
          user,
          taskId,
          workLogId,
          taskWorkLogEffortUpdateSchema.parse(rest),
        );
      }),
  );

  server.registerTool(
    "delete_task",
    {
      title: "Delete task",
      description: "Delete a task. Allowed for task owner or ADMIN.",
      inputSchema: z.object({ taskId: z.string().min(1) }),
    },
    async ({ taskId }, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        return deleteTask(user, taskId);
      }),
  );

  server.registerTool(
    "claim_task",
    {
      title: "Claim task",
      description: "Claim an unassigned task matching your role (or any if ADMIN).",
      inputSchema: z.object({ taskId: z.string().min(1) }),
    },
    async ({ taskId }, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        return claimTask(user, taskId);
      }),
  );

  server.registerTool(
    "update_task_status",
    {
      title: "Update task status",
      description:
        "Move a task between TODO, IN_PROGRESS, DEPLOY_UAT_PENDING, IN_QA, EVALUATING, FAILED_QA, DONE, and CANCELLED.",
      inputSchema: taskStatusSchema.extend({
        taskId: z.string().min(1),
      }),
    },
    async (args, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        const { taskId, ...rest } = args;
        const parsed = taskStatusSchema.parse(rest);
        const { status, ...statusRest } = parsed;
        return changeTaskStatus(user, taskId, status, statusRest);
      }),
  );

  server.registerTool(
    "complete_dev_task",
    {
      title: "Complete dev task",
      description:
        "Mark a DEV/PM task complete with effortMinutes logged to the work log.",
      inputSchema: taskCompleteSchema.extend({
        taskId: z.string().min(1),
      }),
    },
    async (args, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        const { taskId, ...rest } = args;
        return completeDevTask(user, taskId, taskCompleteSchema.parse(rest));
      }),
  );

  server.registerTool(
    "send_task_to_qa",
    {
      title: "Send task to QA",
      description:
        "Finish a DEV task with effortMinutes and create/assign a paired QA task.",
      inputSchema: taskSendToQaSchema.extend({
        taskId: z.string().min(1),
      }),
    },
    async (args, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        const { taskId, ...rest } = args;
        return sendTaskToQa(user, taskId, taskSendToQaSchema.parse(rest));
      }),
  );

  server.registerTool(
    "resend_task_to_dev",
    {
      title: "Resend failed task to dev",
      description:
        "Fail a QA task (requires at least one linked TestCase) and resend directly to the paired developer task.",
      inputSchema: taskResendToDevSchema.extend({
        taskId: z.string().min(1),
      }),
    },
    async (args, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        const { taskId, ...rest } = args;
        return resendTaskToDeveloper(
          user,
          taskId,
          taskResendToDevSchema.parse(rest),
        );
      }),
  );

  server.registerTool(
    "qa_handoff_task",
    {
      title: "QA handoff task",
      description:
        "Hand a DEV task off to QA with optional developerEffortHours.",
      inputSchema: taskQaHandoffSchema.extend({
        taskId: z.string().min(1),
      }),
    },
    async (args, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        const { taskId, ...rest } = args;
        return handoffTaskToQa(user, taskId, taskQaHandoffSchema.parse(rest));
      }),
  );

  server.registerTool(
    "qa_result_task",
    {
      title: "Record QA result on task",
      description:
        "Record QA pass (DONE) or fail (FAILED_QA) with qaEffortHours or qaEffortMinutes and optional note. Requires QA or ADMIN.",
      inputSchema: z
        .object({
          taskId: z.string().min(1),
          result: z.enum(["pass", "fail", "PASS", "FAIL"]),
          qaEffortHours: z.number().positive().max(168).optional(),
          qaEffortMinutes: z.number().int().positive().max(10_080).optional(),
          note: z.string().max(4000).optional(),
          targetDevTaskId: z.string().trim().min(1).optional(),
        })
        .refine(
          (value) =>
            value.qaEffortHours != null || value.qaEffortMinutes != null,
          { message: "Provide qaEffortHours or qaEffortMinutes" },
        ),
    },
    async (args, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        const { taskId, result, ...rest } = args;
        const normalizedResult = result.toLowerCase() as "pass" | "fail";
        return recordTaskQaResult(
          user,
          taskId,
          taskQaResultSchema.parse({ ...rest, result: normalizedResult }),
        );
      }),
  );

  // Test cases
  server.registerTool(
    "list_test_cases",
    {
      title: "List test cases",
      description:
        "List test cases with optional filters by status, suite, priority, platform, search query, page, taskId, backlogItemId, and projectId.",
      inputSchema: z.object({
        status: z
          .enum(["NOT_RUN", "PASS", "WARNING", "FAIL", "SKIP", "BLOCKED"])
          .optional(),
        suite: z.string().optional(),
        priority: z.enum(["HIGH", "MEDIUM", "LOW"]).optional(),
        platform: z.enum(["ALL", "DESKTOP", "MOBILE"]).optional(),
        q: z.string().optional(),
        page: z.number().int().min(1).optional(),
        taskId: z.string().optional(),
        backlogItemId: z.string().optional(),
        projectId: z.string().optional(),
      }),
    },
    async (args, ctx) =>
      runTool(async () => {
        getMcpUser(ctx);
        return listTestCases(args);
      }),
  );

  server.registerTool(
    "get_test_case",
    {
      title: "Get test case",
      description: "Get full details for a single test case by id.",
      inputSchema: z.object({ testCaseId: z.string().min(1) }),
    },
    async ({ testCaseId }, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        return getTestCaseDetail(user, testCaseId);
      }),
  );

  server.registerTool(
    "get_test_case_code_parts",
    {
      title: "Get test case code parts",
      description:
        "List existing test case features, pages, and suites for consistent Feature-Page-NN code generation.",
      inputSchema: z.object({
        feature: z.string().optional(),
        page: z.string().optional(),
      }),
    },
    async ({ feature, page }, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        return getTestCaseCodeParts(user, { feature, page });
      }),
  );

  server.registerTool(
    "create_test_case",
    {
      title: "Create test case",
      description:
        "Create a single test case. Requires QA or ADMIN. Code is auto-assigned as Feature-Page-NN from feature + page.",
      inputSchema: testCaseCreateSchema,
    },
    async (args, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        return createTestCase(user, testCaseCreateSchema.parse(args));
      }),
  );

  server.registerTool(
    "update_test_case",
    {
      title: "Update test case",
      description:
        "Update test case fields, status, result, remarks, or links (issueId, taskId, backlogItemId). Requires QA or ADMIN.",
      inputSchema: z.object({
        testCaseId: z.string().min(1),
        feature: z.string().trim().min(1).max(40).optional(),
        page: z.string().trim().min(1).max(40).optional(),
        code: z.string().trim().min(1).max(80).optional(),
        title: z.string().trim().min(1).max(200).optional(),
        suite: z.string().trim().min(1).max(80).optional(),
        precondition: z.string().trim().max(10_000).optional(),
        steps: z.string().trim().max(10_000).optional(),
        expectedResult: z.string().trim().max(10_000).optional(),
        actualResult: z.string().trim().max(10_000).optional(),
        remarks: z.string().trim().max(10_000).optional(),
        status: z
          .enum(["NOT_RUN", "PASS", "WARNING", "FAIL", "SKIP", "BLOCKED"])
          .optional(),
        priority: z.enum(["HIGH", "MEDIUM", "LOW"]).optional(),
        platform: z.enum(["ALL", "DESKTOP", "MOBILE"]).optional(),
        sortOrder: z.number().int().min(0).max(1_000_000).optional(),
        testedAt: z
          .union([z.string().datetime(), z.string().date(), z.null()])
          .optional(),
        issueId: z.string().cuid().nullable().optional(),
        taskId: z.string().cuid().nullable().optional(),
        backlogItemId: z.string().min(1).nullable().optional(),
      }),
    },
    async (args, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        const { testCaseId, ...rest } = args;
        return updateTestCase(
          user,
          testCaseId,
          testCaseUpdateSchema.parse(rest),
        );
      }),
  );

  server.registerTool(
    "delete_test_case",
    {
      title: "Delete test case",
      description: "Delete a test case by id. Requires QA or ADMIN.",
      inputSchema: z.object({ testCaseId: z.string().min(1) }),
    },
    async ({ testCaseId }, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        return deleteTestCase(user, testCaseId);
      }),
  );

  server.registerTool(
    "import_test_cases",
    {
      title: "Import test cases from CSV",
      description: `Import test cases from Home Store–style CSV text. Requires QA or ADMIN.

CSV columns (header row may repeat after section titles):
Test Case ID, Test Case Name, Pre-Condition, Test Case Description, Expected Result, Actual Result, Remarks, Status Check, Edit priority, QA Test Date

Test Case ID must be Feature-Page-NN (e.g. Ads-Home-01). Status Check maps Pass→PASS, Warning→WARNING, Fail→FAIL, ไม่ต้องเทส→SKIP, test ต่อไม่ได้→BLOCKED, empty→NOT_RUN. QA Test Date is d/m/yyyy. Existing codes are skipped (create-only).

Returns { created, skipped, failed, errors }.`,
      inputSchema: z.object({
        csv: z.string().min(1).describe("Full CSV file contents"),
      }),
    },
    async ({ csv }, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        return importTestCases(user, csv);
      }),
  );

  // Chat / Messages
  server.registerTool(
    "list_messages",
    {
      title: "List chat messages",
      description:
        "List chat messages on a backlog item, task, or legacy issue thread.",
      inputSchema: z.object({
        issueId: z
          .string()
          .min(1)
          .describe("Issue or backlog cuid or short code")
          .optional(),
        backlogItemId: z.string().min(1).optional(),
        taskId: z.string().min(1).optional(),
        before: z.string().min(1).optional(),
        limit: z.number().int().min(1).max(100).optional(),
      }),
    },
    async (args, ctx) =>
      runTool(async () => {
        getMcpUser(ctx);
        const { issueId, backlogItemId, taskId, before, limit } = args;
        const thread = taskId
          ? await resolveTaskThread(taskId)
          : backlogItemId
            ? await resolveBacklogThread(backlogItemId)
            : issueId
              ? await resolveIssueThread(issueId)
              : null;
        if (!thread) {
          throw new ServiceError(
            "Provide issueId, backlogItemId, or taskId",
            400,
          );
        }
        return listThreadMessages(thread, { before, limit });
      }),
  );

  server.registerTool(
    "post_message",
    {
      title: "Post message",
      description:
        "Post a chat message on a backlog item, task, or legacy issue thread.",
      inputSchema: messageSchema.extend({
        issueId: z
          .string()
          .min(1)
          .describe("Issue or backlog cuid or short code")
          .optional(),
        backlogItemId: z.string().min(1).optional(),
        taskId: z.string().min(1).optional(),
      }),
    },
    async (args, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        const { issueId, backlogItemId, taskId, ...messageInput } = args;
        const parsed = messageSchema.parse(messageInput);
        const thread = taskId
          ? await resolveTaskThread(taskId)
          : backlogItemId
            ? await resolveBacklogThread(backlogItemId)
            : issueId
              ? await resolveIssueThread(issueId)
              : null;
        if (!thread) {
          throw new ServiceError(
            "Provide issueId, backlogItemId, or taskId",
            400,
          );
        }
        return postThreadMessage(user, thread, parsed.body);
      }),
  );

  // Legacy Issues (read + deprecated write shims)
  server.registerTool(
    "list_issues",
    {
      title: "List issues",
      description:
        "List QA issues with optional filters by status, area (scope), ownership, and page.",
      inputSchema: z.object({
        status: z
          .enum([
            "OPEN",
            "IN_PROGRESS",
            "DEPLOY_PENDING",
            "READY_TO_SHIP",
            "SENT_BACK_TO_QA",
            "RESOLVED",
            "CLOSED",
            "REOPENED",
          ])
          .optional(),
        area: z
          .enum(["BACKEND", "STOREFRONT", "VENDOR", "ADMIN", "OTHER"])
          .optional(),
        ownership: z.enum(["mine", "assigned", "needs"]).optional(),
        page: z.number().int().min(1).optional(),
      }),
    },
    async (args, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        return listIssues(user, {
          status: args.status,
          area: args.area,
          scope: args.ownership,
          page: args.page,
        });
      }),
  );

  server.registerTool(
    "get_issue",
    {
      title: "Get issue",
      description:
        "Get full issue details including status history and recent chat messages.",
      inputSchema: z.object({
        issueId: z
          .string()
          .min(1)
          .describe("Issue cuid or short code (e.g. iss-0001)"),
      }),
    },
    async ({ issueId }, ctx) =>
      runTool(async () => {
        getMcpUser(ctx);
        return getIssueDetail(issueId);
      }),
  );

  server.registerTool(
    "create_issue",
    {
      title: "Create issue (deprecated)",
      description:
        "Deprecated. Opens a ticket instead (same as create_ticket). Prefer create_ticket.",
      inputSchema: issueCreateSchema,
    },
    async (args, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        const parsed = issueCreateSchema.parse(args);
        const description = [
          parsed.reproductionSteps,
          `Expected: ${parsed.expectedResult}`,
          `Actual: ${parsed.actualResult}`,
        ].join("\n\n");
        return createTicket(user, {
          title: parsed.title,
          description,
          requestById: user.id,
          recordById: user.id,
          affectedAudience: "OTHER",
          affectedAudienceOther: "Reported via legacy create_issue MCP tool",
          affectedReach: "ONE_PERSON_OR_STORE",
          affectedEmotion: "CALM",
          screenshotUrls: [],
          wireframeUrls: [],
          videoUrls: parsed.mediaUrls,
          issueNotes: "",
        });
      }),
  );

  server.registerTool(
    "update_issue_status",
    {
      title: "Update issue status (deprecated)",
      description:
        "Deprecated. Updates the matching backlog item status. Prefer update_backlog_item.",
      inputSchema: issueStatusSchema.extend({
        issueId: z
          .string()
          .min(1)
          .describe("Issue or backlog cuid or short code (e.g. iss-0001)"),
      }),
    },
    async (args, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        const { issueId, ...statusInput } = args;
        const parsed = issueStatusSchema.parse(statusInput);
        const backlogId = await resolveBacklogItemId(issueId);
        if (!backlogId) {
          throw new ServiceError("Not found", 404);
        }
        return updateBacklogItem(user, backlogId, { status: parsed.status });
      }),
  );
}
