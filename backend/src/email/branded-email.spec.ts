import { describe, it, expect } from "vitest";
import { brandedEmail, emailAction, emailDetailPanel } from "./branded-email";
import { taskTestEmailHtml } from "../tasks/task-test-email";
describe("shared branded email", () => {
  it("uses the approved frame and preserves the SMTP inline logo", () => {
    const html = taskTestEmailHtml("reference", "2026-11-18T12:00:00Z");
    expect(html).toContain("cid:trixus-test-logo");
    expect(html).toContain("#eef5ff");
    expect(html).toContain("#275ef5");
    expect(html).toContain("max-width:600px");
    expect(html).toContain("reference");
  });
  it("escapes untrusted labels, names and values", () => {
    const html = brandedEmail({
      category: "<script>",
      title: "<img>",
      bodyHtml: emailDetailPanel([["<label>", "<script>alert(1)</script>"]]),
    });
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img>");
    expect(html).toContain("&lt;script&gt;");
  });
  it("does not create clickable unsafe URLs", () => {
    expect(emailAction("Ativar", "javascript:alert(1)")).not.toContain("href=");
    expect(
      brandedEmail({
        category: "Aviso",
        title: "Aviso",
        bodyHtml: "",
        logoUrl: "javascript:alert(1)",
      }),
    ).not.toContain("<img");
  });
  it("preserves invitation token query strings through HTML escaping", () => {
    const html = emailAction("Ativar", "https://app.example.test/activate?token=a&target=b");
    expect(html).toContain('href="https://app.example.test/activate?token=a&amp;target=b"');
  });
});
