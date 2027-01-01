import type { ReactNode } from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LocaleProvider } from "@/i18n/locale-provider";
import en from "@/i18n/messages/en";
import type { IamPermission } from "@/lib/iam";
import { TaskDetailClient } from "./task-detail-client";
import type { TaskDetail } from "./task-types";

const refreshMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: refreshMock, push: vi.fn() }),
}));

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

function renderWithLocale(node: ReactNode) {
  return render(
    <LocaleProvider initialLocale="en" initialMessages={en}>
      {node}
    </LocaleProvider>,
  );
}

function makeTask(overrides: Partial<TaskDetail> = {}): TaskDetail {
  return {
    id: "task_1",
    code: "SP40-Task-001",
    kind: "DEV",
    title: "Implement feature",
    backlogItemId: "bl_1",
    sprintId: "sp_1",
    projectId: "proj_1",
    ownerId: "dev_1",
    description: "",
    relatedLinks: [],
    status: "DONE",
    startDate: "2026-12-01",
    endDate: "2026-12-02",
    completedAt: "2026-12-02T10:00:00.000Z",
    createdAt: "2026-12-01T09:00:00.000Z",
    effortMinutes: 45,
    developerEffort: 45,
    qaEffort: 20,
    developerEffortHours: 0.75,
    qaEffortHours: 0.33,
    owner: { id: "dev_1", name: "Alice Dev", username: "alice", role: "DEVELOPER" },
    backlogItem: {
      id: "bl_1",
      kind: "PBI",
      code: "PBI-001",
      title: "Sample PBI",
      severity: null,
      storyPoints: 3,
      description: "",
    },
    sprint: {
      id: "sp_1",
      name: "Sprint 40",
      state: "CLOSED",
      startDate: "2026-12-01",
      endDate: "2026-12-14",
    },
    project: {
      id: "proj_1",
      key: "REL",
      name: "Relay",
      status: "ACTIVE",
    },
    release: null,
    testCases: [],
    sourceTicket: null,
    latestQaFailNote: null,
    gitLinks: [],
    workLogs: [
      {
        id: "log_dev_1",
        taskId: "task_1",
        role: "DEVELOPER",
        action: "DEV_HANDOFF",
        effortMinutes: 45,
        note: "",
        round: 1,
        createdAt: "2026-12-01T12:00:00.000Z",
        actor: { id: "dev_1", name: "Alice Dev", username: "alice", role: "DEVELOPER" },
      },
      {
        id: "log_qa_1",
        taskId: "task_qa_1",
        role: "QA",
        action: "QA_PASS",
        effortMinutes: 20,
        note: "",
        round: 1,
        createdAt: "2026-12-02T10:00:00.000Z",
        actor: { id: "qa_1", name: "Bob QA", username: "bob", role: "QA" },
      },
    ],
    workLogSummary: {
      rounds: 2,
      devMinutes: 45,
      qaMinutes: 20,
      pmMinutes: 0,
      totalMinutes: 65,
    },
    ...overrides,
  };
}

describe("TaskDetailClient effort editing", () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    refreshMock.mockReset();
    vi.restoreAllMocks();
  });

  it("shows edit button only for own work log on a DONE task when tasks.edit_own_effort is granted", () => {
    const permissions: IamPermission[] = [
      "tasks.view",
      "tasks.edit_own",
      "tasks.edit_own_effort",
    ];
    renderWithLocale(
      <TaskDetailClient
        task={makeTask()}
        userId="dev_1"
        userRole="DEVELOPER"
        permissions={permissions}
      />,
    );

    const workLogSection = document.getElementById("task-work-logs")!;
    const items = within(workLogSection).getAllByRole("listitem");
    expect(within(items[0]).getByRole("button", { name: "Edit effort" })).toBeTruthy();
    expect(within(items[1]).queryByRole("button", { name: "Edit effort" })).toBeNull();
  });

  it("hides edit effort buttons when tasks.edit_own_effort is missing even if tasks.edit_own is granted", () => {
    const permissions: IamPermission[] = ["tasks.view", "tasks.edit_own"];
    renderWithLocale(
      <TaskDetailClient
        task={makeTask()}
        userId="dev_1"
        userRole="DEVELOPER"
        permissions={permissions}
      />,
    );

    expect(screen.queryByRole("button", { name: "Edit effort" })).toBeNull();
  });

  it("hides sidebar edit effort buttons when effort has not been submitted yet", () => {
    const permissions: IamPermission[] = [
      "tasks.view",
      "tasks.edit_own",
      "tasks.edit_own_effort",
    ];
    renderWithLocale(
      <TaskDetailClient
        task={makeTask({
          status: "IN_PROGRESS",
          effortMinutes: null,
          developerEffort: null,
          qaEffort: null,
          developerEffortHours: null,
          qaEffortHours: null,
          workLogs: [],
          workLogSummary: undefined,
        })}
        userId="dev_1"
        userRole="DEVELOPER"
        permissions={permissions}
      />,
    );

    expect(screen.queryByRole("button", { name: "Edit effort" })).toBeNull();
  });

  it("submits PATCH /api/tasks/<log.taskId>/work-logs/<log.id> with updated effortMinutes", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({}),
    });
    vi.stubGlobal("fetch", fetchMock);

    const permissions: IamPermission[] = ["tasks.view", "tasks.edit_own_effort"];
    renderWithLocale(
      <TaskDetailClient
        task={makeTask()}
        userId="qa_1"
        userRole="QA"
        permissions={permissions}
      />,
    );

    const workLogSection = document.getElementById("task-work-logs")!;
    const editBtn = within(workLogSection).getByRole("button", {
      name: "Edit effort",
    });
    fireEvent.click(editBtn);

    const spinbutton = within(workLogSection).getByRole("spinbutton");
    fireEvent.change(spinbutton, { target: { value: "35" } });
    fireEvent.click(within(workLogSection).getByRole("button", { name: "Save" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/tasks/task_qa_1/work-logs/log_qa_1",
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({ effortMinutes: 35 }),
        }),
      );
    });
    expect(refreshMock).toHaveBeenCalled();
  });

  it("hides edit effort buttons when the project is ARCHIVED", () => {
    const permissions: IamPermission[] = [
      "tasks.view",
      "tasks.edit_own",
      "tasks.edit_own_effort",
    ];
    renderWithLocale(
      <TaskDetailClient
        task={makeTask({
          project: {
            id: "proj_1",
            key: "REL",
            name: "Relay",
            status: "ARCHIVED",
          },
        })}
        userId="dev_1"
        userRole="DEVELOPER"
        permissions={permissions}
      />,
    );

    expect(screen.queryByRole("button", { name: "Edit effort" })).toBeNull();
  });

  it("recovers Save button if network request rejects while saving effort", async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error("Network down"));
    vi.stubGlobal("fetch", fetchMock);

    const permissions: IamPermission[] = ["tasks.view", "tasks.edit_own_effort"];
    renderWithLocale(
      <TaskDetailClient
        task={makeTask()}
        userId="qa_1"
        userRole="QA"
        permissions={permissions}
      />,
    );

    const workLogSection = document.getElementById("task-work-logs")!;
    fireEvent.click(
      within(workLogSection).getByRole("button", { name: "Edit effort" }),
    );
    const saveBtn = within(workLogSection).getByRole("button", { name: "Save" });
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(saveBtn).toHaveProperty("disabled", false);
    });
  });
});

describe("TaskDetailClient deploy pending -> ready to SIT flow", () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    refreshMock.mockReset();
    vi.restoreAllMocks();
  });

  it("moves an IN_PROGRESS PBI dev task to deploy pending instead of sending straight to QA", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({}),
    });
    vi.stubGlobal("fetch", fetchMock);

    const permissions: IamPermission[] = ["tasks.view", "tasks.edit_own"];
    renderWithLocale(
      <TaskDetailClient
        task={makeTask({
          status: "IN_PROGRESS",
          completedAt: null,
          effortMinutes: null,
          developerEffort: null,
          sprint: {
            id: "sp_1",
            name: "Sprint 40",
            state: "ACTIVE",
            startDate: "2026-12-01",
            endDate: "2026-12-14",
          },
          workLogs: [],
          workLogSummary: undefined,
        })}
        userId="dev_1"
        userRole="DEVELOPER"
        permissions={permissions}
      />,
    );

    const effortInput = screen.getByLabelText(/Effort \(minutes\)/i);
    fireEvent.change(effortInput, { target: { value: "45" } });
    fireEvent.click(screen.getByRole("button", { name: "Mark deploy pending" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/tasks/task_1/complete",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ effortMinutes: 45 }),
        }),
      );
    });
    expect(refreshMock).toHaveBeenCalled();
  });

  it("allows switching a DEPLOY_UAT_PENDING task to Ready to SIT via send-to-qa", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({}),
    });
    vi.stubGlobal("fetch", fetchMock);

    const permissions: IamPermission[] = [
      "tasks.view",
      "tasks.edit_own",
      "tasks.handoff_qa",
    ];
    renderWithLocale(
      <TaskDetailClient
        task={makeTask({
          status: "DEPLOY_UAT_PENDING",
          completedAt: null,
          effortMinutes: 45,
          developerEffort: 45,
          sprint: {
            id: "sp_1",
            name: "Sprint 40",
            state: "ACTIVE",
            startDate: "2026-12-01",
            endDate: "2026-12-14",
          },
          workLogs: [],
          workLogSummary: undefined,
        })}
        userId="dev_1"
        userRole="DEVELOPER"
        permissions={permissions}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Mark Ready to SIT" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/tasks/task_1/send-to-qa",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ effortMinutes: 45 }),
        }),
      );
    });
    expect(refreshMock).toHaveBeenCalled();
  });

  it("renders batched QA tasks to check and passes targetDevTaskId individually", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({}),
    });
    vi.stubGlobal("fetch", fetchMock);

    const permissions: IamPermission[] = ["tasks.view", "tasks.qa_review"];
    renderWithLocale(
      <TaskDetailClient
        task={makeTask({
          id: "qa_1",
          code: "S40-T03",
          kind: "QA",
          status: "EVALUATING",
          ownerId: "qa_1",
          effortMinutes: 30,
          testCases: [
            {
              id: "tc_1",
              code: "TC-1",
              title: "Smoke test",
              suite: "smoke",
              status: "PASS",
              taskId: "qa_1",
              backlogItemId: "bi_1",
              issueId: null,
            },
          ],
          qaCheckItems: [
            {
              id: "chk_1",
              devTaskId: "dev_task_1",
              status: "EVALUATING",
              note: "",
              reviewedAt: null,
              reviewedById: null,
              devTask: {
                id: "dev_task_1",
                code: "S40-T01",
                kind: "DEV",
                status: "EVALUATING",
                title: "Build API",
                ownerId: "dev_1",
                owner: {
                  id: "dev_1",
                  name: "Dev One",
                  username: "dev1",
                  role: "DEVELOPER",
                },
              },
            },
            {
              id: "chk_2",
              devTaskId: "dev_task_2",
              status: "EVALUATING",
              note: "",
              reviewedAt: null,
              reviewedById: null,
              devTask: {
                id: "dev_task_2",
                code: "S40-T02",
                kind: "DEV",
                status: "EVALUATING",
                title: "Build UI",
                ownerId: "dev_2",
                owner: {
                  id: "dev_2",
                  name: "Dev Two",
                  username: "dev2",
                  role: "DEVELOPER",
                },
              },
            },
          ],
        })}
        userId="qa_1"
        userRole="QA"
        permissions={permissions}
      />,
    );

    expect(screen.getByText(/Tasks to check \(2\)/)).toBeTruthy();
    expect(screen.getByText("Build API")).toBeTruthy();
    expect(screen.getByText("Build UI")).toBeTruthy();

    const passButtons = screen.getAllByRole("button", { name: "Pass" });
    expect(passButtons.length).toBe(2);
    fireEvent.click(passButtons[1]);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/tasks/qa_1/qa-result",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({
            result: "pass",
            qaEffortMinutes: 30,
            targetDevTaskId: "dev_task_2",
          }),
        }),
      );
    });
  });

  it("clearly separates Task details from collapsible parent backlog spec", () => {
    renderWithLocale(
      <TaskDetailClient
        task={makeTask({
          backlogItem: {
            id: "bi_42",
            kind: "PBI",
            code: "PBI-42",
            title: "Parent checkout spec",
            severity: null,
            storyPoints: 5,
            description: "Detailed parent requirement body",
          },
        })}
        userId="dev_1"
        userRole="DEVELOPER"
        permissions={["tasks.view"]}
      />,
    );

    expect(screen.getByText("Task details")).toBeTruthy();
    const specLinks = screen.getAllByRole("link", { name: "Open backlog spec" });
    expect(specLinks[0].getAttribute("href")).toBe("/backlog/bi_42");

    const toggle = screen.getByRole("button", { name: /Given information/i });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("Detailed parent requirement body")).toBeNull();

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("Detailed parent requirement body")).toBeTruthy();
  });
});
