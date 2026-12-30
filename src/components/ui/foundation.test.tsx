import type { ReactNode } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Checkbox } from "@/components/ui/checkbox";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { CreatableCombobox } from "@/components/ui/creatable-combobox";
import { NumberInput } from "@/components/ui/number-input";
import { PasswordInput } from "@/components/ui/password-input";
import { SearchInput } from "@/components/ui/search-input";
import { StoryPointPicker } from "@/components/ui/story-point-picker";
import { StatusBadge } from "@/components/status-badge";
import { LocaleProvider } from "@/i18n/locale-provider";
import en from "@/i18n/messages/en";
import { createIssueFieldError } from "@/lib/create-issue-validation";

function renderWithLocale(node: ReactNode) {
  return render(
    <LocaleProvider initialLocale="en" initialMessages={en}>
      {node}
    </LocaleProvider>,
  );
}

describe("StatusBadge", () => {
  it("shows the status label and a color mark", () => {
    renderWithLocale(<StatusBadge status="RESOLVED" />);
    expect(screen.getByText("Resolved")).toBeTruthy();
    const mark = document.querySelector("[aria-hidden]");
    expect(mark).toBeTruthy();
  });
});

describe("ConfirmDialog", () => {
  it("shows the confirm title when open", () => {
    renderWithLocale(
      <ConfirmDialog
        open
        title="Delete issue"
        description="This cannot be undone."
        confirmLabel="Delete"
        cancelLabel="Cancel"
        onOpenChange={() => undefined}
        onConfirm={() => undefined}
      />,
    );
    expect(screen.getByText("Delete issue")).toBeTruthy();
    expect(screen.getByText("Delete")).toBeTruthy();
  });
});

describe("createIssueFieldError", () => {
  it("asks for a scope before media", () => {
    expect(
      createIssueFieldError({
        scope: "",
        mediaCount: 0,
        requireMedia: true,
      }),
    ).toBe("chooseScope");
  });
});

afterEach(() => {
  cleanup();
});

describe("Checkbox", () => {
  it("toggles checked state and renders indeterminate mixed state", () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <Checkbox checked={false} onCheckedChange={onChange} aria-label="Select" />,
    );
    const box = screen.getByRole("checkbox", { name: "Select" });
    expect(box.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(box);
    expect(onChange).toHaveBeenCalledWith(true);

    rerender(
      <Checkbox
        checked={false}
        indeterminate
        onCheckedChange={onChange}
        aria-label="Select"
      />,
    );
    expect(box.getAttribute("aria-checked")).toBe("mixed");
    fireEvent.click(box);
    expect(onChange).toHaveBeenLastCalledWith(true);
  });
});

describe("NumberInput", () => {
  it("increments, decrements, and clamps to min/max", () => {
    const onChange = vi.fn();
    render(
      <NumberInput
        value="10"
        min={5}
        max={12}
        step={3}
        onChange={onChange}
        aria-label="Count"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Increase value" }));
    expect(onChange).toHaveBeenCalledWith("12");
    fireEvent.click(screen.getByRole("button", { name: "Decrease value" }));
    expect(onChange).toHaveBeenLastCalledWith("7");
  });

  it("rejects negative input when min >= 0 and clamps out-of-range values on blur", () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <NumberInput
        value="5"
        min={0}
        max={10}
        onChange={onChange}
        aria-label="Positive"
      />,
    );
    const input = screen.getByRole("spinbutton", { name: "Positive" });
    fireEvent.change(input, { target: { value: "-3" } });
    expect(onChange).not.toHaveBeenCalled();

    rerender(
      <NumberInput
        value="99"
        min={0}
        max={10}
        onChange={onChange}
        aria-label="Positive"
      />,
    );
    fireEvent.blur(input);
    expect(onChange).toHaveBeenCalledWith("10");

    rerender(
      <NumberInput
        value="-"
        min={-10}
        max={10}
        onChange={onChange}
        aria-label="Positive"
      />,
    );
    fireEvent.blur(input);
    expect(onChange).toHaveBeenLastCalledWith("");
  });

  it("exposes spinbutton ARIA attributes and supports keyboard stepping", () => {
    const onChange = vi.fn();
    render(
      <NumberInput
        value="5"
        min={2}
        max={10}
        step={2}
        onChange={onChange}
        aria-label="Points"
      />,
    );
    const input = screen.getByRole("spinbutton", { name: "Points" });
    expect(input.getAttribute("aria-valuemin")).toBe("2");
    expect(input.getAttribute("aria-valuemax")).toBe("10");
    expect(input.getAttribute("aria-valuenow")).toBe("5");

    fireEvent.keyDown(input, { key: "ArrowUp" });
    expect(onChange).toHaveBeenLastCalledWith("7");

    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(onChange).toHaveBeenLastCalledWith("3");

    fireEvent.keyDown(input, { key: "Home" });
    expect(onChange).toHaveBeenLastCalledWith("2");

    fireEvent.keyDown(input, { key: "End" });
    expect(onChange).toHaveBeenLastCalledWith("10");
  });
});

describe("StoryPointPicker", () => {
  it("selects and clears Fibonacci chips", () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <StoryPointPicker value="" onChange={onChange} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "5" }));
    expect(onChange).toHaveBeenCalledWith("5");

    rerender(<StoryPointPicker value="5" onChange={onChange} />);
    expect(screen.getByRole("button", { name: "5" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "5" }));
    expect(onChange).toHaveBeenLastCalledWith("");
  });
});

describe("SearchInput", () => {
  it("renders a searchbox, reports typing, and clears via custom button", () => {
    const onValueChange = vi.fn();
    const onClear = vi.fn();
    const { rerender } = render(
      <SearchInput
        value=""
        onValueChange={onValueChange}
        onClear={onClear}
        placeholder="Search items"
        clearLabel="Clear search"
      />,
    );
    const box = screen.getByRole("searchbox");
    expect(screen.queryByRole("button", { name: "Clear search" })).toBeNull();

    fireEvent.change(box, { target: { value: "abc" } });
    expect(onValueChange).toHaveBeenCalledWith("abc");

    rerender(
      <SearchInput
        value="abc"
        onValueChange={onValueChange}
        onClear={onClear}
        placeholder="Search items"
        clearLabel="Clear search"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(onValueChange).toHaveBeenLastCalledWith("");
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(box);

    fireEvent.keyDown(box, { key: "Escape" });
    expect(onValueChange).toHaveBeenLastCalledWith("");
    expect(onClear).toHaveBeenCalledTimes(2);
  });
});

describe("PasswordInput", () => {
  it("toggles visibility between password and text with aria-pressed", () => {
    render(
      <PasswordInput
        id="pw"
        aria-label="Password"
        value="secret"
        onChange={() => undefined}
        showLabel="Show password"
        hideLabel="Hide password"
      />,
    );
    const input = screen.getByLabelText("Password") as HTMLInputElement;
    expect(input.type).toBe("password");

    const showBtn = screen.getByRole("button", { name: "Show password" });
    expect(showBtn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(showBtn);
    expect(input.type).toBe("text");

    const hideBtn = screen.getByRole("button", { name: "Hide password" });
    expect(hideBtn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(hideBtn);
    expect(input.type).toBe("password");
  });
});

describe("CreatableCombobox", () => {
  it("tracks aria-activedescendant across options without nested buttons", () => {
    const onChange = vi.fn();
    render(
      <CreatableCombobox
        value=""
        onChange={onChange}
        options={["ALPHA", "BETA"]}
        aria-label="Prefix"
      />,
    );
    const combobox = screen.getByRole("combobox", { name: "Prefix" });
    expect(combobox.getAttribute("aria-expanded")).toBe("false");

    fireEvent.focus(combobox);
    expect(combobox.getAttribute("aria-expanded")).toBe("true");

    const options = screen.getAllByRole("option");
    expect(options).toHaveLength(2);
    expect(options[0].querySelector("button")).toBeNull();
    expect(combobox.getAttribute("aria-activedescendant")).toBe(options[0].id);

    fireEvent.keyDown(combobox, { key: "ArrowDown" });
    expect(combobox.getAttribute("aria-activedescendant")).toBe(options[1].id);
    expect(options[1].getAttribute("aria-selected")).toBe("true");
  });

  it("supports custom sanitize, non-mono styling, exact-match full list, and creating a new value", () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <CreatableCombobox
        value="Auth"
        onChange={onChange}
        options={["Auth", "Checkout"]}
        sanitize={(v) => v.replace(/[\[\]\r\n]/g, "")}
        mono={false}
        createLabel="Create “{value}”"
        aria-label="Feature"
      />,
    );
    const combobox = screen.getByRole("combobox", { name: "Feature" });
    expect(combobox.className).not.toContain("font-mono");

    fireEvent.focus(combobox);
    const exactOptions = screen.getAllByRole("option");
    expect(exactOptions).toHaveLength(2);
    expect(exactOptions[0].textContent).toBe("Auth");
    expect(exactOptions[1].textContent).toBe("Checkout");

    fireEvent.change(combobox, { target: { value: "[Orders] Main" } });
    expect(onChange).toHaveBeenCalledWith("Orders Main");

    rerender(
      <CreatableCombobox
        value="Orders Main"
        onChange={onChange}
        options={["Auth", "Checkout"]}
        sanitize={(v) => v.replace(/[\[\]\r\n]/g, "")}
        mono={false}
        createLabel="Create “{value}”"
        aria-label="Feature"
      />,
    );
    const createOptions = screen.getAllByRole("option");
    expect(createOptions[0].textContent).toBe("Create “Orders Main”");
  });

  it("highlights the matching option on exact match so Enter does not overwrite with options[0]", () => {
    const onChange = vi.fn();
    render(
      <CreatableCombobox
        value="Checkout"
        onChange={onChange}
        options={["Auth", "Checkout", "Orders"]}
        sanitize={(v) => v.replace(/[\[\]\r\n]/g, "")}
        mono={false}
        aria-label="Feature"
      />,
    );
    const combobox = screen.getByRole("combobox", { name: "Feature" });
    fireEvent.focus(combobox);

    const options = screen.getAllByRole("option");
    expect(options[1].getAttribute("aria-selected")).toBe("true");
    expect(combobox.getAttribute("aria-activedescendant")).toBe(options[1].id);

    fireEvent.keyDown(combobox, { key: "Enter" });
    expect(onChange).toHaveBeenCalledWith("Checkout");
  });
});
