// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it } from "vitest";
import { CallVideoTile, CallVideoGrid } from "./call-room-layout";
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
it("keeps four videos mounted while moving the spotlight between participants", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const host = document.createElement("div");
  root = createRoot(host);
  await React.act(async () =>
    root!.render(
      <CallVideoGrid live count={4}>
        {[1, 2, 3, 4].map((id) => (
          <CallVideoTile key={id}>
            <video data-participant={id} />
          </CallVideoTile>
        ))}
      </CallVideoGrid>,
    ),
  );
  const videos = Array.from(host.querySelectorAll("video"));
  await React.act(async () => host.querySelectorAll<HTMLButtonElement>("button")[1].click());
  expect(host.querySelectorAll('[data-expanded="true"]').length).toBe(1);
  expect(host.querySelector(".call-video-grid")?.getAttribute("data-focused")).toBe("true");
  await React.act(async () => host.querySelectorAll<HTMLButtonElement>("button")[2].click());
  expect(host.querySelectorAll('[data-expanded="true"]').length).toBe(1);
  expect(host.querySelectorAll(".call-video-tile")[2].getAttribute("data-expanded")).toBe("true");
  expect(Array.from(host.querySelectorAll("video"))).toEqual(videos);
  await React.act(async () => host.querySelectorAll<HTMLButtonElement>("button")[2].click());
  expect(host.querySelector(".call-video-grid")?.getAttribute("data-focused")).toBe("false");
});
