// @vitest-environment jsdom
import * as React from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ signIn: vi.fn(), navigate: vi.fn() }));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: object) => ({ ...options, useSearch: () => ({}) }),
  useNavigate: () => mocks.navigate,
}));
vi.mock("@/lib/session", () => ({
  signIn: mocks.signIn,
  useSession: Object.assign((selector: (state: object) => unknown) => selector({ user: null }), {
    getState: () => ({ user: null }),
  }),
  currentRoleHome: () => "/",
  selectTenant: vi.fn(),
  acceptTenantInvitation: vi.fn(),
  completeRequiredPasswordChange: vi.fn(),
}));
vi.mock("@/lib/trixus-api", () => ({ invitationPreviewWithTrixusApi: vi.fn() }));
vi.mock("@/lib/app-surface", () => ({ currentAppSurface: () => "tenant" }));
vi.mock("@/lib/public-runtime-config", () => ({ publicAssetUrl: (path: string) => path }));
vi.mock("@/components/trixus-library", () => ({
  Modal: () => null,
  Button: "button",
  Field: "div",
  Input: "input",
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn() } }));
import { Route } from "./login";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const roots: ReturnType<typeof createRoot>[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) await act(async () => root.unmount());
  document.body.innerHTML = "";
  vi.clearAllMocks();
});

it("preserves the typed draft through middle edits after rejected login and normalizes on blur/submission", async () => {
  vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => {
    fn(0);
    return 0;
  });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  roots.push(root);
  const Page = (Route as unknown as { component: React.ComponentType }).component;
  await act(async () => root.render(<Page />));
  const email = host.querySelector<HTMLInputElement>("#email")!;
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  async function type(value: string) {
    await act(async () => {
      setValue.call(email, value);
      email.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }
  await type("wrong@example.com");
  mocks.signIn.mockRejectedValue(new Error("E-mail ou senha incorretos."));
  await act(async () => {
    host
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
  expect(host.querySelector('[role="alert"]')).not.toBeNull();
  email.focus();
  for (const value of [
    "wrOong@example.com",
    "wrONong@example.com",
    "wR@example.com",
    "right@example.com",
  ]) {
    await type(value);
    expect(email.value).toBe(value);
    expect(document.activeElement).toBe(email);
    expect(host.querySelector("#email")).toBe(email);
  }
  await type("RiGht@Example.COM");
  await act(async () => {
    email.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  });
  expect(email.value).toBe("right@example.com");
  await type("Direct@Example.COM");
  await act(async () => {
    host
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
  expect(mocks.signIn).toHaveBeenLastCalledWith("direct@example.com", "");
  expect(email.type).toBe("email");
  vi.unstubAllGlobals();
});
