import type { McpServer } from "@modelcontextprotocol/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import {
  activityRetentionCutoff,
  recordActivity,
} from "@/lib/activity-log";
import { prisma } from "@/lib/db";
import { getActiveDevelopers } from "@/lib/developers";
import { canManageUsers } from "@/lib/permissions";
import {
  revalidateIssueCaches,
  revalidateSettingsCaches,
  revalidateUserCaches,
} from "@/lib/revalidate-issues";
import {
  getTicketIntakeMetrics,
  listDeveloperMyWorkTasks,
  listQaInboxTasks,
  listUnpulledActiveSprintItems,
  loadProgressEffortContext,
} from "@/lib/services/effort-reports";
import { ServiceError } from "@/lib/services/errors";
import { getIssueStats } from "@/lib/services/issues";
import { listWorkspaceUsersForProjects } from "@/lib/services/projects";
import { getWorkLogReport } from "@/lib/services/work-logs";
import {
  getUserPreferences,
  upsertUserPreferences,
} from "@/lib/user-preferences-server";
import {
  profileUpdateSchema,
  settingSchema,
  userCreateSchema,
  userPreferencesSchema,
  userUpdateSchema,
} from "@/lib/validators";
import { getMcpUser, runTool } from "./helpers";

function requireAdmin(user: { role: Parameters<typeof canManageUsers>[0] }) {
  if (!canManageUsers(user.role)) {
    throw new ServiceError("Admin access required", 403);
  }
}

export function registerWorkspaceTools(server: McpServer) {
  server.registerTool(
    "get_me",
    {
      title: "Get current user",
      description:
        "Get the authenticated user profile and personal preferences.",
      inputSchema: z.object({}),
    },
    async (_args, ctx) =>
      runTool(async () => {
        const sessionUser = getMcpUser(ctx);
        const [user, preferences] = await Promise.all([
          prisma.user.findUnique({
            where: { id: sessionUser.id },
            select: {
              id: true,
              name: true,
              username: true,
              role: true,
            },
          }),
          getUserPreferences(sessionUser.id),
        ]);
        if (!user) {
          throw new ServiceError("User not found", 404);
        }
        return { user, preferences };
      }),
  );

  server.registerTool(
    "update_me",
    {
      title: "Update current user",
      description:
        "Update the authenticated user's display name and/or preferences.",
      inputSchema: z.object({
        name: profileUpdateSchema.shape.name.optional(),
        preferences: userPreferencesSchema.optional(),
      }),
    },
    async (args, ctx) =>
      runTool(async () => {
        const sessionUser = getMcpUser(ctx);
        if (args.name === undefined && args.preferences === undefined) {
          throw new ServiceError("Provide name or preferences to update", 400);
        }
        const [user, preferences] = await Promise.all([
          args.name !== undefined
            ? prisma.user.update({
                where: { id: sessionUser.id },
                data: { name: profileUpdateSchema.parse({ name: args.name }).name },
                select: {
                  id: true,
                  name: true,
                  username: true,
                  role: true,
                },
              })
            : Promise.resolve(undefined),
          args.preferences !== undefined
            ? upsertUserPreferences(
                sessionUser.id,
                userPreferencesSchema.parse(args.preferences),
              )
            : Promise.resolve(undefined),
        ]);
        return {
          ...(user ? { user } : {}),
          ...(preferences ? { preferences } : {}),
        };
      }),
  );

  server.registerTool(
    "list_users",
    {
      title: "List workspace users",
      description:
        "List all active users in the workspace (id, username, name, role). Useful for task assignment, ticket requestById/recordById, and project membership.",
      inputSchema: z.object({}),
    },
    async (_args, ctx) =>
      runTool(async () => {
        getMcpUser(ctx);
        const users = await listWorkspaceUsersForProjects();
        return { users };
      }),
  );

  server.registerTool(
    "list_developers",
    {
      title: "List developers",
      description: "List active developers and admins for assignment.",
      inputSchema: z.object({}),
    },
    async (_args, ctx) =>
      runTool(async () => {
        getMcpUser(ctx);
        const developers = await getActiveDevelopers();
        return { developers };
      }),
  );

  server.registerTool(
    "list_notifications",
    {
      title: "List notifications",
      description:
        "List the current user's recent notifications and unread count.",
      inputSchema: z.object({
        summaryOnly: z.boolean().optional(),
      }),
    },
    async ({ summaryOnly }, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        if (summaryOnly) {
          const [latest, unreadCount] = await Promise.all([
            prisma.notification.findFirst({
              where: { userId: user.id },
              orderBy: { createdAt: "desc" },
              select: { id: true, createdAt: true },
            }),
            prisma.notification.count({
              where: { userId: user.id, read: false },
            }),
          ]);
          return {
            unreadCount,
            latestId: latest?.id ?? null,
            latestCreatedAt: latest?.createdAt.toISOString() ?? null,
          };
        }

        const [notifications, unreadCount] = await Promise.all([
          prisma.notification.findMany({
            where: { userId: user.id },
            orderBy: { createdAt: "desc" },
            take: 50,
            include: {
              issue: { select: { id: true, title: true } },
              ticket: { select: { id: true, title: true } },
              task: {
                select: {
                  id: true,
                  code: true,
                  backlogItem: { select: { id: true, code: true, title: true } },
                },
              },
              backlogItem: { select: { id: true, code: true, title: true } },
            },
          }),
          prisma.notification.count({
            where: { userId: user.id, read: false },
          }),
        ]);
        return { notifications, unreadCount };
      }),
  );

  server.registerTool(
    "mark_notifications_read",
    {
      title: "Mark notifications read",
      description:
        "Mark specific notification IDs as read, or omit ids to mark all unread notifications as read.",
      inputSchema: z.object({
        ids: z.array(z.string().min(1)).max(200).optional(),
      }),
    },
    async ({ ids }, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        const result = await prisma.notification.updateMany({
          where: {
            userId: user.id,
            read: false,
            ...(ids?.length ? { id: { in: ids } } : {}),
          },
          data: { read: true },
        });
        return { ok: true, count: result.count };
      }),
  );

  server.registerTool(
    "get_stats",
    {
      title: "Get stats",
      description:
        "Get dashboard stats: totals by status, assigned/created counts, and recent issues.",
      inputSchema: z.object({}),
    },
    async (_args, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        return getIssueStats(user);
      }),
  );

  server.registerTool(
    "get_work_log_report",
    {
      title: "Get work log report",
      description:
        "Get aggregated work log effort totals, breakdown by person, and paginated log rows.",
      inputSchema: z.object({
        from: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional(),
        to: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional(),
        projectId: z.string().optional(),
        actorId: z.string().optional(),
        role: z
          .enum(["QA", "DEVELOPER", "PM", "MANAGEMENT", "ADMIN", "MEMBER"])
          .optional(),
        page: z.number().int().min(1).optional(),
      }),
    },
    async (args, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        return getWorkLogReport(user.id, args);
      }),
  );

  server.registerTool(
    "get_progress_effort",
    {
      title: "Get progress & effort report",
      description:
        "Get progress effort context (project, sprint, release, date range) and ticket intake metrics.",
      inputSchema: z.object({
        projectId: z.string().optional(),
        sprintId: z.string().optional(),
        releaseId: z.string().optional(),
        from: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional(),
        to: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional(),
      }),
    },
    async (args, ctx) =>
      runTool(async () => {
        getMcpUser(ctx);
        const [effort, ticketIntakeMetrics] = await Promise.all([
          loadProgressEffortContext({
            projectId: args.projectId,
            sprintId: args.sprintId,
            releaseId: args.releaseId,
            from: args.from ? new Date(`${args.from}T00:00:00.000Z`) : undefined,
            to: args.to ? new Date(`${args.to}T23:59:59.999Z`) : undefined,
          }),
          getTicketIntakeMetrics(args.projectId),
        ]);
        return { effort, ticketIntakeMetrics };
      }),
  );

  server.registerTool(
    "list_qa_inbox",
    {
      title: "List QA inbox",
      description: "List active-sprint tasks awaiting or currently in QA.",
      inputSchema: z.object({
        limit: z.number().int().min(1).max(100).optional(),
      }),
    },
    async ({ limit }, ctx) =>
      runTool(async () => {
        getMcpUser(ctx);
        const tasks = await listQaInboxTasks(limit ?? 20);
        return { tasks };
      }),
  );

  server.registerTool(
    "list_my_work",
    {
      title: "List my active work",
      description:
        "List the current user's active-sprint tasks plus unpulled active-sprint backlog items.",
      inputSchema: z.object({
        taskLimit: z.number().int().min(1).max(100).optional(),
        unpulledLimit: z.number().int().min(1).max(100).optional(),
      }),
    },
    async ({ taskLimit, unpulledLimit }, ctx) =>
      runTool(async () => {
        const user = getMcpUser(ctx);
        const [tasks, unpulledItems] = await Promise.all([
          listDeveloperMyWorkTasks(user.id, taskLimit ?? 20),
          listUnpulledActiveSprintItems(unpulledLimit ?? 30),
        ]);
        return { tasks, unpulledItems };
      }),
  );

  server.registerTool(
    "admin_list_users",
    {
      title: "Admin: list all users",
      description:
        "List all users including inactive accounts and issue counts. Requires ADMIN.",
      inputSchema: z.object({}),
    },
    async (_args, ctx) =>
      runTool(async () => {
        const admin = getMcpUser(ctx);
        requireAdmin(admin);
        const users = await prisma.user.findMany({
          orderBy: [{ role: "asc" }, { name: "asc" }],
          select: {
            id: true,
            name: true,
            username: true,
            role: true,
            active: true,
            createdAt: true,
            _count: { select: { issuesCreated: true, issuesAssigned: true } },
          },
        });
        return { users };
      }),
  );

  server.registerTool(
    "admin_create_user",
    {
      title: "Admin: create user",
      description: "Create a new user account. Requires ADMIN.",
      inputSchema: userCreateSchema,
    },
    async (args, ctx) =>
      runTool(async () => {
        const admin = getMcpUser(ctx);
        requireAdmin(admin);
        const parsed = userCreateSchema.parse(args);
        const existing = await prisma.user.findUnique({
          where: { username: parsed.username },
        });
        if (existing) {
          throw new ServiceError("Username already in use", 409);
        }
        const passwordHash = await bcrypt.hash(parsed.password, 12);
        const user = await prisma.user.create({
          data: {
            name: parsed.name,
            username: parsed.username,
            role: parsed.role,
            passwordHash,
          },
          select: {
            id: true,
            name: true,
            username: true,
            role: true,
            active: true,
            createdAt: true,
          },
        });
        await recordActivity({
          actorId: admin.id,
          action: "user.create",
          targetType: "user",
          targetId: user.id,
          summary: `Created user ${user.name} (@${user.username}) as ${user.role}`,
        });
        revalidateUserCaches();
        return { user };
      }),
  );

  server.registerTool(
    "admin_update_user",
    {
      title: "Admin: update user",
      description:
        "Update a user's name, role, active flag, or password. Requires ADMIN.",
      inputSchema: userUpdateSchema.extend({
        userId: z.string().min(1),
      }),
    },
    async (args, ctx) =>
      runTool(async () => {
        const admin = getMcpUser(ctx);
        requireAdmin(admin);
        const { userId, ...rest } = args;
        const parsed = userUpdateSchema.parse(rest);
        if (userId === admin.id && parsed.active === false) {
          throw new ServiceError(
            "You cannot deactivate your own account",
            400,
          );
        }
        const data: Record<string, unknown> = {};
        if (parsed.name !== undefined) data.name = parsed.name;
        if (parsed.active !== undefined) data.active = parsed.active;
        if (parsed.role !== undefined) data.role = parsed.role;
        if (parsed.password) {
          data.passwordHash = await bcrypt.hash(parsed.password, 12);
        }
        try {
          const user = await prisma.user.update({
            where: { id: userId },
            data,
            select: {
              id: true,
              name: true,
              username: true,
              role: true,
              active: true,
              createdAt: true,
            },
          });
          const parts: string[] = [];
          if (parsed.name !== undefined) parts.push("name");
          if (parsed.role !== undefined) parts.push("role");
          if (parsed.active !== undefined) {
            parts.push(parsed.active ? "restored" : "removed");
          }
          if (parsed.password) parts.push("password");
          await recordActivity({
            actorId: admin.id,
            action: "user.update",
            targetType: "user",
            targetId: user.id,
            summary: `Updated ${parts.join(", ") || "account"} for ${user.name} (@${user.username})`,
          });
          revalidateUserCaches();
          return { user };
        } catch (error) {
          if (
            error instanceof Prisma.PrismaClientKnownRequestError &&
            error.code === "P2025"
          ) {
            throw new ServiceError("User not found", 404);
          }
          throw error;
        }
      }),
  );

  server.registerTool(
    "admin_delete_user",
    {
      title: "Admin: delete user",
      description:
        "Hard-delete a user account and clean up dependent records. Cannot delete yourself. Requires ADMIN.",
      inputSchema: z.object({
        userId: z.string().min(1),
      }),
    },
    async ({ userId }, ctx) =>
      runTool(async () => {
        const admin = getMcpUser(ctx);
        requireAdmin(admin);
        if (userId === admin.id) {
          throw new ServiceError("Cannot delete yourself", 400);
        }
        const existing = await prisma.user.findUnique({
          where: { id: userId },
          select: { id: true, name: true, username: true },
        });
        if (!existing) {
          throw new ServiceError("User not found", 404);
        }
        await prisma.$transaction(async (tx) => {
          await tx.ticket.updateMany({
            where: { acknowledgingById: userId, status: "ACKNOWLEDGING" },
            data: {
              status: "OPEN",
              acknowledgingById: null,
              acknowledgingStartedAt: null,
            },
          });
          await tx.ticket.updateMany({
            where: { acknowledgingById: userId },
            data: { acknowledgingById: null, acknowledgingStartedAt: null },
          });
          await tx.ticket.updateMany({
            where: { acknowledgedById: userId },
            data: { acknowledgedById: null },
          });
          await tx.$executeRaw`
            UPDATE "Ticket"
            SET "requestById" = "openedById"
            WHERE "requestById" = ${userId} AND "openedById" <> ${userId}
          `;
          await tx.$executeRaw`
            UPDATE "Ticket"
            SET "recordById" = "openedById"
            WHERE "recordById" = ${userId} AND "openedById" <> ${userId}
          `;
          await tx.testCase.updateMany({
            where: { createdById: userId },
            data: { createdById: admin.id },
          });
          await tx.testCase.updateMany({
            where: { updatedById: userId },
            data: { updatedById: admin.id },
          });
          await tx.functionalRequirement.updateMany({
            where: { recordById: userId },
            data: { recordById: admin.id },
          });

          const [userTickets, userBacklogItems, userTasks, userIssues] =
            await Promise.all([
              tx.ticket.findMany({
                where: { openedById: userId },
                select: { id: true },
              }),
              tx.backlogItem.findMany({
                where: { createdById: userId },
                select: { id: true },
              }),
              tx.task.findMany({
                where: {
                  OR: [
                    { ownerId: userId },
                    { backlogItem: { createdById: userId } },
                  ],
                },
                select: { id: true },
              }),
              tx.issue.findMany({
                where: { createdById: userId },
                select: { id: true },
              }),
            ]);

          const ticketIds = userTickets.map((t) => t.id);
          const backlogItemIds = userBacklogItems.map((b) => b.id);
          const taskIds = userTasks.map((t) => t.id);
          const issueIds = userIssues.map((i) => i.id);

          await tx.notification.deleteMany({
            where: {
              OR: [
                { userId },
                ...(ticketIds.length ? [{ ticketId: { in: ticketIds } }] : []),
                ...(backlogItemIds.length
                  ? [{ backlogItemId: { in: backlogItemIds } }]
                  : []),
                ...(taskIds.length ? [{ taskId: { in: taskIds } }] : []),
                ...(issueIds.length ? [{ issueId: { in: issueIds } }] : []),
              ],
            },
          });
          await tx.message.deleteMany({
            where: {
              OR: [
                { authorId: userId },
                ...(backlogItemIds.length
                  ? [{ backlogItemId: { in: backlogItemIds } }]
                  : []),
                ...(taskIds.length ? [{ taskId: { in: taskIds } }] : []),
                ...(issueIds.length ? [{ issueId: { in: issueIds } }] : []),
              ],
            },
          });
          await tx.testCase.updateMany({
            where: {
              OR: [
                ...(backlogItemIds.length
                  ? [{ backlogItemId: { in: backlogItemIds } }]
                  : []),
                ...(taskIds.length ? [{ taskId: { in: taskIds } }] : []),
                ...(issueIds.length ? [{ issueId: { in: issueIds } }] : []),
              ],
            },
            data: { backlogItemId: null, taskId: null, issueId: null },
          });

          if (taskIds.length) {
            await tx.task.deleteMany({ where: { id: { in: taskIds } } });
          }
          if (ticketIds.length) {
            await tx.ticket.deleteMany({ where: { id: { in: ticketIds } } });
          }
          await tx.backlogItem.updateMany({
            where: { assigneeId: userId },
            data: { assigneeId: null },
          });
          if (backlogItemIds.length) {
            await tx.backlogItem.deleteMany({
              where: { id: { in: backlogItemIds } },
            });
          }
          await tx.issueStatusHistory.deleteMany({
            where: { changedById: userId },
          });
          if (issueIds.length) {
            await tx.issue.deleteMany({ where: { id: { in: issueIds } } });
          }
          await tx.issue.updateMany({
            where: { assigneeId: userId },
            data: { assigneeId: null },
          });
          await tx.taskWorkLog.deleteMany({ where: { actorId: userId } });
          await tx.apiKey.deleteMany({ where: { userId } });
          await tx.activityLog.deleteMany({ where: { actorId: userId } });
          await tx.appSetting.updateMany({
            where: { updatedById: userId },
            data: { updatedById: null },
          });
          await tx.userPreference.deleteMany({ where: { userId } });
          await tx.user.delete({ where: { id: userId } });
        });
        await recordActivity({
          actorId: admin.id,
          action: "user.delete",
          targetType: "user",
          targetId: userId,
          summary: `Deleted user ${existing.name} (@${existing.username})`,
        });
        revalidateIssueCaches();
        revalidateUserCaches();
        return { ok: true, deleted: true };
      }),
  );

  server.registerTool(
    "admin_list_activity",
    {
      title: "Admin: list activity log",
      description:
        "List paginated workspace activity logs within retention window. Requires ADMIN.",
      inputSchema: z.object({
        userId: z.string().optional(),
        cursor: z.string().optional(),
      }),
    },
    async ({ userId, cursor }, ctx) =>
      runTool(async () => {
        const admin = getMcpUser(ctx);
        requireAdmin(admin);
        const PAGE_SIZE = 50;
        const since = activityRetentionCutoff();
        let beforeCreatedAt: Date | undefined;
        if (cursor) {
          const cursorRow = await prisma.activityLog.findUnique({
            where: { id: cursor },
            select: { createdAt: true },
          });
          if (!cursorRow || cursorRow.createdAt < since) {
            throw new ServiceError("Invalid cursor", 400);
          }
          beforeCreatedAt = cursorRow.createdAt;
        }
        const rows = await prisma.activityLog.findMany({
          where: {
            createdAt: {
              gte: since,
              ...(beforeCreatedAt ? { lt: beforeCreatedAt } : {}),
            },
            ...(userId ? { actorId: userId } : {}),
          },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: PAGE_SIZE + 1,
          select: {
            id: true,
            action: true,
            targetType: true,
            targetId: true,
            summary: true,
            createdAt: true,
            actor: {
              select: {
                id: true,
                name: true,
                username: true,
                role: true,
              },
            },
          },
        });
        const hasMore = rows.length > PAGE_SIZE;
        const items = hasMore ? rows.slice(0, PAGE_SIZE) : rows;
        const nextCursor = hasMore ? items[items.length - 1]?.id : null;
        return {
          items: items.map((row) => ({
            ...row,
            createdAt: row.createdAt.toISOString(),
          })),
          nextCursor,
        };
      }),
  );

  server.registerTool(
    "admin_list_settings",
    {
      title: "Admin: list workspace settings",
      description: "List all workspace AppSetting key/value rows. Requires ADMIN.",
      inputSchema: z.object({}),
    },
    async (_args, ctx) =>
      runTool(async () => {
        const admin = getMcpUser(ctx);
        requireAdmin(admin);
        const settings = await prisma.appSetting.findMany({
          orderBy: { key: "asc" },
        });
        return { settings };
      }),
  );

  server.registerTool(
    "admin_set_setting",
    {
      title: "Admin: set workspace setting",
      description: "Create or update a workspace AppSetting. Requires ADMIN.",
      inputSchema: settingSchema,
    },
    async (args, ctx) =>
      runTool(async () => {
        const admin = getMcpUser(ctx);
        requireAdmin(admin);
        const parsed = settingSchema.parse(args);
        const setting = await prisma.appSetting.upsert({
          where: { key: parsed.key },
          create: {
            key: parsed.key,
            value: parsed.value,
            updatedById: admin.id,
          },
          update: {
            value: parsed.value,
            updatedById: admin.id,
          },
        });
        revalidateSettingsCaches();
        await recordActivity({
          actorId: admin.id,
          action: "settings.update",
          targetType: "setting",
          targetId: setting.key,
          summary: `Updated workspace setting “${setting.key}”`,
        });
        return { setting };
      }),
  );

  server.registerTool(
    "admin_delete_setting",
    {
      title: "Admin: delete workspace setting",
      description: "Delete a workspace AppSetting by key. Requires ADMIN.",
      inputSchema: z.object({ key: z.string().min(1) }),
    },
    async ({ key }, ctx) =>
      runTool(async () => {
        const admin = getMcpUser(ctx);
        requireAdmin(admin);
        try {
          await prisma.appSetting.delete({ where: { key } });
        } catch (error) {
          if (
            error instanceof Prisma.PrismaClientKnownRequestError &&
            error.code === "P2025"
          ) {
            throw new ServiceError("Setting not found", 404);
          }
          throw error;
        }
        revalidateSettingsCaches();
        await recordActivity({
          actorId: admin.id,
          action: "settings.update",
          targetType: "setting",
          targetId: key,
          summary: `Deleted workspace setting “${key}”`,
        });
        return { ok: true };
      }),
  );
}
