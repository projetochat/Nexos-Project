// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { RecordCard, RecordCardSection, RecordCardFooter } from "./record-card";
import { Card } from "../ui-kit";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

it("centralizes twelve-pixel record padding while leaving ordinary cards unchanged", async () => {
  const host = document.createElement("div"),
    root = createRoot(host);
  await React.act(() =>
    root.render(
      <>
        <RecordCard className="p-4 sm:p-5">Record</RecordCard>
        <Card>Other context</Card>
      </>,
    ),
  );
  const card = host.querySelector("[data-record-card]")!;
  expect(card.classList.contains("!p-3")).toBe(true);
  expect(card.className).not.toContain("sm:!p-");
  const other = Array.from(host.querySelectorAll("[data-ui-card]")).find(
    (node) => !node.hasAttribute("data-record-card"),
  )!;
  expect(other.classList.contains("p-4")).toBe(true);
  expect(other.classList.contains("!p-3")).toBe(false);
  await React.act(() => root.unmount());
});

it("preserves sectioned borders and footers with zero outer padding and twelve-pixel content insets", async () => {
  const host = document.createElement("div"),
    root = createRoot(host);
  await React.act(() =>
    root.render(
      <RecordCard padding={false}>
        <RecordCardSection className="p-4">Content</RecordCardSection>
        <RecordCardFooter className="mx-4 border-t py-2">Action</RecordCardFooter>
      </RecordCard>,
    ),
  );
  expect(host.querySelector("[data-record-card]")!.classList.contains("!p-0")).toBe(true);
  expect(host.querySelector("[data-record-card-section]")!.classList.contains("!p-3")).toBe(true);
  const footer = host.querySelector("[data-record-card-footer]")!;
  expect(footer.classList.contains("border-t")).toBe(true);
  expect(footer.classList.contains("!mx-3")).toBe(true);
  expect(footer.classList.contains("!py-3")).toBe(true);
  expect(footer.classList.contains("!px-0")).toBe(true);
  await React.act(() => root.unmount());
});

it("retains semantic roots, caller surface and event contracts", async () => {
  const host = document.createElement("div"),
    root = createRoot(host),
    open = vi.fn();
  await React.act(() =>
    root.render(
      <RecordCard
        as="article"
        surface={false}
        className="bg-surface-1 border rounded-xl"
        role="button"
        tabIndex={0}
        onDoubleClick={open}
        aria-label="Record"
      >
        Data
      </RecordCard>,
    ),
  );
  const card = host.querySelector("article")!;
  expect(card.getAttribute("aria-label")).toBe("Record");
  expect(card.className).not.toContain("bg-card");
  expect(card.classList.contains("bg-surface-1")).toBe(true);
  await React.act(() => card.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })));
  expect(open).toHaveBeenCalledOnce();
  await React.act(() => root.unmount());
});
