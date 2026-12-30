import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { BacklogNameFields } from "@/components/backlog-name-fields";
import { LocaleProvider } from "@/i18n/locale-provider";
import en from "@/i18n/messages/en";

function renderWithLocale(ui: React.ReactElement) {
  return render(
    <LocaleProvider initialLocale="en" initialMessages={en}>
      {ui}
    </LocaleProvider>,
  );
}

describe("BacklogNameFields", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    global.fetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          features: ["Auth", "Checkout"],
          pages: ["Login", "Cart"],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    ) as unknown as typeof fetch;
  });

  afterEach(() => {
    cleanup();
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("renders live [feature][page] - {title} preview and loads reusable options", async () => {
    const onFeatureChange = vi.fn();
    const onPageChange = vi.fn();
    const onTitleChange = vi.fn();

    renderWithLocale(
      <BacklogNameFields
        projectId="prj_1"
        feature="Auth"
        page="Login"
        title="Fix OTP timeout"
        onFeatureChange={onFeatureChange}
        onPageChange={onPageChange}
        onTitleChange={onTitleChange}
        idPrefix="test"
      />,
    );

    expect(
      document.getElementById("test-name-preview")?.textContent,
    ).toBe("[Auth][Login] - Fix OTP timeout");

    await waitFor(
      () => {
        expect(global.fetch).toHaveBeenCalledWith(
          "/api/projects/prj_1/backlog/name-parts?feature=Auth",
          expect.any(Object),
        );
      },
      { timeout: 1000 },
    );

    const featureInput = screen.getByRole("combobox", { name: /Feature/i });
    fireEvent.focus(featureInput);
    const options = await screen.findAllByRole("option");
    expect(options.map((el) => el.textContent)).toEqual(["Auth", "Checkout"]);

    fireEvent.mouseDown(options[1]);
    expect(onFeatureChange).toHaveBeenCalledWith("Checkout");
  });

  it("allows typing a new feature value without brackets", () => {
    const onFeatureChange = vi.fn();
    renderWithLocale(
      <BacklogNameFields
        projectId="prj_1"
        feature=""
        page=""
        title=""
        onFeatureChange={onFeatureChange}
        onPageChange={vi.fn()}
        onTitleChange={vi.fn()}
        idPrefix="new"
      />,
    );

    const featureInput = screen.getByRole("combobox", { name: /Feature/i });
    fireEvent.change(featureInput, { target: { value: "[Billing] Thai" } });
    expect(onFeatureChange).toHaveBeenCalledWith("Billing Thai");
  });
});
