// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { AudioTranscription } from "./audio-transcription";
import { setAutomaticAudioTranscription } from "@/lib/automatic-audio-transcription";
const state = vi.hoisted(() => ({ status: vi.fn(), start: vi.fn() }));
vi.mock("@/lib/trixus-api", () => ({ audioTranscriptionApi: state }));
vi.mock("@/lib/unified-session-runtime", () => ({
  usePresentedSession: (fn: (s: unknown) => unknown) =>
    fn({ user: { id: "audio-user", empresaId: "tenant" } }),
  captureUnifiedSessionRequestGuard: () => () => {},
}));
vi.mock("@/lib/conversation-query-authorization", () => ({
  conversationAuthorizationScope: () => "tenant/audio-user",
}));
let root: ReturnType<typeof createRoot> | undefined;
afterEach(async () => {
  await React.act(async () => root?.unmount());
  root = undefined;
  localStorage.clear();
  vi.unstubAllGlobals();
});
it("does not start automatically by default, and enables the same existing transcription endpoint", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(private callback: (v: unknown) => void) {}
      observe() {
        this.callback([{ isIntersecting: true }]);
      }
      disconnect() {}
    },
  );
  state.status.mockResolvedValue(null);
  state.start.mockResolvedValue({ status: "ready", content: "Teste", error: null });
  const host = document.createElement("div");
  root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await React.act(async () => {
    root!.render(
      <QueryClientProvider client={client}>
        <AudioTranscription conversationId="c" messageId="m" />
      </QueryClientProvider>,
    );
    await new Promise((r) => setTimeout(r, 25));
  });
  expect(state.start).not.toHaveBeenCalled();
  await React.act(async () => {
    setAutomaticAudioTranscription("audio-user", true);
    await new Promise((r) => setTimeout(r, 25));
  });
  await React.act(async () => {
    await new Promise((r) => setTimeout(r, 25));
  });
  expect(state.start).toHaveBeenCalledWith("c", "m");
  expect(host.textContent).toContain("Teste");
});
