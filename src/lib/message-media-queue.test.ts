import { describe, expect, it, vi } from "vitest";
import { filesFromTransfer, messageMediaType, sendMediaQueue } from "./message-media-queue";

describe("message media queue", () => {
  it("extracts clipboard item files when the browser does not populate files", () => {
    const file = new File(["image"], "image.png", { type: "image/png" });
    expect(
      filesFromTransfer({
        files: [] as unknown as FileList,
        items: [
          { kind: "string", getAsFile: () => null },
          { kind: "file", getAsFile: () => file },
          { kind: "file", getAsFile: () => null },
        ] as unknown as DataTransferItemList,
      }),
    ).toEqual([file]);
  });

  it("classifies images, videos and documents", () => {
    expect(messageMediaType({ type: "image/jpeg" } as File)).toBe("image");
    expect(messageMediaType({ type: "video/mp4" } as File)).toBe("video");
    expect(messageMediaType({ type: "application/pdf" } as File)).toBe("document");
  });

  it("extracts every transferred file in its original order", () => {
    const files = [
      { name: "photo.png", type: "image/png" },
      { name: "document.pdf", type: "application/pdf" },
    ] as File[];
    expect(filesFromTransfer({ files: files as unknown as FileList, items: [] as never })).toEqual(
      files,
    );
  });

  it("keeps sending after an individual failure and reports only failed items", async () => {
    const send = vi.fn(async (item: string) => {
      if (item === "second") throw new Error("failed");
    });
    const sent: string[] = [];

    const result = await sendMediaQueue(["first", "second", "third"], send, (item) =>
      sent.push(item),
    );

    expect(sent).toEqual(["first", "third"]);
    expect(send.mock.calls.map(([item]) => item)).toEqual(["first", "second", "third"]);
    expect(result.remaining).toEqual(["second"]);
    expect(result.error).toBeInstanceOf(Error);
  });

  it("preserves selection order when every item succeeds", async () => {
    const order: string[] = [];
    const result = await sendMediaQueue(
      ["first", "second", "third"],
      async (item) => void order.push(`send:${item}`),
      (item) => void order.push(`done:${item}`),
    );

    expect(order).toEqual([
      "send:first",
      "done:first",
      "send:second",
      "done:second",
      "send:third",
      "done:third",
    ]);
    expect(result).toEqual({ remaining: [], error: null });
  });

  it.each([false, true])(
    "stops remaining uploads when the session changes during a request (request fails: %s)",
    async (requestFails) => {
      let current = true;
      const sent = vi.fn();
      const send = vi.fn(async () => {
        current = false;
        if (requestFails) throw new Error("late request failure");
      });
      const assertCurrent = () => {
        if (!current) throw new DOMException("Context changed", "AbortError");
      };

      await expect(
        sendMediaQueue(["old-file", "next-file"], send, sent, assertCurrent),
      ).rejects.toMatchObject({ name: "AbortError" });
      expect(send).toHaveBeenCalledTimes(1);
      expect(sent).not.toHaveBeenCalled();
    },
  );

  it("does not upload when the captured session is already obsolete", async () => {
    const send = vi.fn();
    await expect(
      sendMediaQueue(["file"], send, vi.fn(), () => {
        throw new DOMException("Context changed", "AbortError");
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(send).not.toHaveBeenCalled();
  });
});
