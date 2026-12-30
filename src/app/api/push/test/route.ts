import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import en from "@/i18n/messages/en";
import th from "@/i18n/messages/th";
import { translate, type MessageTree } from "@/i18n/t";
import { buildPushPayload } from "@/lib/push-utils";
import { requireSession } from "@/lib/session";
import {
  isWebPushConfigured,
  sendPushToSubscriptions,
} from "@/lib/web-push";

const testPushSchema = z.object({
  endpoint: z.string().trim().min(1).max(2048).optional(),
});

export async function POST(req: Request) {
  try {
    const user = await requireSession();
    if (!isWebPushConfigured()) {
      return NextResponse.json(
        { error: "Web push is not configured on the server" },
        { status: 503 },
      );
    }

    const body = await req.json().catch(() => ({}));
    const parsed = testPushSchema.safeParse(body ?? {});
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.flatten() },
        { status: 400 },
      );
    }

    const [subscriptions, prefs, unreadCount] = await Promise.all([
      prisma.pushSubscription.findMany({
        where: {
          userId: user.id,
          ...(parsed.data.endpoint ? { endpoint: parsed.data.endpoint } : {}),
        },
        select: {
          id: true,
          userId: true,
          endpoint: true,
          p256dh: true,
          auth: true,
        },
      }),
      prisma.userPreference.findUnique({
        where: { userId: user.id },
        select: { locale: true },
      }),
      prisma.notification.count({
        where: { userId: user.id, read: false },
      }),
    ]);

    if (subscriptions.length === 0) {
      return NextResponse.json(
        { error: "No active push subscriptions found" },
        { status: 404 },
      );
    }

    const locale = prefs?.locale === "th" ? "th" : "en";
    const messages = (locale === "th" ? th : en) as unknown as MessageTree;
    const title = translate(messages, "notifications.testPushTitle");
    const testBody = translate(messages, "notifications.testPushBody");

    const result = await sendPushToSubscriptions(subscriptions, () =>
      buildPushPayload({
        title,
        body: testBody,
        url: "/settings?tab=notifications",
        locale,
        unreadCount,
      }),
    );

    return NextResponse.json({
      ok: result.sent > 0,
      sent: result.sent,
      failed: result.failed,
      removed: result.removed,
      ...(result.sent === 0 && result.failed > 0 && result.lastError
        ? { error: result.lastError }
        : {}),
    });
  } catch (error) {
    if (error instanceof Response) return error;
    console.error("[POST /api/push/test]", error);
    return NextResponse.json(
      { error: "Failed to send test push notification" },
      { status: 500 },
    );
  }
}
