import type { ReactNode } from "react";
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
import type { PersonalEffortRow } from "@/lib/services/personal-efforts";
import { PersonalEffortDialog } from "./personal-effort-dialog";

const toastSuccess = vi.fn();
const toastError = vi.fn();

vi.mock("sonner", () => ({
  toast: {
    success: (...args: unknown[]) => toastSuccess(...args),
    error: (...args: unknown[]) => toastError(...args),
  },
}));

function renderWithLocale(node: ReactNode) {
  return render(
    <LocaleProvider initialLocale="en" initialMessages={en}>
      {node}
    </LocaleProvider>,
  );
}

const projects = [{ id: "proj_1", key: "SOP", name: "SOPET" }];

const sampleEntry: PersonalEffortRow = {
  id: "pe_1",
  userId: "user_1",
  userName: "Alice",
  userRole: "DEVELOPER",
  projectId: "proj_1",
  projectKey: "SOP",
  projectName: "SOPET",
  taskId: null,
  taskCode: null,
  taskTitle: null,
  taskStatus: null,
  title: "Deploy hotfix",
  category: "DEPLOYMENT",
  effortMinutes: 45,
  workedOn: "2027-01-01",
  note: "Rolled out to staging",
  createdAt: "2027-01-01T04:00:00.000Z",
  updatedAt: "2027-01-01T04:00:00.000Z",
};

const sampleTasks = [
  {
    id: "task_1",
    code: "SOP-12",
    title: "Fix checkout button",
    status: "IN_PROGRESS" as const,
    projectId: "proj_1",
    projectKey: "SOP",
    isMine: true,
  },
];

describe("PersonalEffortDialog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => sampleEntry,
      }),
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("submits create payload with quick duration preset", async () => {
    const onOpenChange = vi.fn();
    const onSaved = vi.fn();

    renderWithLocale(
      <PersonalEffortDialog
        open
        onOpenChange={onOpenChange}
        defaultDate="2027-01-01"
        projects={projects}
        onSaved={onSaved}
      />,
    );

    fireEvent.change(screen.getByLabelText("Activity"), {
      target: { value: "Research caching options" },
    });
    fireEvent.click(screen.getByRole("button", { name: "1h" }));
    fireEvent.change(screen.getByLabelText(/Note/), {
      target: { value: "Checked Redis vs in-memory" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Log personal effort" }),
    );

    await waitFor(() => {
      expect(fetch).toHaveBeenCalledWith(
        "/api/personal-efforts",
        expect.objectContaining({
          method: "POST",
        }),
      );
    });

    const call = vi.mocked(fetch).mock.calls[0];
    const body = JSON.parse(String(call[1]?.body));
    expect(body).toEqual({
      title: "Research caching options",
      category: "OTHER",
      effortMinutes: 60,
      workedOn: "2027-01-01",
      taskId: null,
      projectId: null,
      note: "Checked Redis vs in-memory",
    });
    expect(toastSuccess).toHaveBeenCalledWith("Personal effort logged");
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it("shows validation error when activity is blank", async () => {
    renderWithLocale(
      <PersonalEffortDialog
        open
        onOpenChange={vi.fn()}
        defaultDate="2027-01-01"
        projects={projects}
        onSaved={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByLabelText("Activity"), {
      target: { value: "   " },
    });
    fireEvent.submit(
      screen.getByRole("button", { name: "Log personal effort" }).closest("form")!,
    );

    await waitFor(() => {
      expect(toastError).toHaveBeenCalledWith("Activity is required");
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("submits PATCH payload when editing an existing entry", async () => {
    const onOpenChange = vi.fn();
    const onSaved = vi.fn();

    renderWithLocale(
      <PersonalEffortDialog
        open
        onOpenChange={onOpenChange}
        entry={sampleEntry}
        defaultDate="2027-01-01"
        projects={projects}
        onSaved={onSaved}
      />,
    );

    expect(screen.getByDisplayValue("Deploy hotfix")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "2h" }));
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => {
      expect(fetch).toHaveBeenCalledWith(
        "/api/personal-efforts/pe_1",
        expect.objectContaining({
          method: "PATCH",
        }),
      );
    });

    const call = vi.mocked(fetch).mock.calls[0];
    const body = JSON.parse(String(call[1]?.body));
    expect(body).toEqual({
      title: "Deploy hotfix",
      category: "DEPLOYMENT",
      effortMinutes: 120,
      workedOn: "2027-01-01",
      taskId: null,
      projectId: "proj_1",
      note: "Rolled out to staging",
    });
    expect(toastSuccess).toHaveBeenCalledWith("Personal effort updated");
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it("prefills defaultTaskId and derives projectId when opened from a task", async () => {
    const onOpenChange = vi.fn();
    const onSaved = vi.fn();

    renderWithLocale(
      <PersonalEffortDialog
        open
        onOpenChange={onOpenChange}
        defaultDate="2027-01-01"
        projects={projects}
        tasks={sampleTasks}
        defaultTaskId="task_1"
        defaultTitle="Fix checkout button"
        onSaved={onSaved}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Log personal effort" }),
    );

    await waitFor(() => {
      expect(fetch).toHaveBeenCalledWith(
        "/api/personal-efforts",
        expect.objectContaining({
          method: "POST",
        }),
      );
    });

    const call = vi.mocked(fetch).mock.calls[0];
    const body = JSON.parse(String(call[1]?.body));
    expect(body).toEqual({
      title: "Fix checkout button",
      category: "OTHER",
      effortMinutes: 30,
      workedOn: "2027-01-01",
      taskId: "task_1",
      projectId: "proj_1",
      note: "",
    });
  });

  it("keeps linked completed task visible and project locked when editing", () => {
    const linkedCompletedEntry: PersonalEffortRow = {
      ...sampleEntry,
      taskId: "task_done_99",
      taskCode: "SOP-99",
      taskTitle: "Archived release task",
      taskStatus: "DONE",
    };

    renderWithLocale(
      <PersonalEffortDialog
        open
        onOpenChange={vi.fn()}
        entry={linkedCompletedEntry}
        defaultDate="2027-01-01"
        projects={projects}
        tasks={sampleTasks}
        onSaved={vi.fn()}
      />,
    );

    expect(screen.getByLabelText(/Related task/).textContent).toContain(
      "SOP-99 · Archived release task",
    );
    expect(screen.getByLabelText(/Project/).hasAttribute("disabled")).toBe(true);
  });
});
