import { expect, it } from "vitest";
import { dashboardAccess, firstAllowedDashboard } from "./dashboard-access";
const modules = { chat: true, tickets: true, telemetry: true, subscriptions: true };
it("selects Admin before Chat for the root with its explicit grant", () =>
  expect(
    firstAllowedDashboard(
      dashboardAccess(
        { permissions: ["central.access", "platform.dashboard.read", "dashboard.read"] },
        modules,
      ),
    ),
  ).toBe("admin"));
it("does not grant Admin without root access", () =>
  expect(
    firstAllowedDashboard(
      dashboardAccess(
        { permissions: ["platform.dashboard.read", "tickets.dashboard.read"] },
        modules,
      ),
    ),
  ).toBe("tickets"));
it("skips disabled modules despite grants", () =>
  expect(
    firstAllowedDashboard(
      dashboardAccess(
        { permissions: ["dashboard.read", "subscriptions.dashboard.read"] },
        { ...modules, chat: false },
      ),
    ),
  ).toBe("subscriptions"));
it("keeps portal and anonymous users out of operational dashboards", () => {
  expect(
    firstAllowedDashboard(
      dashboardAccess(
        {
          roleKey: "customer_portal",
          permissions: ["dashboard.read", "central.access", "platform.dashboard.read"],
        },
        modules,
      ),
    ),
  ).toBeNull();
  expect(firstAllowedDashboard(dashboardAccess(null, modules))).toBeNull();
});
