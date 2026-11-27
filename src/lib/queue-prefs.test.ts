// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { loadQueuePrefs, saveQueuePrefs } from "./queue-prefs";
afterEach(() => localStorage.clear());
it("keeps required queues enabled while preserving names and Stand By settings", () => {
  localStorage.setItem(
    "trixus.settings.queuePrefs.v1",
    JSON.stringify([
      { id: "leads", label: "Entrada", enabled: false },
      { id: "standby", label: "Pausa", enabled: false },
      { id: "ativas", label: "Atendendo", enabled: false },
      { id: "fila", label: "Espera", enabled: false },
    ]),
  );
  const prefs = loadQueuePrefs();
  expect(prefs.map((p) => p.id)).toEqual(["leads", "standby", "ativas", "fila"]);
  expect(prefs.filter((p) => p.id !== "standby").every((p) => p.enabled)).toBe(true);
  expect(prefs.find((p) => p.id === "standby")).toEqual({
    id: "standby",
    label: "Pausa",
    enabled: false,
  });
  saveQueuePrefs(prefs.map((p) => ({ ...p, enabled: false })));
  expect(
    JSON.parse(localStorage.getItem("trixus.settings.queuePrefs.v1")!).find(
      (p: { id: string }) => p.id === "ativas",
    ).enabled,
  ).toBe(true);
});
