import { describe, expect, it, vi } from "vitest";
import { createClipboardImageQueue, normalizeClipboardImages } from "./clipboard-media";
describe("clipboard image format", () => {
  it("corrects a pasted JPEG labelled PNG without changing image bytes", async () => {
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70]);
    const original = new File([bytes], "image.png", { type: "image/png", lastModified: 123 });
    const [corrected] = await normalizeClipboardImages([original]);
    expect(corrected.type).toBe("image/jpeg");
    expect(corrected.name).toBe("image.jpg");
    expect(corrected.lastModified).toBe(123);
    expect(new Uint8Array(await corrected.arrayBuffer())).toEqual(bytes);
    expect(original.type).toBe("image/png");
  });

  it("preserves matching images, documents and unknown signatures for backend validation", async () => {
    const png = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10])], "a.png", {
      type: "image/png",
    });
    const document = new File(["%PDF-test"], "a.pdf", { type: "application/pdf" });
    const invalid = new File(["%PDF-test"], "a.png", { type: "image/png" });
    expect(await normalizeClipboardImages([png, document, invalid])).toEqual([
      png,
      document,
      invalid,
    ]);
    expect((await normalizeClipboardImages([invalid]))[0]).toBe(invalid);
  });

  it("recognizes PNG and WebP bytes despite a different clipboard image label", async () => {
    const png = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10])], "p.jpg", {
      type: "image/jpeg",
    });
    const webp = new File([new Uint8Array([82, 73, 70, 70, 0, 0, 0, 0, 87, 69, 66, 80])], "w.png", {
      type: "image/png",
    });
    const normalized = await normalizeClipboardImages([png, webp]);
    expect(normalized.map((file) => [file.name, file.type])).toEqual([
      ["p.png", "image/png"],
      ["w.webp", "image/webp"],
    ]);
  });
});

function deferredImage(name: string) {
  let finish!: (buffer: ArrayBuffer) => void;
  const read = new Promise<ArrayBuffer>((resolve) => {
    finish = resolve;
  });
  const file = new File([new Uint8Array([255, 216, 255])], name, { type: "image/png" });
  Object.defineProperty(file, "slice", { value: () => ({ arrayBuffer: () => read }) });
  return { file, finish: () => finish(new Uint8Array([255, 216, 255]).buffer) };
}

it("retains paste order across separate events even if the later image is ready first", async () => {
  const queue = createClipboardImageQueue();
  const first = deferredImage("first.png");
  const second = new File([new Uint8Array([255, 216, 255])], "second.png", { type: "image/png" });
  const received: string[] = [];
  const collect = (files: File[]) => {
    received.push(files[0].name);
  };
  const a = queue.enqueue([first.file], collect, () => {});
  const b = queue.enqueue([second], collect, () => {});
  await Promise.resolve();
  expect(received).toEqual([]);
  first.finish();
  await Promise.all([a, b]);
  expect(received).toEqual(["first.jpg", "second.jpg"]);
});

it("drops old context images and does not block new context pastes", async () => {
  const queue = createClipboardImageQueue(),
    first = deferredImage("old.png");
  const oldReady = vi.fn(),
    currentReady = vi.fn();
  const old = queue.enqueue([first.file], oldReady, () => {});
  await Promise.resolve();
  await Promise.resolve();
  queue.reset();
  const current = new File([new Uint8Array([255, 216, 255])], "new.png", { type: "image/png" });
  await queue.enqueue([current], currentReady, () => {});
  expect(currentReady).toHaveBeenCalledOnce();
  first.finish();
  await old;
  expect(oldReady).not.toHaveBeenCalled();
});

it("revalidates the session after reading clipboard bytes", async () => {
  const queue = createClipboardImageQueue(),
    first = deferredImage("old.png"),
    ready = vi.fn();
  let active = true;
  const result = queue.enqueue([first.file], ready, () => {
    if (!active) throw new DOMException("Obsolete", "AbortError");
  });
  await Promise.resolve();
  await Promise.resolve();
  active = false;
  first.finish();
  await expect(result).rejects.toMatchObject({ name: "AbortError" });
  expect(ready).not.toHaveBeenCalled();
});

it("preserves the original file if metadata inspection fails and keeps the rest of the batch", async () => {
  const original = new File(["test"], "original.png", { type: "image/png" });
  Object.defineProperty(original, "slice", {
    value: () => ({
      arrayBuffer: async () => {
        throw Error("Read failed");
      },
    }),
  });
  const good = new File([new Uint8Array([255, 216, 255])], "good.png", { type: "image/png" });
  const result = await normalizeClipboardImages([original, good]);
  expect(result[0]).toBe(original);
  expect(result[1].type).toBe("image/jpeg");
});
