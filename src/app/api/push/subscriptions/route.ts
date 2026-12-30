import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { describePushDevice, isValidPushEndpoint } from "@/lib/push-utils";
import { requireSession } from "@/lib/session";
import { getVapidPublicKey, isWebPushConfigured } from "@/lib/web-push";

const MAX_SUBSCRIPTIONS_PER_USER = 25;

const subscribeSchema = z.object({
  endpoint: z
    .string()
    .trim()
    .url()
    .max(2048)
    .refine((value) => isValidPushEndpoint(value), {
      message: "Push endpoint must be a public HTTPS URL",
    }),
  keys: z.object({
    p256dh: z.string().trim().min(16).max(512),
    auth: z.string().trim().min(8).max(256),
  }),
  deviceLabel: z.string().trim().max(120).optional(),
});

const unsubscribeSchema = z
  .object({
    id: z.string().trim().min(1).optional(),
    endpoint: z.string().trim().min(1).max(2048).optional(),
  })
  .refine((value) => Boolean(value.id || value.endpoint), {
    message: "Provide id or endpoint",
  });

export async function GET() {
  try {
    const user = await requireSession();
    const subscriptions = await prisma.pushSubscription.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        endpoint: true,
        deviceLabel: true,
        createdAt: true,
        lastUsedAt: true,
      },
    });

    return NextResponse.json(
      {
        configured: isWebPushConfigured(),
        publicKey: getVapidPublicKey(),
        subscriptions,
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    if (error instanceof Response) return error;
    console.error("[GET /api/push/subscriptions]", error);
    return NextResponse.json(
      { error: "Failed to load push subscriptions" },
      { status: 500 },
    );
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireSession();
    if (!isWebPushConfigured()) {
      return NextResponse.json(
        { error: "Web push is not configured on the server" },
        { status: 503 },
      );
    }

    const body = await req.json().catch(() => null);
    const parsed = subscribeSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.flatten() },
        { status: 400 },
      );
    }

    const userAgent = (req.headers.get("user-agent") ?? "").slice(0, 500);
    const deviceLabel =
      parsed.data.deviceLabel?.trim() || describePushDevice(userAgent);

    const subscription = await prisma.pushSubscription.upsert({
      where: { endpoint: parsed.data.endpoint },
      create: {
        userId: user.id,
        endpoint: parsed.data.endpoint,
        p256dh: parsed.data.keys.p256dh,
        auth: parsed.data.keys.auth,
        userAgent,
        deviceLabel,
        lastUsedAt: new Date(),
      },
      update: {
        userId: user.id,
        p256dh: parsed.data.keys.p256dh,
        auth: parsed.data.keys.auth,
        userAgent,
        deviceLabel,
        lastUsedAt: new Date(),
      },
      select: {
        id: true,
        endpoint: true,
        deviceLabel: true,
        createdAt: true,
        lastUsedAt: true,
      },
    });

    const stale = await prisma.pushSubscription.findMany({
      where: { userId: user.id },
      orderBy: [{ lastUsedAt: "desc" }, { createdAt: "desc" }],
      skip: MAX_SUBSCRIPTIONS_PER_USER,
      select: { id: true },
    });
    if (stale.length > 0) {
      await prisma.pushSubscription.deleteMany({
        where: { id: { in: stale.map((s) => s.id) } },
      });
    }

    return NextResponse.json({ subscription }, { status: 201 });
  } catch (error) {
    if (error instanceof Response) return error;
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "P2003"
    ) {
      return NextResponse.json(
        { error: "Session is out of date. Please sign out and sign in again." },
        { status: 401 },
      );
    }
    console.error("[POST /api/push/subscriptions]", error);
    return NextResponse.json(
      { error: "Failed to save push subscription" },
      { status: 500 },
    );
  }
}

export async function DELETE(req: Request) {
  try {
    const user = await requireSession();
    const body = await req.json().catch(() => null);
    const parsed = unsubscribeSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.flatten() },
        { status: 400 },
      );
    }

    const result = await prisma.pushSubscription.deleteMany({
      where: {
        userId: user.id,
        ...(parsed.data.id ? { id: parsed.data.id } : {}),
        ...(parsed.data.endpoint ? { endpoint: parsed.data.endpoint } : {}),
      },
    });

    return NextResponse.json({ ok: true, deleted: result.count });
  } catch (error) {
    if (error instanceof Response) return error;
    console.error("[DELETE /api/push/subscriptions]", error);
    return NextResponse.json(
      { error: "Failed to remove push subscription" },
      { status: 500 },
    );
  }
}
