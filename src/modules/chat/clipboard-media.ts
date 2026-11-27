/** Clipboard providers can label JPEG bytes as PNG. Preserve bytes and correct only known images. */
export async function normalizeClipboardImages(files: readonly File[]): Promise<File[]> {
  return Promise.all(
    files.map(async (file) => {
      if (!file.type.startsWith("image/")) return file;
      let signature: Uint8Array;
      try {
        signature = new Uint8Array(await file.slice(0, 12).arrayBuffer());
      } catch {
        return file;
      }
      const startsWith = (bytes: number[]) =>
        bytes.every((value, index) => signature[index] === value);
      const detected = startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
        ? { mime: "image/png", extension: ".png" }
        : startsWith([0xff, 0xd8, 0xff])
          ? { mime: "image/jpeg", extension: ".jpg" }
          : startsWith([0x52, 0x49, 0x46, 0x46]) &&
              [0x57, 0x45, 0x42, 0x50].every((value, index) => signature[index + 8] === value)
            ? { mime: "image/webp", extension: ".webp" }
            : null;
      if (!detected || detected.mime === file.type) return file;
      const name = /\.(?:png|jpe?g|webp)$/i.test(file.name)
        ? file.name.replace(/\.(?:png|jpe?g|webp)$/i, detected.extension)
        : file.name + detected.extension;
      return new File([file], name, { type: detected.mime, lastModified: file.lastModified });
    }),
  );
}

export function createClipboardImageQueue() {
  let generation = 0;
  let pending = Promise.resolve();
  return {
    reset() {
      generation += 1;
      pending = Promise.resolve();
    },
    enqueue(files: readonly File[], ready: (files: File[]) => void, assertCurrent: () => void) {
      const captured = generation;
      pending = pending
        .catch(() => {})
        .then(async () => {
          if (captured !== generation) return;
          assertCurrent();
          const normalized = await normalizeClipboardImages(files);
          if (captured !== generation) return;
          assertCurrent();
          ready(normalized);
        });
      return pending;
    },
  };
}
