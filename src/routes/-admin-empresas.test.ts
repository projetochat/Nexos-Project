import { readFileSync, existsSync } from "node:fs";
import { it, expect } from "vitest";
it("mantém somente o cadastro canônico de Clientes sem tela paralela", () => {
  for (const name of ["clientes.tsx", "admin.empresas.tsx"])
    expect(existsSync(new URL("./" + name, import.meta.url))).toBe(false);
  const legacyCustomerRoute = readFileSync(
    new URL("./atendimento.clientes.tsx", import.meta.url),
    "utf8",
  );
  expect(legacyCustomerRoute).toContain('throw redirect({ to: "/contatos" })');
  expect(legacyCustomerRoute).not.toContain("CustomerWorkspace");
  const route = readFileSync(new URL("./cadastros_.clientes.tsx", import.meta.url), "utf8");
  expect(route).toContain("@/modules/directory/customers");
  expect(route).not.toContain('from "./clientes"');
  const source = readFileSync(
    new URL("../modules/directory/customers.tsx", import.meta.url),
    "utf8",
  );
  expect(source).toContain("<CustomerFormModal");
  expect(source).not.toContain("CentralClientEnrollment");
});
