// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ tenant: vi.fn(), updateTenantAdministratorCredentials: vi.fn() }));
vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<typeof import("@tanstack/react-router")>()),
  createFileRoute: () => (options: unknown) => options,
}));
vi.mock("@/lib/trixus-api", async (original) => ({
  ...(await original<typeof import("@/lib/trixus-api")>()),
  platformApi: api,
}));
vi.mock("@/components/trixus-library", async (original) => ({
  ...(await original<typeof import("@/components/trixus-library")>()),
  Modal: ({ children, footer }: React.PropsWithChildren<{ footer: React.ReactNode }>) => (
    <div>
      {children}
      {footer}
    </div>
  ),
}));
import { TenantCredentialsModal } from "./admin.tenants";

it.each(["root", "customer"])(
  "loads %s administrator using the actual API contract without a global user name",
  async (id) => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    api.tenant.mockResolvedValue({
      detail: {
        users: [
          {
            status: "ACTIVE",
            presentationName: "Administrator of tenant",
            role: { key: "tenant_admin" },
            user: { id: "identity", email: "ADMIN@example.test" },
          },
        ],
      },
    });
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    try {
      await React.act(async () =>
        root.render(
          <TenantCredentialsModal
            tenant={
              {
                id,
                responsibleName: "Commercial contact",
                responsibleEmail: "contact@example.test",
              } as never
            }
            onClose={() => {}}
            onSaved={async () => {}}
          />,
        ),
      );
      const inputs = Array.from(host.querySelectorAll("input"));
      expect(inputs[0].value).toBe("Administrator of tenant");
      expect(inputs[1].value).toBe("admin@example.test");
      expect(inputs[2].value).toBe("");
      expect(inputs[2].disabled).toBe(true);
      expect(api.updateTenantAdministratorCredentials).not.toHaveBeenCalled();
    } finally {
      await React.act(async () => root.unmount());
      host.remove();
    }
  },
);
