import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { toProfile, toProviderError, verifyWebhookSignature } from "@/engine/unipile";

describe("Unipile v2", () => {
  const secret = "geheim";
  const body = JSON.stringify({ type: "message.new", account_id: "acc_1", payload: { id: "m1" } });
  const sig = (t: number, b = body) => `t=${t},v0=${createHmac("sha256", secret).update(`${t}.${b}`).digest("hex")}`;

  it("akzeptiert eine gültige Webhook-Signatur", () => {
    expect(verifyWebhookSignature(sig(1000), body, secret, 1000)).toBe(true);
  });
  it("lehnt falsche, veränderte oder alte Signaturen ab", () => {
    expect(verifyWebhookSignature(sig(1000), body + " ", secret, 1000)).toBe(false);
    expect(verifyWebhookSignature(sig(1000), body, "anders", 1000)).toBe(false);
    expect(verifyWebhookSignature(sig(1000), body, secret, 2000)).toBe(false);
    expect(verifyWebhookSignature("", body, secret, 1000)).toBe(false);
  });
  it("liest ein Profil aus der v2-Antwort", () => {
    const p = toProfile({ id: "ACoA1", public_identifier: "max-m", first_name: "Max", last_name: "Muster", profile_picture_url: "https://x/y.jpg" });
    expect(p.providerId).toBe("ACoA1");
    expect(p.firstName).toBe("Max");
  });
  it("erkennt Limits als Fehlerart", () => {
    expect(toProviderError(429, {}).code).toBe("rate_limit");
    expect(toProviderError(429, { type: "api/too_many_requests" }).code).toBe("busy");
    expect(toProviderError(400, { type: "errors/already_following" }).code).toBe("already_done");
    expect(toProviderError(422, { type: "errors/cannot_resend_yet" }).code).toBe("invite_limit");
  });
});
