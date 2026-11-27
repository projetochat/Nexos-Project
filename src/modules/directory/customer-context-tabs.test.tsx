// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { afterEach, it, expect, vi } from "vitest";
const queries = vi.hoisted(() => [] as TestQueryOptions[]);
vi.mock("@tanstack/react-query", () => ({
  useQuery: (options: TestQueryOptions) => {
    queries.push(options);
    return { data: [], isPending: false, isLoading: false };
  },
  useMutation: () => ({ mutate: vi.fn(), isPending: false }),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: import("react").PropsWithChildren) => <div>{children}</div>,
  PageContainer: ({ children }: import("react").PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("@/components/modal", () => ({
  Modal: ({
    open,
    children,
  }: import("react").ComponentProps<typeof import("@/components/modal").Modal>) =>
    open ? <div role="dialog">{children}</div> : null,
  ConfirmDialog: () => null,
}));
vi.mock("@/components/international-location-fields", () => ({
  CityAutocomplete: () => null,
  InternationalLocationFields: () => null,
}));
vi.mock("./contacts", () => ({
  ContactFormModal: () => null,
  CountryCodeSelect: () => null,
  contactPayload: vi.fn(),
}));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
import { ClientesPage } from "./customers";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let root: ReturnType<typeof createRoot> | undefined;
afterEach(() => {
  if (root) React.act(() => root!.unmount());
  document.body.innerHTML = "";
  queries.length = 0;
});
async function open(ticketTabs?: boolean) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await React.act(() => root!.render(<ClientesPage ticketTabs={ticketTabs} />));
  await React.act(() =>
    [...host.querySelectorAll("button")]
      .find((button) => button.textContent?.includes("Novo cliente"))!
      .click(),
  );
  return host;
}
it("suppresses ticket-specific tabs by default in the real customer form", async () => {
  const host = await open();
  const labels = [...host.querySelectorAll('[role="dialog"] button')].map((b) => b.textContent);
  expect(labels).not.toContain("Geral");
  expect(host.textContent).toContain("Nome Fantasia");
  for (const label of ["Filiais", "Departamentos", "Contatos"]) expect(labels).not.toContain(label);
  expect(
    queries
      .filter((q) =>
        ["customer-portal-users", "customer-branches", "customer-departments"].includes(
          q.queryKey[1],
        ),
      )
      .every((q) => q.enabled === false),
  ).toBe(true);
});
it("shows the three tabs only in the ticket context and resets displayed content on context change", async () => {
  const host = await open(true);
  for (const label of ["Filiais", "Departamentos", "Contatos"])
    expect(
      [...host.querySelectorAll('[role="dialog"] button')].some((b) => b.textContent === label),
    ).toBe(true);
  await React.act(() =>
    [...host.querySelectorAll("button")].find((b) => b.textContent === "Filiais")!.click(),
  );
  await React.act(() => root!.render(<ClientesPage ticketTabs={false} />));
  expect(
    [...host.querySelectorAll('[role="dialog"] button')].some((b) => b.textContent === "Filiais"),
  ).toBe(false);
  expect(host.textContent).toContain("Nome Fantasia");
});

type TestQueryOptions = { queryKey: readonly string[]; enabled?: boolean };
