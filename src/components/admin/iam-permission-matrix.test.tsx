import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LocaleProvider } from "@/i18n/locale-provider";
import en from "@/i18n/messages/en";
import { IamPermissionMatrix } from "./iam-permission-matrix";
import type { IamPermission } from "@/lib/iam";

afterEach(cleanup);

function renderMatrix(
  value: IamPermission[],
  onChange: (next: IamPermission[]) => void,
) {
  return render(
    <LocaleProvider initialLocale="en" initialMessages={en}>
      <IamPermissionMatrix value={value} onChange={onChange} />
    </LocaleProvider>,
  );
}

describe("IamPermissionMatrix", () => {
  it("filters permissions by search query", () => {
    const onChange = vi.fn();
    renderMatrix([], onChange);

    const search = screen.getByPlaceholderText(/Search permissions/i);
    fireEvent.change(search, { target: { value: "backlog.create_bug" } });

    expect(screen.getByText("Create backlog bug")).toBeInTheDocument();
    expect(screen.queryByText("Create backlog PBI")).not.toBeInTheDocument();
  });

  it("auto-enables backlog.view when backlog.create_bug is checked", () => {
    const onChange = vi.fn();
    renderMatrix([], onChange);

    const checkbox = screen.getByLabelText("Create backlog bug");
    fireEvent.click(checkbox);

    expect(onChange).toHaveBeenCalledTimes(1);
    const next = onChange.mock.calls[0]![0] as IamPermission[];
    expect(next).toContain("backlog.view");
    expect(next).toContain("backlog.create_bug");
  });

  it("clears dependent actions when module view permission is unchecked", () => {
    const onChange = vi.fn();
    renderMatrix(
      ["backlog.view", "backlog.create_bug", "backlog.create_pbi"],
      onChange,
    );

    const viewCheckbox = screen.getByLabelText("View backlog");
    fireEvent.click(viewCheckbox);

    expect(onChange).toHaveBeenCalledTimes(1);
    const next = onChange.mock.calls[0]![0] as IamPermission[];
    expect(next).toEqual([]);
  });
});
