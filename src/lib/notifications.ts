import { prisma } from "@/lib/db";
import type { NotificationType } from "@/generated/prisma/enums";
import { schedulePushNotifications } from "@/lib/web-push";
import type { AppRole } from "@/lib/types";

type NotifyInput = {
  userId: string;
  issueId?: string;
  ticketId?: string;
  taskId?: string;
  backlogItemId?: string;
  type: NotificationType;
  title: string;
  body: string;
};

export async function createNotification(input: NotifyInput) {
  const prefs = await prisma.userPreference.findUnique({
    where: { userId: input.userId },
    select: { mutedNotificationTypes: true, locale: true },
  });
  if (prefs?.mutedNotificationTypes.includes(input.type)) {
    return null;
  }
  const created = await prisma.notification.create({ data: input });
  schedulePushNotifications(
    [
      {
        userId: input.userId,
        locale: prefs?.locale,
        notificationId: created.id,
      },
    ],
    input,
  );
  return created;
}

export async function notifyUsers(
  userIds: string[],
  payload: Omit<NotifyInput, "userId">,
) {
  const unique = [...new Set(userIds)].filter(Boolean);
  if (unique.length === 0) return;

  const prefs = await prisma.userPreference.findMany({
    where: { userId: { in: unique } },
    select: { userId: true, mutedNotificationTypes: true, locale: true },
  });
  const mutedByUser = new Map(
    prefs.map((p) => [p.userId, new Set(p.mutedNotificationTypes)]),
  );
  const localeByUser = new Map(prefs.map((p) => [p.userId, p.locale]));

  const recipients = unique.filter(
    (userId) => !mutedByUser.get(userId)?.has(payload.type),
  );
  if (recipients.length === 0) return;

  const created = await prisma.notification.createManyAndReturn({
    data: recipients.map((userId) => ({ ...payload, userId })),
    select: { id: true, userId: true },
  });
  schedulePushNotifications(
    created.map((row) => ({
      userId: row.userId,
      locale: localeByUser.get(row.userId),
      notificationId: row.id,
    })),
    payload,
  );
}

export async function notifyRole(
  role: AppRole,
  payload: Omit<NotifyInput, "userId">,
  excludeUserId?: string,
) {
  const users = await prisma.user.findMany({
    where: {
      role,
      active: true,
      ...(excludeUserId ? { id: { not: excludeUserId } } : {}),
    },
    select: { id: true },
  });
  await notifyUsers(
    users.map((u) => u.id),
    payload,
  );
}
