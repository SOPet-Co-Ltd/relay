import assert from "node:assert/strict";
import crypto from "node:crypto";
import { describe, it } from "node:test";
import {
  decryptSecret,
  encryptSecret,
  verifyGitHubWebhookSignature,
} from "./crypto";

describe("github crypto", () => {
  it("encrypts and decrypts secrets round-trip", () => {
    const original = "ghp_super_secret_token_12345";
    const encrypted = encryptSecret(original);
    assert.notEqual(encrypted, original);
    assert.equal(encrypted.split(":").length, 3);
    assert.equal(decryptSecret(encrypted), original);
  });

  it("rejects tampered ciphertext", () => {
    const encrypted = encryptSecret("secret-value");
    const [iv, tag, cipher] = encrypted.split(":");
    const tampered = `${iv}:${tag}:${cipher.slice(0, -2)}AA`;
    assert.throws(() => decryptSecret(tampered));
  });

  it("verifies valid HMAC-SHA256 webhook signatures", () => {
    const body = JSON.stringify({ action: "opened" });
    const secret = "webhook-secret-xyz";
    const digest = crypto
      .createHmac("sha256", secret)
      .update(body, "utf8")
      .digest("hex");

    assert.equal(
      verifyGitHubWebhookSignature(body, `sha256=${digest}`, secret),
      true,
    );
    assert.equal(
      verifyGitHubWebhookSignature(body + " ", `sha256=${digest}`, secret),
      false,
    );
    assert.equal(verifyGitHubWebhookSignature(body, digest, secret), false);
    assert.equal(verifyGitHubWebhookSignature(body, null, secret), false);
  });
});
