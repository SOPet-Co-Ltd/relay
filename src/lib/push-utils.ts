import { localizeNotification } from "@/i18n/localize-notification";
import en from "@/i18n/messages/en";
import th from "@/i18n/messages/th";
import { translate, type MessageTree } from "@/i18n/t";

export const DEFAULT_VAPID_SUBJECT = "mailto:no-reply@relay.app";
export const PUSH_ICON_URL = "/pwa-icon/192.png";
export const PUSH_BADGE_URL = "/pwa-icon/badge-72.png";

export type NotificationLinkSource = {
  taskId?: string | null;
  ticketId?: string | null;
  backlogItemId?: string | null;
  issueId?: string | null;
  task?: { id: string } | null;
  ticket?: { id: string } | null;
  backlogItem?: { id: string } | null;
  issue?: { id: string } | null;
};

export function notificationHref(n: NotificationLinkSource): string {
  const taskId = n.task?.id ?? n.taskId;
  if (taskId) return `/tasks/${taskId}`;
  const ticketId = n.ticket?.id ?? n.ticketId;
  if (ticketId) return `/tickets/${ticketId}`;
  const backlogItemId = n.backlogItem?.id ?? n.backlogItemId;
  if (backlogItemId) return `/backlog/${backlogItemId}`;
  const issueId = n.issue?.id ?? n.issueId;
  if (issueId) return `/issues/${issueId}`;
  return "/projects";
}

function isPrivateOrLocalIpv4(host: string): boolean {
  const parts = host.split(".");
  if (parts.length !== 4) return false;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const [a, b] = nums;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

function isPrivateOrLocalIpv6(rawHost: string): boolean {
  const host = rawHost.startsWith("[") && rawHost.endsWith("]")
    ? rawHost.slice(1, -1).toLowerCase()
    : rawHost.toLowerCase();
  if (!host.includes(":")) return false;
  if (host === "::" || host === "::1") return true;
  if (host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80:")) {
    return true;
  }
  if (host.startsWith("::ffff:")) {
    const mapped = host.slice("::ffff:".length);
    if (isPrivateOrLocalIpv4(mapped)) return true;
    const hexParts = mapped.split(":");
    if (hexParts.length === 2) {
      const hi = Number.parseInt(hexParts[0], 16);
      const lo = Number.parseInt(hexParts[1], 16);
      if (Number.isFinite(hi) && Number.isFinite(lo)) {
        const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
        if (isPrivateOrLocalIpv4(ipv4)) return true;
      }
    }
  }
  return false;
}

export function isValidPushEndpoint(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:") return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.trim().toLowerCase();
    if (!host) return false;
    if (
      host === "localhost" ||
      host.endsWith(".localhost") ||
      host.endsWith(".local") ||
      host.endsWith(".internal")
    ) {
      return false;
    }
    if (isPrivateOrLocalIpv4(host) || isPrivateOrLocalIpv6(host)) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function describePushDevice(userAgent: string): string {
  const ua = userAgent.trim();
  if (!ua) return "Web browser";

  let os = "";
  if (/iPhone|iPad|iPod/i.test(ua)) {
    os = "iOS";
  } else if (/Android/i.test(ua)) {
    os = "Android";
  } else if (/Windows NT/i.test(ua)) {
    os = "Windows";
  } else if (/Macintosh|Mac OS X/i.test(ua)) {
    os = "macOS";
  } else if (/CrOS/i.test(ua)) {
    os = "ChromeOS";
  } else if (/Linux/i.test(ua)) {
    os = "Linux";
  }

  let browser = "";
  if (/\bEdg(?:A|iOS)?\/|\bEdge\//i.test(ua)) {
    browser = "Edge";
  } else if (/OPR\/|Opera/i.test(ua)) {
    browser = "Opera";
  } else if (/SamsungBrowser/i.test(ua)) {
    browser = "Samsung Internet";
  } else if (/CriOS/i.test(ua)) {
    browser = "Chrome";
  } else if (/FxiOS/i.test(ua)) {
    browser = "Firefox";
  } else if (/Firefox\//i.test(ua)) {
    browser = "Firefox";
  } else if (/Chrome\//i.test(ua) && !/Chromium/i.test(ua)) {
    browser = "Chrome";
  } else if (/Chromium/i.test(ua)) {
    browser = "Chromium";
  } else if (/Safari\//i.test(ua)) {
    browser = "Safari";
  }

  if (browser && os) return `${browser} on ${os}`;
  if (browser) return browser;
  if (os) return `Browser on ${os}`;
  return "Web browser";
}

export function normalizeVapidSubject(raw?: string | null): string {
  const trimmed = raw?.trim();
  if (!trimmed) return DEFAULT_VAPID_SUBJECT;
  if (trimmed.startsWith("mailto:") || trimmed.startsWith("https://")) {
    return trimmed;
  }
  return DEFAULT_VAPID_SUBJECT;
}

export type PushPayloadInput = {
  type?: string;
  title: string;
  body: string;
  url: string;
  notificationId?: string;
  locale?: string | null;
  unreadCount?: number;
};

export type PushPayload = {
  title: string;
  body: string;
  url: string;
  icon: string;
  badge: string;
  tag?: string;
  notificationId?: string;
  unreadCount?: number;
};

export function buildPushPayload(args: PushPayloadInput): PushPayload {
  const messages = (args.locale === "th" ? th : en) as unknown as MessageTree;
  const t = (key: string, params?: Record<string, string | number>) =>
    translate(messages, key, params);

  const localized = localizeNotification(
    {
      type: args.type,
      title: args.title,
      body: args.body,
    },
    t,
  );

  const tag = args.notificationId
    ? `relay-${args.notificationId}`
    : args.type
      ? `relay-${args.type.toLowerCase()}`
      : undefined;

  return {
    title: localized.title,
    body: localized.body,
    url: args.url || "/projects",
    icon: PUSH_ICON_URL,
    badge: PUSH_BADGE_URL,
    ...(tag ? { tag } : {}),
    ...(args.notificationId ? { notificationId: args.notificationId } : {}),
    ...(typeof args.unreadCount === "number"
      ? { unreadCount: args.unreadCount }
      : {}),
  };
}

export function urlBase64ToUint8Array(
  base64String: string,
): Uint8Array<ArrayBuffer> {
  const cleaned = base64String.trim();
  const padding = "=".repeat((4 - (cleaned.length % 4)) % 4);
  const base64 = (cleaned + padding).replace(/-/g, "+").replace(/_/g, "/");

  let rawBytes: number[];
  if (typeof globalThis.atob === "function") {
    const rawData = globalThis.atob(base64);
    rawBytes = Array.from({ length: rawData.length }, (_, i) =>
      rawData.charCodeAt(i),
    );
  } else {
    const buf = Buffer.from(base64, "base64");
    rawBytes = Array.from(buf);
  }

  const buffer = new ArrayBuffer(rawBytes.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawBytes.length; i += 1) {
    outputArray[i] = rawBytes[i];
  }
  return outputArray;
}

export type PushEnvironmentStatus =
  | "ios_install_required"
  | "insecure_context"
  | "unsupported"
  | "denied"
  | "ready";

export function detectPushEnvironment(env: {
  hasServiceWorker: boolean;
  hasPushManager: boolean;
  hasNotification: boolean;
  isSecureContext: boolean;
  userAgent: string;
  maxTouchPoints?: number;
  isStandalone: boolean;
  permission?: NotificationPermission;
}): PushEnvironmentStatus {
  const ua = env.userAgent ?? "";
  const isIos =
    /iPhone|iPad|iPod/i.test(ua) ||
    (/Macintosh/i.test(ua) && (env.maxTouchPoints ?? 0) > 1);

  if (isIos && !env.isStandalone) {
    return "ios_install_required";
  }
  if (!env.isSecureContext) {
    return "insecure_context";
  }
  if (!env.hasServiceWorker || !env.hasPushManager || !env.hasNotification) {
    return "unsupported";
  }
  if (env.permission === "denied") {
    return "denied";
  }
  return "ready";
}
