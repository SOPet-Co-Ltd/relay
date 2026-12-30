import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  BacklogNameValidationError,
  composeBacklogTitle,
  mergeBacklogNameParts,
  normalizeBacklogNameSegment,
  parseStructuredBacklogTitle,
  resolveBacklogNameForCreate,
  resolveBacklogNameForUpdate,
  sanitizeBacklogNameSegment,
} from "./backlog-name";

describe("backlog-name helpers", () => {
  it("sanitizes and normalizes brackets and line breaks while preserving spaces, hyphens, and Thai", () => {
    assert.equal(sanitizeBacklogNameSegment("[Auth]-หน้าแรก\r\n"), "Auth-หน้าแรก");
    assert.equal(normalizeBacklogNameSegment("  [Checkout] Cart \n "), "Checkout Cart");
  });

  it("parses structured backlog titles", () => {
    assert.deepEqual(
      parseStructuredBacklogTitle("[Auth][Login] - Fix password reset"),
      {
        feature: "Auth",
        page: "Login",
        title: "Fix password reset",
      },
    );
    assert.deepEqual(
      parseStructuredBacklogTitle("  [การชำระเงิน][ตะกร้า-สินค้า] - แสดงยอดรวมผิด  "),
      {
        feature: "การชำระเงิน",
        page: "ตะกร้า-สินค้า",
        title: "แสดงยอดรวมผิด",
      },
    );
    assert.equal(parseStructuredBacklogTitle("Plain legacy title"), null);
    assert.equal(parseStructuredBacklogTitle("[Auth][] - Missing page"), null);
    assert.equal(parseStructuredBacklogTitle("[][Login] - Missing feature"), null);
    assert.equal(parseStructuredBacklogTitle("[Auth][Login] -   "), null);
  });

  it("composes structured titles idempotently without double-prefixing", () => {
    assert.equal(
      composeBacklogTitle("Auth", "Login", "Fix OTP"),
      "[Auth][Login] - Fix OTP",
    );
    assert.equal(
      composeBacklogTitle("Auth", "Login", "[Auth][Login] - Fix OTP"),
      "[Auth][Login] - Fix OTP",
    );
    assert.equal(
      composeBacklogTitle("Auth", "Login", "[auth][login] - Fix OTP"),
      "[Auth][Login] - Fix OTP",
    );
  });

  it("resolves create inputs for structured, parsed, legacy, and invalid inputs", () => {
    assert.deepEqual(
      resolveBacklogNameForCreate({
        feature: "Auth",
        page: "Login",
        title: "Add remember me",
      }),
      {
        feature: "Auth",
        page: "Login",
        title: "[Auth][Login] - Add remember me",
      },
    );

    assert.deepEqual(
      resolveBacklogNameForCreate({
        title: "[Cart][Summary] - Fix tax calculation",
      }),
      {
        feature: "Cart",
        page: "Summary",
        title: "[Cart][Summary] - Fix tax calculation",
      },
    );

    assert.deepEqual(
      resolveBacklogNameForCreate({
        title: "Legacy unstructured title",
      }),
      {
        feature: null,
        page: null,
        title: "Legacy unstructured title",
      },
    );

    assert.throws(
      () => resolveBacklogNameForCreate({ feature: "Auth", title: "Missing page" }),
      (error: unknown) =>
        error instanceof BacklogNameValidationError &&
        error.message === "Feature and page must be provided together",
    );

    assert.throws(
      () =>
        resolveBacklogNameForCreate({
          feature: "Auth[1]",
          page: "Login",
          title: "Bad bracket",
        }),
      (error: unknown) =>
        error instanceof BacklogNameValidationError &&
        error.message ===
          "Feature and page cannot contain brackets or line breaks",
    );

    assert.throws(
      () =>
        resolveBacklogNameForCreate({
          feature: "Auth",
          page: "Login",
          title: "   ",
        }),
      (error: unknown) =>
        error instanceof BacklogNameValidationError &&
        error.message === "Title must be at least 3 characters",
    );

    assert.throws(
      () =>
        resolveBacklogNameForCreate({
          title: "[Auth][Login] - ab",
        }),
      (error: unknown) =>
        error instanceof BacklogNameValidationError &&
        error.message === "Title must be at least 3 characters",
    );

    assert.throws(
      () =>
        resolveBacklogNameForCreate({
          feature: "Auth",
          page: "Login",
          title: "x".repeat(161),
        }),
      (error: unknown) =>
        error instanceof BacklogNameValidationError &&
        error.message === "Title must be at most 160 characters",
    );
  });

  it("resolves update inputs across rename, re-tag, clear, and raw title edits", () => {
    const existing = {
      feature: "Auth",
      page: "Login",
      title: "[Auth][Login] - Old title",
    };

    assert.deepEqual(
      resolveBacklogNameForUpdate(existing, {
        feature: "Auth",
        page: "Signup",
      }),
      {
        feature: "Auth",
        page: "Signup",
        title: "[Auth][Signup] - Old title",
      },
    );

    assert.deepEqual(
      resolveBacklogNameForUpdate(existing, {
        feature: null,
        page: null,
      }),
      {
        feature: null,
        page: null,
        title: "Old title",
      },
    );

    assert.deepEqual(
      resolveBacklogNameForUpdate(existing, {
        title: "Plain title override",
      }),
      {
        feature: null,
        page: null,
        title: "Plain title override",
      },
    );

    assert.deepEqual(
      resolveBacklogNameForUpdate(existing, {
        title: "[Orders][Detail] - Updated from title",
      }),
      {
        feature: "Orders",
        page: "Detail",
        title: "[Orders][Detail] - Updated from title",
      },
    );

    assert.throws(
      () => resolveBacklogNameForUpdate(existing, { feature: "OnlyFeature" }),
      BacklogNameValidationError,
    );
  });

  it("deduplicates backlog feature/page pairs with selected feature priority", () => {
    const pairs = [
      { feature: "Auth", page: "Login" },
      { feature: "auth", page: "Register" },
      { feature: "Orders", page: "List" },
      { feature: "Cart", page: "login" },
      { feature: "Cart", page: "Checkout" },
    ];

    assert.deepEqual(mergeBacklogNameParts(pairs), {
      features: ["Auth", "Cart", "Orders"],
      pages: ["Checkout", "List", "Login", "Register"],
    });

    assert.deepEqual(mergeBacklogNameParts(pairs, "auth"), {
      features: ["Auth", "Cart", "Orders"],
      pages: ["Login", "Register", "Checkout", "List"],
    });
  });
});
