import "reflect-metadata";
import { describe, expect, it, vi } from "vitest";
import { TelemetryController } from "./telemetry.controller";
describe("Telemetry configuration scope", () => {
  it("does not grant vehicle mutations through configuration access", () => {
    const save = vi.fn();
    const controller = new TelemetryController({} as never, { save } as never);
    expect(() =>
      controller.create("vehicles", { revision: 0, data: {} }, {
        permissions: ["telemetry.settings.configure"],
      } as never),
    ).toThrow("Sem acesso");
    expect(save).not.toHaveBeenCalled();
  });
  it("allows configuration resources", () => {
    const save = vi.fn();
    const controller = new TelemetryController({} as never, { save } as never);
    controller.create("rules", { revision: 0, data: {} }, {
      permissions: ["telemetry.settings.configure"],
    } as never);
    expect(save).toHaveBeenCalledWith("rules", null, 0, {}, expect.anything());
  });
  it("does not accept operational CRUD as configuration access", () => {
    const save = vi.fn();
    const controller = new TelemetryController({} as never, { save } as never);
    expect(() =>
      controller.create("rules", { revision: 0, data: {} }, {
        permissions: ["telemetry.configure"],
      } as never),
    ).toThrow("Sem acesso");
    expect(save).not.toHaveBeenCalled();
  });
});
