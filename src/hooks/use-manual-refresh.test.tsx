// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { it, expect, vi, afterEach } from "vitest";
import { useManualRefresh } from "./use-manual-refresh";
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let root: ReturnType<typeof createRoot>;
let api: ReturnType<typeof useManualRefresh>;
function Probe() {
  api = useManualRefresh();
  return <span>{String(api.refreshing)}</span>;
}
async function setup() {
  vi.useFakeTimers();
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await React.act(() => root.render(<Probe />));
}
afterEach(() => {
  React.act(() => root?.unmount());
  document.body.innerHTML = "";
  vi.useRealTimers();
});
it("executes once for rapid duplicate clicks and completes feedback at half a second", async () => {
  await setup();
  const operation = vi.fn();
  let pending: Promise<boolean>;
  await React.act(async () => {
    pending = api.run(operation);
    await api.run(operation);
  });
  expect(operation).toHaveBeenCalledTimes(1);
  expect(api.refreshing).toBe(true);
  await React.act(async () => {
    await vi.advanceTimersByTimeAsync(499);
  });
  expect(api.refreshing).toBe(true);
  await React.act(async () => {
    await vi.advanceTimersByTimeAsync(1);
    await pending!;
  });
  expect(api.refreshing).toBe(false);
});
it("does not add delay to a slow action or retry a failure", async () => {
  await setup();
  let finish!: () => void;
  let pending!: Promise<boolean>;
  const operation = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
  await React.act(() => {
    pending = api.run(operation);
  });
  await React.act(() => vi.advanceTimersByTimeAsync(1500));
  await React.act(async () => {
    finish();
    await pending;
  });
  expect(api.refreshing).toBe(false);
  expect(operation).toHaveBeenCalledOnce();
  let failed!: Promise<boolean>;
  const failure = vi.fn(async () => {
    throw Error("failure");
  });
  await React.act(() => {
    failed = api.run(failure);
  });
  await React.act(async () => {
    await vi.advanceTimersByTimeAsync(500);
    expect(await failed).toBe(false);
  });
  expect(failure).toHaveBeenCalledOnce();
  expect(api.refreshing).toBe(false);
});
