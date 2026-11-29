// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import { CallParticipantAvatar } from "./call-participant-avatar";
it("uses the participant photo and their own initials if unavailable", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const container = document.createElement("div"),
    root = createRoot(container);
  await React.act(async () =>
    root.render(<CallParticipantAvatar name="Douglas Rezende" src="/contact-photo.png" />),
  );
  expect(container.querySelector("img")?.getAttribute("src")).toBe("/contact-photo.png");
  expect(container.querySelector("img")?.alt).toBe("Foto de Douglas Rezende");
  await React.act(async () => container.querySelector("img")!.dispatchEvent(new Event("error")));
  expect(container.querySelector("img")).toBeNull();
  expect(container.textContent).toBe("DR");
  await React.act(async () => root.unmount());
});
