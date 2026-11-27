// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import {
  alertIconSizeForLines,
  measureAlertTextLines,
  refreshAdaptiveAlertIcons,
  observeAdaptiveAlertIcons,
} from "./use-adaptive-alert-icons";

function rect(top: number, width = 100, height = 20) {
  return {
    top,
    bottom: top + height,
    left: 0,
    right: width,
    width,
    height,
    x: 0,
    y: top,
    toJSON() {
      return {};
    },
  } as DOMRect;
}
function mockRows() {
  return vi.spyOn(Range.prototype, "getClientRects").mockImplementation(function (this: Range) {
    const owner = this.startContainer.parentElement;
    const rows =
      owner?.getAttribute("data-test-rows")?.split(",").filter(Boolean).map(Number) ?? [];
    return rows.map((top) => rect(top)) as unknown as DOMRectList;
  });
}
// jsdom has no layout engine. Simulated range rectangles represent browser text rows.
if (!Range.prototype.getClientRects)
  Object.defineProperty(Range.prototype, "getClientRects", { configurable: true, value: () => [] });
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

it("uses 15px for one row, 25px for two, and 30px for three or more", () => {
  expect([1, 2, 3, 6].map(alertIconSizeForLines)).toEqual([15, 25, 30, 30]);
});

it("counts rendered rows across paragraphs and deduplicates inline emphasis while ignoring hidden text/buttons/icons", () => {
  mockRows();
  document.body.innerHTML =
    '<div data-standard-alert><svg><text data-test-rows="0">Icon</text></svg><div><p data-test-rows="0">Text <strong data-test-rows="0">bold</strong></p><p data-test-rows="24,44">Two wrapped lines</p><p hidden data-test-rows="70">Hidden</p><button data-test-rows="90">Action</button></div></div>';
  expect(measureAlertTextLines(document.body.firstElementChild!)).toBe(3);
});

it("updates semantic and manual red/yellow/blue boxes without changing text, color, or unrelated cards", () => {
  mockRows();
  document.body.innerHTML =
    '<div data-standard-alert="destructive" class="text-foreground"><svg></svg><p data-test-rows="0">Red</p></div><div class="border bg-warning/10"><svg class="lucide-triangle-alert"></svg><p data-test-rows="0,20">Yellow</p></div><div data-profile-info-alert class="text-blue-700"><svg></svg><p data-test-rows="0,20,40">Blue</p></div><div data-ui-card><svg></svg><p data-test-rows="0">KPI</p></div>';
  const text = document.body.textContent;
  refreshAdaptiveAlertIcons(document);
  const [red, yellow, blue, card] = Array.from(document.body.children) as HTMLElement[];
  expect([red, yellow, blue].map((box) => box.style.getPropertyValue("--alert-icon-size"))).toEqual(
    ["15px", "25px", "30px"],
  );
  expect(card.style.getPropertyValue("--alert-icon-size")).toBe("");
  expect((red.querySelector("svg") as SVGElement).style.getPropertyValue("width")).toBe("15px");
  expect((red.querySelector("svg") as SVGElement).style.getPropertyPriority("width")).toBe(
    "important",
  );
  expect(document.body.textContent).toBe(text);
  expect(blue.className).toBe("text-blue-700");
  yellow.querySelector("p")!.setAttribute("data-test-rows", "0");
  refreshAdaptiveAlertIcons(document);
  expect(yellow.style.getPropertyValue("--alert-icon-size")).toBe("15px");
});

it("shares one observer lifecycle, ignores its own attributes, and refreshes dynamic text and resizing", () => {
  mockRows();
  let mutationCallback: MutationCallback | undefined;
  let resizeCallback: ResizeObserverCallback | undefined;
  const disconnect = vi.fn(),
    resizeDisconnect = vi.fn();
  const observe = vi.fn();
  vi.stubGlobal(
    "MutationObserver",
    class {
      constructor(cb: MutationCallback) {
        mutationCallback = cb;
      }
      observe = observe;
      disconnect = disconnect;
    },
  );
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(cb: ResizeObserverCallback) {
        resizeCallback = cb;
      }
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = resizeDisconnect;
    },
  );
  const frames: FrameRequestCallback[] = [];
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
    frames.push(cb);
    return frames.length;
  });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => undefined);
  document.body.innerHTML =
    '<div data-standard-alert><svg></svg><p data-test-rows="0">Text</p></div>';
  const first = observeAdaptiveAlertIcons(document),
    second = observeAdaptiveAlertIcons(document);
  expect(observe).toHaveBeenCalledTimes(1);
  expect(observe.mock.calls[0][1]).toEqual({ childList: true, subtree: true, characterData: true });
  frames.shift()!(0);
  const box = document.body.firstElementChild as HTMLElement;
  expect(box.style.getPropertyValue("--alert-icon-size")).toBe("15px");
  box.querySelector("p")!.setAttribute("data-test-rows", "0,20");
  resizeCallback!([], {} as ResizeObserver);
  mutationCallback!([], {} as MutationObserver);
  expect(frames).toHaveLength(1);
  frames.shift()!(0);
  expect(box.style.getPropertyValue("--alert-icon-size")).toBe("25px");
  first();
  expect(disconnect).not.toHaveBeenCalled();
  second();
  expect(disconnect).toHaveBeenCalledOnce();
  expect(resizeDisconnect).toHaveBeenCalledOnce();
  vi.unstubAllGlobals();
});

it("sizes the Warning icon inside its frame and leaves content icons and colors intact", () => {
  mockRows();
  document.body.innerHTML =
    '<div data-confirmation-warning><span data-alert-icon-frame aria-hidden="true" class="text-destructive bg-destructive/10"><svg class="lucide-triangle-alert"></svg></span><div><p data-test-rows="0,20">Two lines</p><svg data-content-icon class="text-primary"></svg></div></div>';
  const box = document.body.firstElementChild as HTMLElement;
  const icon = box.querySelector("[data-alert-icon-frame] > svg") as SVGElement;
  const contentIcon = box.querySelector("[data-content-icon]") as SVGElement;
  refreshAdaptiveAlertIcons(document);
  expect(icon.style.getPropertyValue("width")).toBe("25px");
  expect(icon.style.getPropertyValue("height")).toBe("25px");
  expect(contentIcon.style.getPropertyValue("width")).toBe("");
  expect(icon.classList.contains("lucide-triangle-alert")).toBe(true);
  expect(box.querySelector("[data-alert-icon-frame]")?.className).toBe(
    "text-destructive bg-destructive/10",
  );
  box.querySelector("p")!.setAttribute("data-test-rows", "0");
  refreshAdaptiveAlertIcons(document);
  expect(icon.style.getPropertyValue("width")).toBe("15px");
});
