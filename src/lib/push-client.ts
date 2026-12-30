"use client";

import { urlBase64ToUint8Array } from "@/lib/push-utils";

export const PUSH_SW_PATH = "/sw.js";

function getNavigatorWithBadge(): Navigator & {
  setAppBadge?: (count?: number) => Promise<void>;
  clearAppBadge?: () => Promise<void>;
} {
  return navigator as Navigator & {
    setAppBadge?: (count?: number) => Promise<void>;
    clearAppBadge?: () => Promise<void>;
  };
}

const SW_READY_TIMEOUT_MS = 10_000;

export async function registerPushServiceWorker(): Promise<ServiceWorkerRegistration> {
  const registration = await navigator.serviceWorker.register(PUSH_SW_PATH, {
    scope: "/",
    updateViaCache: "none",
  });
  if (registration.active) {
    return registration;
  }
  return new Promise<ServiceWorkerRegistration>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(new Error("Service worker activation timed out"));
    }, SW_READY_TIMEOUT_MS);
    navigator.serviceWorker.ready.then(
      (ready) => {
        window.clearTimeout(timer);
        resolve(ready);
      },
      (error) => {
        window.clearTimeout(timer);
        reject(error);
      },
    );
  });
}

export async function getCurrentPushSubscription(): Promise<PushSubscription | null> {
  if (
    typeof window === "undefined" ||
    !("serviceWorker" in navigator) ||
    !("PushManager" in window)
  ) {
    return null;
  }
  const existing =
    (await navigator.serviceWorker.getRegistration("/")) ??
    (await navigator.serviceWorker.getRegistration());
  if (!existing?.pushManager) return null;
  return existing.pushManager.getSubscription();
}

function keysEqual(a: ArrayBuffer | null, b: Uint8Array): boolean {
  if (!a || a.byteLength !== b.byteLength) return false;
  const view = new Uint8Array(a);
  for (let i = 0; i < view.length; i += 1) {
    if (view[i] !== b[i]) return false;
  }
  return true;
}

export type SubscribeResult =
  | { status: "subscribed"; endpoint: string; subscription: unknown }
  | { status: "denied" }
  | { status: "error"; message?: string };

export async function subscribeBrowserToPush(
  publicKey: string,
): Promise<SubscribeResult> {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    return { status: "denied" };
  }

  const registration = await registerPushServiceWorker();
  const applicationServerKey = urlBase64ToUint8Array(publicKey);

  let pushSub = await registration.pushManager.getSubscription();
  if (
    pushSub &&
    !keysEqual(pushSub.options?.applicationServerKey ?? null, applicationServerKey)
  ) {
    await pushSub.unsubscribe().catch(() => {});
    pushSub = null;
  }

  if (!pushSub) {
    pushSub = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey,
    });
  }

  const json = pushSub.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
    return { status: "error", message: "Incomplete push subscription" };
  }

  const res = await fetch("/api/push/subscriptions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      endpoint: json.endpoint,
      keys: {
        p256dh: json.keys.p256dh,
        auth: json.keys.auth,
      },
    }),
  });

  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    return {
      status: "error",
      message: typeof data.error === "string" ? data.error : undefined,
    };
  }

  const data = await res.json();
  return {
    status: "subscribed",
    endpoint: json.endpoint,
    subscription: data.subscription,
  };
}

export async function unsubscribeBrowserFromPush(): Promise<{
  ok: boolean;
  endpoint: string | null;
}> {
  const sub = await getCurrentPushSubscription();
  const endpoint = sub?.endpoint ?? null;
  if (sub) {
    await sub.unsubscribe().catch(() => {});
  }
  if (!endpoint) {
    return { ok: true, endpoint: null };
  }

  const res = await fetch("/api/push/subscriptions", {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ endpoint }),
  });

  return { ok: res.ok, endpoint };
}

export async function unregisterCurrentDeviceOnServer(): Promise<void> {
  try {
    const sub = await getCurrentPushSubscription();
    if (!sub?.endpoint) return;
    await fetch("/api/push/subscriptions", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ endpoint: sub.endpoint }),
    }).catch(() => {});
    await sub.unsubscribe().catch(() => {});
  } catch {
    // Best-effort cleanup during sign-out.
  }
}

export async function syncExistingPushSubscription(): Promise<void> {
  if (
    typeof window === "undefined" ||
    !("serviceWorker" in navigator) ||
    !("PushManager" in window) ||
    typeof Notification === "undefined" ||
    Notification.permission !== "granted"
  ) {
    return;
  }

  try {
    const currentSub = await getCurrentPushSubscription();
    if (!currentSub) return;

    const registration = await registerPushServiceWorker();
    const res = await fetch("/api/push/subscriptions", {
      cache: "no-store",
    });
    if (!res.ok) return;

    const data = (await res.json()) as {
      configured?: boolean;
      publicKey?: string | null;
      subscriptions?: Array<{ endpoint: string }>;
    };
    if (!data.configured || !data.publicKey) return;

    const applicationServerKey = urlBase64ToUint8Array(data.publicKey);
    const hasMatchingKey = keysEqual(
      currentSub.options?.applicationServerKey ?? null,
      applicationServerKey,
    );
    const alreadyRegistered = Boolean(
      data.subscriptions?.some((s) => s.endpoint === currentSub.endpoint),
    );
    if (hasMatchingKey && alreadyRegistered) return;

    let nextSub: PushSubscription = currentSub;
    if (!hasMatchingKey) {
      await currentSub.unsubscribe().catch(() => {});
      nextSub = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey,
      });
    }

    const json = nextSub.toJSON();
    if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) return;

    await fetch("/api/push/subscriptions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        endpoint: json.endpoint,
        keys: {
          p256dh: json.keys.p256dh,
          auth: json.keys.auth,
        },
      }),
    });
  } catch {
    // Silent best-effort sync; never interrupt navigation or prompt the user.
  }
}

export function syncAppBadge(unreadCount: number): void {
  if (typeof navigator === "undefined") return;
  const nav = getNavigatorWithBadge();
  try {
    if (unreadCount > 0 && typeof nav.setAppBadge === "function") {
      void nav.setAppBadge(unreadCount).catch(() => {});
    } else if (unreadCount <= 0 && typeof nav.clearAppBadge === "function") {
      void nav.clearAppBadge().catch(() => {});
    }
  } catch {
    // Ignore unsupported badge API errors.
  }
}
