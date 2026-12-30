import { after } from "next/server";
import { sendNotification, setVapidDetails } from "web-push";
import { prisma } from "@/lib/db";
import {
  buildPushPayload,
  normalizeVapidSubject,
  notificationHref,
  type NotificationLinkSource,
  type PushPayload,
} from "@/lib/push-utils";

export type StoredPushSubscription = {
  id: string;
  userId: string;
  endpoint: string;
  p256dh: string;
  auth: string;
};

let configuredKeySignature: string | null = null;

export function getVapidPublicKey(): string | null {
  const value =
    process.env.VAPID_PUBLIC_KEY?.trim() ||
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() ||
    "";
  return value || null;
}

function getVapidPrivateKey(): string | null {
  const value = process.env.VAPID_PRIVATE_KEY?.trim() || "";
  return value || null;
}

export function isWebPushConfigured(): boolean {
  return Boolean(getVapidPublicKey() && getVapidPrivateKey());
}

function ensureVapidConfigured(): boolean {
  const publicKey = getVapidPublicKey();
  const privateKey = getVapidPrivateKey();
  if (!publicKey || !privateKey) return false;

  const subject = normalizeVapidSubject(process.env.VAPID_SUBJECT);
  const signature = `${subject}|${publicKey}|${privateKey}`;
  if (configuredKeySignature !== signature) {
    setVapidDetails(subject, publicKey, privateKey);
    configuredKeySignature = signature;
  }
  return true;
}

export async function sendPushToSubscriptions(
  subscriptions: StoredPushSubscription[],
  buildPayloadForSub: (sub: StoredPushSubscription) => PushPayload,
): Promise<{
  sent: number;
  failed: number;
  removed: number;
  lastError?: string;
}> {
  if (!ensureVapidConfigured() || subscriptions.length === 0) {
    return { sent: 0, failed: 0, removed: 0 };
  }

  const results = await Promise.allSettled(
    subscriptions.map(async (sub) => {
      const payload = buildPayloadForSub(sub);
      await sendNotification(
        {
          endpoint: sub.endpoint,
          keys: {
            p256dh: sub.p256dh,
            auth: sub.auth,
          },
        },
        JSON.stringify(payload),
        {
          TTL: 86_400,
          timeout: 10_000,
        },
      );
      return sub.id;
    }),
  );

  const succeededIds: string[] = [];
  const expiredIds: string[] = [];
  let failed = 0;
  let lastError: string | undefined;

  results.forEach((result, index) => {
    if (result.status === "fulfilled") {
      succeededIds.push(result.value);
      return;
    }
    failed += 1;
    const statusCode = (result.reason as { statusCode?: number } | null)
      ?.statusCode;
    const message =
      result.reason instanceof Error
        ? result.reason.message
        : String(result.reason);
    if (!lastError) {
      lastError = statusCode ? `HTTP ${statusCode}: ${message}` : message;
    }
    if (statusCode === 404 || statusCode === 410) {
      expiredIds.push(subscriptions[index].id);
    } else {
      console.error("[web-push] delivery failed:", {
        statusCode,
        message,
      });
    }
  });

  if (expiredIds.length > 0) {
    await prisma.pushSubscription
      .deleteMany({ where: { id: { in: expiredIds } } })
      .catch((error) => {
        console.error("[web-push] failed to prune expired subscriptions:", error);
      });
  }

  if (succeededIds.length > 0) {
    await prisma.pushSubscription
      .updateMany({
        where: { id: { in: succeededIds } },
        data: { lastUsedAt: new Date() },
      })
      .catch((error) => {
        console.error("[web-push] failed to update lastUsedAt:", error);
      });
  }

  return {
    sent: succeededIds.length,
    failed,
    removed: expiredIds.length,
    ...(lastError ? { lastError } : {}),
  };
}

export type PushRecipient = {
  userId: string;
  locale?: string | null;
  notificationId?: string;
};

export type PushNotificationInput = NotificationLinkSource & {
  type?: string;
  title: string;
  body: string;
};

export async function sendPushNotificationsForUsers(
  recipients: PushRecipient[],
  payload: PushNotificationInput,
): Promise<{ sent: number; failed: number; removed: number }> {
  if (!isWebPushConfigured() || recipients.length === 0) {
    return { sent: 0, failed: 0, removed: 0 };
  }

  const recipientByUser = new Map<string, PushRecipient>();
  for (const recipient of recipients) {
    if (recipient.userId) {
      recipientByUser.set(recipient.userId, recipient);
    }
  }
  const userIds = [...recipientByUser.keys()];
  if (userIds.length === 0) {
    return { sent: 0, failed: 0, removed: 0 };
  }

  const subscriptions = await prisma.pushSubscription.findMany({
    where: { userId: { in: userIds } },
    select: {
      id: true,
      userId: true,
      endpoint: true,
      p256dh: true,
      auth: true,
    },
  });
  if (subscriptions.length === 0) {
    return { sent: 0, failed: 0, removed: 0 };
  }

  const subscribedUserIds = [...new Set(subscriptions.map((s) => s.userId))];
  const unreadGroups = await prisma.notification.groupBy({
    by: ["userId"],
    where: {
      userId: { in: subscribedUserIds },
      read: false,
    },
    _count: { _all: true },
  });
  const unreadByUser = new Map(
    unreadGroups.map((row) => [row.userId, row._count._all]),
  );
  const url = notificationHref(payload);

  return sendPushToSubscriptions(subscriptions, (sub) => {
    const recipient = recipientByUser.get(sub.userId);
    return buildPushPayload({
      type: payload.type,
      title: payload.title,
      body: payload.body,
      url,
      notificationId: recipient?.notificationId,
      locale: recipient?.locale ?? "en",
      unreadCount: unreadByUser.get(sub.userId) ?? 0,
    });
  });
}

export function schedulePushNotifications(
  recipients: PushRecipient[],
  payload: PushNotificationInput,
): void {
  if (!isWebPushConfigured() || recipients.length === 0) return;

  const task = () =>
    sendPushNotificationsForUsers(recipients, payload).catch((error) => {
      console.error("[web-push] background send error:", error);
    });

  try {
    after(task);
  } catch {
    void task();
  }
}
