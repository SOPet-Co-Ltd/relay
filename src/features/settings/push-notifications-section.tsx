"use client";

import { useCallback, useEffect, useState } from "react";
import { formatDistanceToNow } from "date-fns";
import { enUS, th } from "date-fns/locale";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  SettingsRow,
  SettingsSection,
} from "@/features/settings/settings-primitives";
import { useLocale } from "@/i18n/locale-provider";
import {
  getCurrentPushSubscription,
  subscribeBrowserToPush,
  unsubscribeBrowserFromPush,
} from "@/lib/push-client";
import {
  detectPushEnvironment,
  type PushEnvironmentStatus,
} from "@/lib/push-utils";
import { cn } from "@/lib/utils";

type PushDevice = {
  id: string;
  endpoint: string;
  deviceLabel: string;
  createdAt: string;
  lastUsedAt: string | null;
};

type SubscriptionsResponse = {
  configured?: boolean;
  publicKey?: string | null;
  subscriptions?: PushDevice[];
};

function readBrowserEnvironment(): PushEnvironmentStatus {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return "unsupported";
  }
  const nav = navigator as Navigator & { standalone?: boolean };
  const isStandalone =
    Boolean(window.matchMedia?.("(display-mode: standalone)")?.matches) ||
    nav.standalone === true;
  const hasNotification = typeof Notification !== "undefined";

  return detectPushEnvironment({
    hasServiceWorker: "serviceWorker" in navigator,
    hasPushManager: "PushManager" in window,
    hasNotification,
    isSecureContext: Boolean(window.isSecureContext),
    userAgent: navigator.userAgent ?? "",
    maxTouchPoints: navigator.maxTouchPoints ?? 0,
    isStandalone,
    permission: hasNotification ? Notification.permission : undefined,
  });
}

export function PushNotificationsSection() {
  const { t, locale } = useLocale();
  const dateLocale = locale === "th" ? th : enUS;

  const [loading, setLoading] = useState(true);
  const [envStatus, setEnvStatus] =
    useState<PushEnvironmentStatus>("unsupported");
  const [configured, setConfigured] = useState(false);
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [devices, setDevices] = useState<PushDevice[]>([]);
  const [currentEndpoint, setCurrentEndpoint] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<
    "enable" | "disable" | "test" | string | null
  >(null);

  const applySnapshot = useCallback(
    (
      nextEnv: PushEnvironmentStatus,
      localEndpoint: string | null,
      data: SubscriptionsResponse | null,
    ) => {
      setEnvStatus(nextEnv);
      setCurrentEndpoint(localEndpoint);
      if (data) {
        setConfigured(Boolean(data.configured));
        setPublicKey(
          typeof data.publicKey === "string" && data.publicKey.trim()
            ? data.publicKey
            : null,
        );
        setDevices(Array.isArray(data.subscriptions) ? data.subscriptions : []);
      }
      setLoading(false);
    },
    [],
  );

  const fetchSnapshot = useCallback(async () => {
    const nextEnv = readBrowserEnvironment();
    const [res, localSub] = await Promise.all([
      fetch("/api/push/subscriptions"),
      getCurrentPushSubscription().catch(() => null),
    ]);
    const localEndpoint = localSub?.endpoint ?? null;
    const data = res.ok ? ((await res.json()) as SubscriptionsResponse) : null;
    return { nextEnv, localEndpoint, data };
  }, []);

  const loadState = useCallback(async () => {
    try {
      const { nextEnv, localEndpoint, data } = await fetchSnapshot();
      applySnapshot(nextEnv, localEndpoint, data);
    } catch {
      setLoading(false);
    }
  }, [applySnapshot, fetchSnapshot]);

  useEffect(() => {
    let cancelled = false;
    void fetchSnapshot()
      .then(({ nextEnv, localEndpoint, data }) => {
        if (cancelled) return;
        applySnapshot(nextEnv, localEndpoint, data);
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [applySnapshot, fetchSnapshot]);

  const isSubscribedOnDevice = Boolean(
    currentEndpoint && devices.some((d) => d.endpoint === currentEndpoint),
  );

  async function handleEnable() {
    if (!publicKey) return;
    setBusyAction("enable");
    try {
      const result = await subscribeBrowserToPush(publicKey);
      if (result.status === "denied") {
        setEnvStatus("denied");
        toast.error(t("settings.pushPermissionDeniedToast"));
        return;
      }
      if (result.status === "error") {
        toast.error(result.message || t("settings.pushEnableError"));
        return;
      }
      toast.success(t("settings.pushEnabledToast"));
      await loadState();
    } catch {
      toast.error(t("settings.pushEnableError"));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDisable() {
    setBusyAction("disable");
    try {
      const result = await unsubscribeBrowserFromPush();
      if (!result.ok) {
        toast.error(t("settings.pushDisableError"));
        return;
      }
      toast.success(t("settings.pushDisabledToast"));
      await loadState();
    } catch {
      toast.error(t("settings.pushDisableError"));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSendTest() {
    setBusyAction("test");
    try {
      const res = await fetch("/api/push/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          currentEndpoint ? { endpoint: currentEndpoint } : {},
        ),
      });
      const data = (await res.json().catch(() => ({}))) as {
        sent?: number;
        error?: string;
      };
      if (!res.ok) {
        toast.error(data.error || t("settings.pushTestFailed"));
        return;
      }
      if ((data.sent ?? 0) > 0) {
        toast.success(t("settings.pushTestSent"));
      } else {
        toast.error(data.error || t("settings.pushTestFailed"));
      }
      await loadState();
    } catch {
      toast.error(t("settings.pushTestFailed"));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRemoveDevice(device: PushDevice) {
    setBusyAction(device.id);
    try {
      if (device.endpoint === currentEndpoint) {
        const result = await unsubscribeBrowserFromPush();
        if (!result.ok) {
          toast.error(t("settings.pushDisableError"));
          return;
        }
      } else {
        const res = await fetch("/api/push/subscriptions", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: device.id }),
        });
        if (!res.ok) {
          toast.error(t("settings.pushDisableError"));
          return;
        }
      }
      toast.success(t("settings.pushDeviceRemoved"));
      await loadState();
    } catch {
      toast.error(t("settings.pushDisableError"));
    } finally {
      setBusyAction(null);
    }
  }

  let statusLabel = t("settings.pushStatusDisabled");
  let statusDotClass = "bg-[var(--muted)]";
  let statusChipClass = "bg-[var(--surface)] text-[var(--muted)]";
  let hint: string | null = null;

  if (!configured) {
    statusLabel = t("settings.pushStatusNotConfigured");
    hint = t("settings.pushNotConfiguredHint");
  } else if (envStatus === "ios_install_required") {
    statusLabel = t("settings.pushStatusIosInstall");
    statusDotClass = "bg-[var(--primary)]";
    statusChipClass = "bg-[var(--primary-soft)] text-[var(--primary)]";
    hint = t("settings.pushIosSteps");
  } else if (envStatus === "insecure_context") {
    statusLabel = t("settings.pushStatusInsecure");
    statusDotClass = "bg-[var(--danger)]";
    statusChipClass = "bg-[var(--danger-soft)] text-[var(--danger)]";
    hint = t("settings.pushInsecureHint");
  } else if (envStatus === "unsupported") {
    statusLabel = t("settings.pushStatusUnsupported");
    hint = t("settings.pushUnsupportedHint");
  } else if (envStatus === "denied") {
    statusLabel = t("settings.pushStatusBlocked");
    statusDotClass = "bg-[var(--danger)]";
    statusChipClass = "bg-[var(--danger-soft)] text-[var(--danger)]";
    hint = t("settings.pushBlockedHint");
  } else if (isSubscribedOnDevice) {
    statusLabel = t("settings.pushStatusEnabled");
    statusDotClass = "bg-[var(--success)]";
    statusChipClass = "bg-[var(--success-soft)] text-[var(--success)]";
  }

  const canEnable = configured && Boolean(publicKey) && envStatus === "ready";

  return (
    <SettingsSection
      title={t("settings.pushTitle")}
      description={t("settings.pushSubtitle")}
      aside={
        loading ? null : (
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-[var(--radius-chip)] px-2 py-1 text-[11px] font-medium leading-normal",
              statusChipClass,
            )}
          >
            <span
              className={cn("h-1.5 w-1.5 shrink-0 rounded-full", statusDotClass)}
              aria-hidden="true"
            />
            {statusLabel}
          </span>
        )
      }
    >
      <SettingsRow
        label={t("settings.pushThisDeviceLabel")}
        description={hint ?? t("settings.pushThisDeviceHint")}
        align="start"
      >
        <div className="flex flex-wrap items-center gap-2 sm:justify-end">
          {loading ? (
            <span className="text-[12px] text-[var(--muted)]">
              {t("common.loading")}
            </span>
          ) : isSubscribedOnDevice ? (
            <>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={busyAction !== null || !configured}
                onClick={handleSendTest}
              >
                {busyAction === "test"
                  ? t("settings.pushSendingTest")
                  : t("settings.pushSendTest")}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busyAction !== null}
                onClick={handleDisable}
              >
                {busyAction === "disable"
                  ? t("settings.pushDisabling")
                  : t("settings.pushDisable")}
              </Button>
            </>
          ) : (
            <Button
              type="button"
              size="sm"
              disabled={!canEnable || busyAction !== null}
              onClick={handleEnable}
            >
              {busyAction === "enable"
                ? t("settings.pushEnabling")
                : t("settings.pushEnable")}
            </Button>
          )}
        </div>
      </SettingsRow>

      {devices.length > 0 ? (
        <div className="px-4 py-3.5 sm:px-5">
          <p className="mb-2.5 text-[12px] font-medium text-[var(--muted)]">
            {t("settings.pushDevicesTitle")}
          </p>
          <ul className="divide-y divide-[var(--border)] rounded-[var(--radius-control)] border border-[var(--border)]">
            {devices.map((device) => {
              const isCurrent = device.endpoint === currentEndpoint;
              const timestamp = device.lastUsedAt ?? device.createdAt;
              const timeText = formatDistanceToNow(new Date(timestamp), {
                addSuffix: true,
                locale: dateLocale,
              });
              return (
                <li
                  key={device.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-[13px] font-medium text-[var(--ink)]">
                        {device.deviceLabel || "Web browser"}
                      </span>
                      {isCurrent ? (
                        <Badge className="bg-[var(--primary-soft)] text-[var(--primary)]">
                          {t("settings.pushThisDevice")}
                        </Badge>
                      ) : null}
                    </div>
                    <p className="text-[12px] text-[var(--muted)]">
                      {device.lastUsedAt
                        ? t("settings.pushLastUsed", { when: timeText })
                        : t("settings.pushAdded", { when: timeText })}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={busyAction !== null}
                    onClick={() => handleRemoveDevice(device)}
                  >
                    {t("settings.pushRemoveDevice")}
                  </Button>
                </li>
              );
            })}
          </ul>
        </div>
      ) : !loading && configured ? (
        <div className="px-4 py-3 text-[12px] text-[var(--muted)] sm:px-5">
          {t("settings.pushDevicesEmpty")}
        </div>
      ) : null}
    </SettingsSection>
  );
}
