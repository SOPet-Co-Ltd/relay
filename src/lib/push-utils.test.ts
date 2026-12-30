import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildPushPayload,
  DEFAULT_VAPID_SUBJECT,
  describePushDevice,
  detectPushEnvironment,
  isValidPushEndpoint,
  normalizeVapidSubject,
  notificationHref,
  urlBase64ToUint8Array,
} from "./push-utils";

describe("notificationHref", () => {
  it("follows task > ticket > backlogItem > issue priority", () => {
    assert.equal(
      notificationHref({
        taskId: "t1",
        ticketId: "tk1",
        backlogItemId: "b1",
        issueId: "i1",
      }),
      "/tasks/t1",
    );
    assert.equal(
      notificationHref({
        ticket: { id: "tk1" },
        backlogItemId: "b1",
        issueId: "i1",
      }),
      "/tickets/tk1",
    );
    assert.equal(
      notificationHref({
        backlogItem: { id: "b1" },
        issueId: "i1",
      }),
      "/backlog/b1",
    );
    assert.equal(notificationHref({ issueId: "i1" }), "/issues/i1");
    assert.equal(notificationHref({}), "/projects");
  });
});

describe("describePushDevice", () => {
  it("formats desktop and mobile browsers", () => {
    assert.equal(
      describePushDevice(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      ),
      "Chrome on macOS",
    );
    assert.equal(
      describePushDevice(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
      ),
      "Edge on Windows",
    );
    assert.equal(
      describePushDevice(
        "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0",
      ),
      "Firefox on Linux",
    );
    assert.equal(
      describePushDevice(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
      ),
      "Safari on macOS",
    );
    assert.equal(
      describePushDevice(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
      ),
      "Safari on iOS",
    );
    assert.equal(
      describePushDevice(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.0.0 Mobile/15E148 Safari/604.1",
      ),
      "Chrome on iOS",
    );
    assert.equal(
      describePushDevice(
        "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
      ),
      "Chrome on Android",
    );
    assert.equal(
      describePushDevice(
        "Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0",
      ),
      "Firefox on Android",
    );
    assert.equal(
      describePushDevice(
        "Mozilla/5.0 (Linux; Android 14; motorola edge 40) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
      ),
      "Chrome on Android",
    );
    assert.equal(
      describePushDevice(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) EdgiOS/131.0.0.0 Mobile/15E148 Safari/604.1",
      ),
      "Edge on iOS",
    );
    assert.equal(describePushDevice(""), "Web browser");
  });
});

describe("isValidPushEndpoint", () => {
  it("allows public HTTPS push endpoints and rejects local, private, or credentialed URLs", () => {
    assert.equal(
      isValidPushEndpoint("https://fcm.googleapis.com/fcm/send/abc123"),
      true,
    );
    assert.equal(
      isValidPushEndpoint("https://updates.push.services.mozilla.com/wpush/v2/abc"),
      true,
    );
    assert.equal(
      isValidPushEndpoint("https://web.push.apple.com/QAbCdEf"),
      true,
    );
    assert.equal(isValidPushEndpoint("http://fcm.googleapis.com/fcm/send/abc"), false);
    assert.equal(isValidPushEndpoint("https://localhost/push"), false);
    assert.equal(isValidPushEndpoint("https://127.0.0.1/push"), false);
    assert.equal(isValidPushEndpoint("https://10.0.0.1/push"), false);
    assert.equal(isValidPushEndpoint("https://169.254.169.254/latest/meta-data"), false);
    assert.equal(isValidPushEndpoint("https://172.16.0.1/push"), false);
    assert.equal(isValidPushEndpoint("https://192.168.1.10/push"), false);
    assert.equal(isValidPushEndpoint("https://[::1]/push"), false);
    assert.equal(isValidPushEndpoint("https://user:pass@fcm.googleapis.com/push"), false);
  });
});

describe("normalizeVapidSubject", () => {
  it("accepts mailto: and https: and rejects http://localhost", () => {
    assert.equal(
      normalizeVapidSubject("mailto:ops@example.com"),
      "mailto:ops@example.com",
    );
    assert.equal(
      normalizeVapidSubject("https://relay.example.com"),
      "https://relay.example.com",
    );
    assert.equal(
      normalizeVapidSubject("http://localhost:3000"),
      DEFAULT_VAPID_SUBJECT,
    );
    assert.equal(normalizeVapidSubject(""), DEFAULT_VAPID_SUBJECT);
    assert.equal(normalizeVapidSubject(undefined), DEFAULT_VAPID_SUBJECT);
  });
});

describe("buildPushPayload", () => {
  it("localizes notification title and body for en and th", () => {
    const enPayload = buildPushPayload({
      type: "ISSUE_ASSIGNED",
      title: "Issue assigned to you",
      body: 'You were assigned "Fix login"',
      url: "/issues/i1",
      notificationId: "n1",
      locale: "en",
      unreadCount: 3,
    });
    assert.equal(enPayload.title, "Issue assigned to you");
    assert.equal(enPayload.url, "/issues/i1");
    assert.equal(enPayload.tag, "relay-n1");
    assert.equal(enPayload.unreadCount, 3);
    assert.equal(enPayload.icon, "/pwa-icon/192.png");
    assert.equal(enPayload.badge, "/pwa-icon/badge-72.png");

    const thPayload = buildPushPayload({
      type: "ISSUE_ASSIGNED",
      title: "Issue assigned to you",
      body: 'You were assigned "Fix login"',
      url: "/issues/i1",
      notificationId: "n2",
      locale: "th",
    });
    assert.equal(thPayload.title, "มอบหมายปัญหาให้คุณ");
    assert.ok(thPayload.body.includes("Fix login"));
  });

  it("localizes workflow notifications in en and th including notes", () => {
    const prMergedTh = buildPushPayload({
      type: "TASK_PR_MERGED",
      title: "PR merged — deploy UAT pending",
      body: "All linked PRs for RLY-S1-T2 have merged. Deploy UAT and send to QA when ready.",
      url: "/tasks/t1",
      locale: "th",
    });
    assert.equal(prMergedTh.title, "PR merge แล้ว — รอ deploy UAT");
    assert.ok(prMergedTh.body.includes("RLY-S1-T2"));

    const newTicketTh = buildPushPayload({
      type: "ISSUE_CREATED",
      title: "New ticket opened",
      body: 'Alex opened “Checkout broken”',
      url: "/tickets/tk1",
      locale: "th",
    });
    assert.equal(newTicketTh.title, "เปิดทิกเก็ตใหม่");
    assert.equal(newTicketTh.body, "Alex เปิด “Checkout broken”");

    const infoUpdatedEn = buildPushPayload({
      type: "TICKET_NEEDS_INFO",
      title: "Ticket info updated",
      body: 'Alex added info on “Checkout broken”',
      url: "/tickets/tk1",
      locale: "en",
    });
    assert.equal(infoUpdatedEn.title, "Ticket info updated");
    assert.equal(infoUpdatedEn.body, "Alex added info on “Checkout broken”");

    const taskAssignedTh = buildPushPayload({
      type: "ISSUE_ASSIGNED",
      title: "Task assigned to you",
      body: 'PM assigned RLY-S1-T3 (“BL-12”) to you',
      url: "/tasks/t3",
      locale: "th",
    });
    assert.equal(taskAssignedTh.title, "มอบหมายงานให้คุณ");
    assert.ok(taskAssignedTh.body.includes("RLY-S1-T3"));
    assert.ok(taskAssignedTh.body.includes("BL-12"));

    const bugRetestEn = buildPushPayload({
      type: "ISSUE_ASSIGNED",
      title: "Bug ready for retest",
      body: 'RLY-S1-T4 on “BL-9” was sent back to you for QA',
      url: "/tasks/t4",
      locale: "en",
    });
    assert.equal(bugRetestEn.title, "Bug ready for retest");
    assert.equal(
      bugRetestEn.body,
      "RLY-S1-T4 on “BL-9” was sent back to you for QA",
    );

    const readyQaTh = buildPushPayload({
      type: "ISSUE_STATUS_CHANGED",
      title: "Task ready for QA",
      body: 'Dev sent RLY-S1-T5 (“BL-15”) to QA',
      url: "/tasks/t5",
      locale: "th",
    });
    assert.equal(readyQaTh.title, "งานพร้อมสำหรับ QA");
    assert.ok(readyQaTh.body.includes("RLY-S1-T5"));

    const qaFailedWithNoteEn = buildPushPayload({
      type: "TASK_QA_FAILED",
      title: "QA failed",
      body: 'QA failed “BL-20” — return to development: button still broken',
      url: "/tasks/t6",
      locale: "en",
    });
    assert.equal(qaFailedWithNoteEn.title, "QA failed");
    assert.ok(qaFailedWithNoteEn.body.includes("BL-20"));
    assert.ok(qaFailedWithNoteEn.body.includes("button still broken"));

    const qaResendWithNoteTh = buildPushPayload({
      type: "TASK_QA_FAILED",
      title: "QA failed — sent back to you",
      body: "BL-21 (RLY-S1-T7): wrong error copy",
      url: "/tasks/t7",
      locale: "th",
    });
    assert.equal(qaResendWithNoteTh.title, "QA ไม่ผ่าน");
    assert.ok(qaResendWithNoteTh.body.includes("BL-21"));
    assert.ok(qaResendWithNoteTh.body.includes("wrong error copy"));
  });
});

describe("urlBase64ToUint8Array", () => {
  it("decodes base64url strings into exact bytes", () => {
    const raw = Uint8Array.from([0, 255, 16, 32, 64, 128, 251, 254]);
    const base64url = Buffer.from(raw)
      .toString("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
    const decoded = urlBase64ToUint8Array(base64url);
    assert.deepEqual([...decoded], [...raw]);
  });
});

describe("detectPushEnvironment", () => {
  it("handles iOS non-standalone, iOS standalone, insecure, denied, unsupported, and ready", () => {
    assert.equal(
      detectPushEnvironment({
        hasServiceWorker: false,
        hasPushManager: false,
        hasNotification: false,
        isSecureContext: true,
        userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)",
        isStandalone: false,
      }),
      "ios_install_required",
    );
    assert.equal(
      detectPushEnvironment({
        hasServiceWorker: false,
        hasPushManager: false,
        hasNotification: false,
        isSecureContext: true,
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
        maxTouchPoints: 5,
        isStandalone: false,
      }),
      "ios_install_required",
    );
    assert.equal(
      detectPushEnvironment({
        hasServiceWorker: true,
        hasPushManager: true,
        hasNotification: true,
        isSecureContext: true,
        userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)",
        isStandalone: true,
        permission: "default",
      }),
      "ready",
    );
    assert.equal(
      detectPushEnvironment({
        hasServiceWorker: true,
        hasPushManager: true,
        hasNotification: true,
        isSecureContext: false,
        userAgent: "Chrome/131",
        isStandalone: false,
      }),
      "insecure_context",
    );
    assert.equal(
      detectPushEnvironment({
        hasServiceWorker: true,
        hasPushManager: true,
        hasNotification: true,
        isSecureContext: true,
        userAgent: "Chrome/131",
        isStandalone: false,
        permission: "denied",
      }),
      "denied",
    );
    assert.equal(
      detectPushEnvironment({
        hasServiceWorker: true,
        hasPushManager: false,
        hasNotification: true,
        isSecureContext: true,
        userAgent: "Chrome/131",
        isStandalone: false,
      }),
      "unsupported",
    );
  });
});
