// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it } from "vitest";
import { CallVideoTile } from "./call-room-layout";
let root: ReturnType<typeof createRoot> | undefined;
afterEach(async () => {
  await React.act(async () => root?.unmount());
  root = undefined;
});
it("expands and restores the same video element without interrupting its media", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const host = document.createElement("div");
  root = createRoot(host);
  await React.act(async () =>
    root!.render(
      <CallVideoTile>
        <video />
      </CallVideoTile>,
    ),
  );
  const video = host.querySelector("video");
  await React.act(async () => host.querySelector("button")!.click());
  expect(host.firstElementChild?.getAttribute("data-expanded")).toBe("true");
  expect(host.querySelector("video")).toBe(video);
  await React.act(async () => host.querySelector("button")!.click());
  expect(host.firstElementChild?.getAttribute("data-expanded")).toBe("false");
  expect(host.querySelector("video")).toBe(video);
});
