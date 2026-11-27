import "reflect-metadata";
import { describe, it, expect } from "vitest";
import {
  defaultTicketDashboardWidgets,
  validateTicketDashboardWidgets,
} from "./dashboard-configuration";
describe("Ticket dashboard configuration", () => {
  it("accepts registered booleans and rejects unknown or empty payloads", () => {
    const value = defaultTicketDashboardWidgets();
    expect(validateTicketDashboardWidgets({ ...value, recent: false }).recent).toBe(false);
    expect(() => validateTicketDashboardWidgets({ ...value, foreign: true })).toThrow();
    expect(() => validateTicketDashboardWidgets({ ...value, total: "yes" })).toThrow();
    expect(() =>
      validateTicketDashboardWidgets(
        Object.fromEntries(Object.keys(value).map((key) => [key, false])),
      ),
    ).toThrow();
  });
  it("requires dashboard-specific grants while preserving ticket-list authorization", async () => {
    const { TicketsController } = await import("./tickets.controller");
    const prototype = TicketsController.prototype;
    expect(Reflect.getMetadata("permissions", prototype.dashboard)).toEqual([
      "tickets.dashboard.read",
    ]);
    expect(Reflect.getMetadata("permissions", prototype.updateDashboardConfiguration)).toEqual([
      "tickets.dashboard.read",
      "tickets.dashboard.configure",
    ]);
    expect(Reflect.getMetadata("permissions", prototype.summary)).toEqual(["tickets.read"]);
  });
});
