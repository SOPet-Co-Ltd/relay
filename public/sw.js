self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

function sanitizeTargetUrl(raw) {
  if (typeof raw !== "string" || !raw.trim()) return "/projects";
  const trimmed = raw.trim();
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed, self.location.origin);
    if (parsed.origin === self.location.origin) {
      return `${parsed.pathname}${parsed.search}${parsed.hash}`;
    }
  } catch {
    // Fall through to default route.
  }
  return "/projects";
}

self.addEventListener("push", (event) => {
  let payload = {
    title: "Relay",
    body: "You have a new notification.",
    url: "/projects",
    icon: "/pwa-icon/192.png",
    badge: "/pwa-icon/badge-72.png",
    tag: undefined,
    notificationId: undefined,
    unreadCount: undefined,
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed === "object") {
        payload = {
          ...payload,
          ...parsed,
        };
      }
    } catch {
      const text = event.data.text();
      if (text) {
        payload.body = text;
      }
    }
  }

  const targetUrl = sanitizeTargetUrl(payload.url);
  const tag =
    typeof payload.tag === "string" && payload.tag.trim()
      ? payload.tag.trim()
      : undefined;

  const showPromise = self.registration.showNotification(
    String(payload.title || "Relay"),
    {
      body: String(payload.body || ""),
      icon: payload.icon || "/pwa-icon/192.png",
      badge: payload.badge || "/pwa-icon/badge-72.png",
      ...(tag ? { tag, renotify: true } : {}),
      data: {
        url: targetUrl,
        notificationId: payload.notificationId ?? null,
      },
    },
  );

  const badgePromise = (async () => {
    if (
      typeof payload.unreadCount === "number" &&
      Number.isFinite(payload.unreadCount) &&
      self.navigator &&
      typeof self.navigator.setAppBadge === "function"
    ) {
      try {
        if (payload.unreadCount > 0) {
          await self.navigator.setAppBadge(payload.unreadCount);
        } else if (typeof self.navigator.clearAppBadge === "function") {
          await self.navigator.clearAppBadge();
        }
      } catch {
        // Ignore unsupported badge errors.
      }
    }
  })();

  const broadcastPromise = self.clients
    .matchAll({ type: "window", includeUncontrolled: true })
    .then((clients) => {
      for (const client of clients) {
        client.postMessage({
          type: "RELAY_PUSH_RECEIVED",
          notificationId: payload.notificationId ?? null,
          unreadCount:
            typeof payload.unreadCount === "number"
              ? payload.unreadCount
              : undefined,
        });
      }
    })
    .catch(() => {});

  event.waitUntil(Promise.all([showPromise, badgePromise, broadcastPromise]));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = sanitizeTargetUrl(event.notification?.data?.url);
  const fullTargetUrl = new URL(targetUrl, self.location.origin).href;
  const notificationId = event.notification?.data?.notificationId;

  const markReadAndNotifyPromise =
    typeof notificationId === "string" && notificationId
      ? fetch("/api/notifications", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ ids: [notificationId] }),
        })
          .catch(() => {})
          .then(() =>
            self.clients
              .matchAll({ type: "window", includeUncontrolled: true })
              .then((clients) => {
                for (const client of clients) {
                  try {
                    client.postMessage({
                      type: "RELAY_NOTIFICATION_READ",
                      notificationId,
                    });
                  } catch {
                    // Ignore closed client messaging errors.
                  }
                }
              })
              .catch(() => {}),
          )
      : Promise.resolve();

  const focusPromise = self.clients
    .matchAll({ type: "window", includeUncontrolled: true })
    .then(async (clientList) => {
      for (const client of clientList) {
        try {
          const clientUrl = new URL(client.url);
          if (clientUrl.origin === self.location.origin) {
            if (client.url === fullTargetUrl && typeof client.focus === "function") {
              return client.focus();
            }
            if ("navigate" in client && typeof client.navigate === "function") {
              try {
                const navigated = await client.navigate(fullTargetUrl);
                if (navigated && typeof navigated.focus === "function") {
                  return navigated.focus();
                }
              } catch {
                // Fall back to focusing or opening a new window.
              }
            }
            if (typeof client.focus === "function") {
              return client.focus();
            }
          }
        } catch {
          // Skip invalid client URL.
        }
      }
      return self.clients.openWindow(fullTargetUrl);
    });

  event.waitUntil(Promise.all([markReadAndNotifyPromise, focusPromise]));
});

self.addEventListener("pushsubscriptionchange", (event) => {
  const options = event.oldSubscription && event.oldSubscription.options;
  if (!options || !options.applicationServerKey) {
    return;
  }

  event.waitUntil(
    self.registration.pushManager
      .subscribe({
        userVisibleOnly: true,
        applicationServerKey: options.applicationServerKey,
      })
      .then((newSubscription) => {
        const json = newSubscription.toJSON();
        if (!json || !json.endpoint || !json.keys) return undefined;
        return fetch("/api/push/subscriptions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            endpoint: json.endpoint,
            keys: json.keys,
          }),
        });
      })
      .catch(() => {
        // Ignore background resubscription failures when signed out or offline.
      }),
  );
});
