import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LocaleProvider } from "@/i18n/locale-provider";
import en from "@/i18n/messages/en";
import { PushNotificationsSection } from "@/features/settings/push-notifications-section";

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

const mockSubscribe = vi.fn();
const mockGetCurrent = vi.fn();
const mockUnsubscribe = vi.fn();

vi.mock("@/lib/push-client", () => ({
  subscribeBrowserToPush: (...args: unknown[]) => mockSubscribe(...args),
  getCurrentPushSubscription: (...args: unknown[]) => mockGetCurrent(...args),
  unsubscribeBrowserFromPush: (...args: unknown[]) => mockUnsubscribe(...args),
}));

function renderSection() {
  return render(
    <LocaleProvider initialLocale="en" initialMessages={en}>
      <PushNotificationsSection />
    </LocaleProvider>,
  );
}

const originalUserAgent = navigator.userAgent;

function setBrowserEnv(options: {
  userAgent?: string;
  permission?: NotificationPermission;
  secure?: boolean;
  standalone?: boolean;
  hasPushManager?: boolean;
  hasServiceWorker?: boolean;
}) {
  Object.defineProperty(navigator, "userAgent", {
    configurable: true,
    value: options.userAgent ?? "Mozilla/5.0 (Macintosh; Intel Mac OS X) Chrome/131.0.0.0",
  });
  Object.defineProperty(window, "isSecureContext", {
    configurable: true,
    value: options.secure ?? true,
  });
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: vi.fn().mockReturnValue({
      matches: Boolean(options.standalone),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }),
  });
  if (options.hasPushManager === false) {
    // @ts-expect-error test cleanup
    delete window.PushManager;
  } else {
    Object.defineProperty(window, "PushManager", {
      configurable: true,
      value: function MockPushManager() {},
    });
  }
  if (options.hasServiceWorker === false) {
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: undefined,
    });
  } else {
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: {
        getRegistration: vi.fn().mockResolvedValue(null),
      },
    });
  }
  Object.defineProperty(window, "Notification", {
    configurable: true,
    value: {
      permission: options.permission ?? "default",
      requestPermission: vi.fn().mockResolvedValue("granted"),
    },
  });
}

describe("PushNotificationsSection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetCurrent.mockResolvedValue(null);
    setBrowserEnv({});
  });

  afterEach(() => {
    cleanup();
    Object.defineProperty(navigator, "userAgent", {
      configurable: true,
      value: originalUserAgent,
    });
  });

  it("renders iOS Home Screen install instructions when on non-standalone iOS", async () => {
    setBrowserEnv({
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) Safari/604.1",
      standalone: false,
      hasPushManager: false,
    });
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        configured: true,
        publicKey: "test-pub-key",
        subscriptions: [],
      }),
    }) as unknown as typeof fetch;

    renderSection();
    await waitFor(() => {
      expect(screen.getByText("Add to Home Screen")).toBeTruthy();
    });
    expect(screen.getByText(/Share and choose Add to Home Screen/i)).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "Enable push on this device" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });

  it("renders blocked hint when notification permission is denied", async () => {
    setBrowserEnv({ permission: "denied" });
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        configured: true,
        publicKey: "test-pub-key",
        subscriptions: [],
      }),
    }) as unknown as typeof fetch;

    renderSection();
    await waitFor(() => {
      expect(screen.getByText("Blocked")).toBeTruthy();
    });
    expect(screen.getByText(/Notifications are blocked in this browser/i)).toBeTruthy();
  });

  it("renders unavailable notice when server is not configured", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        configured: false,
        publicKey: null,
        subscriptions: [],
      }),
    }) as unknown as typeof fetch;

    renderSection();
    await waitFor(() => {
      expect(screen.getByText("Unavailable")).toBeTruthy();
    });
    expect(screen.getByText(/not configured on this server/i)).toBeTruthy();
  });

  it("subscribes, sends a test push, and removes a connected device", async () => {
    let subscriptions: Array<{
      id: string;
      endpoint: string;
      deviceLabel: string;
      createdAt: string;
      lastUsedAt: string | null;
    }> = [];
    let currentEndpoint: string | null = null;

    mockGetCurrent.mockImplementation(async () =>
      currentEndpoint ? { endpoint: currentEndpoint } : null,
    );
    mockSubscribe.mockImplementation(async () => {
      currentEndpoint = "https://push.example/sub-1";
      subscriptions = [
        {
          id: "sub-1",
          endpoint: currentEndpoint,
          deviceLabel: "Chrome on macOS",
          createdAt: new Date().toISOString(),
          lastUsedAt: new Date().toISOString(),
        },
      ];
      return {
        status: "subscribed",
        endpoint: currentEndpoint,
        subscription: subscriptions[0],
      };
    });

    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/push/subscriptions" && (!init || !init.method)) {
        return {
          ok: true,
          json: async () => ({
            configured: true,
            publicKey: "test-pub-key",
            subscriptions,
          }),
        };
      }
      if (url === "/api/push/test") {
        return {
          ok: true,
          json: async () => ({ ok: true, sent: 1, failed: 0, removed: 0 }),
        };
      }
      if (url === "/api/push/subscriptions" && init?.method === "DELETE") {
        subscriptions = [];
        currentEndpoint = null;
        return { ok: true, json: async () => ({ ok: true, deleted: 1 }) };
      }
      return { ok: true, json: async () => ({}) };
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    renderSection();
    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Enable push on this device" }),
      ).toBeTruthy();
    });

    fireEvent.click(
      screen.getByRole("button", { name: "Enable push on this device" }),
    );
    await waitFor(() => {
      expect(screen.getByText("Enabled")).toBeTruthy();
    });
    expect(screen.getByText("Chrome on macOS")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Send test push" }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/push/test",
        expect.objectContaining({ method: "POST" }),
      );
    });

    mockUnsubscribe.mockImplementationOnce(async () => {
      subscriptions = [];
      currentEndpoint = null;
      return { ok: true, endpoint: "https://push.example/sub-1" };
    });
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    await waitFor(() => {
      expect(mockUnsubscribe).toHaveBeenCalled();
    });
  });
});
