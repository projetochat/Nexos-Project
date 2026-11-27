import { it, expect } from "vitest";
import {
  mergeMessageVariables,
  CONNECTION_MESSAGE_VARIABLES,
  orderMessageVariables,
} from "./message-variable-options";
import { qualifiedCustomFieldVariableKey } from "./message-variables";
it("offers qualified Contact and Customer tokens with distinct sources", () => {
  expect(
    mergeMessageVariables(
      [],
      [
        { label: "Código", variableKey: "codigo", table: "CONTACTS" },
        { label: "Código", variableKey: "codigo", table: "CUSTOMERS" },
      ],
    ).map((value) => value.token),
  ).toEqual(["{{contato.codigo}}", "{{cliente.codigo}}"]);
});
it("treats legacy definitions without table as Contact and deduplicates scoped tokens", () => {
  expect(
    mergeMessageVariables(["{{contato.codigo}}"], [{ label: "Código", variableKey: "codigo" }]),
  ).toHaveLength(1);
});
it("keeps qualifier syntax separate and rejects an inconsistent prefix", () => {
  expect(qualifiedCustomFieldVariableKey("CUSTOMERS", "codigo_cliente")).toBe(
    "cliente.codigo_cliente",
  );
  expect(qualifiedCustomFieldVariableKey("CONTACTS", "contato.codigo")).toBe("contato.codigo");
  expect(qualifiedCustomFieldVariableKey("CUSTOMERS", "contato.codigo")).toBe("");
});
it("offers supported qualified native names for new messages", () => {
  expect(CONNECTION_MESSAGE_VARIABLES).toContain("{{contato.nome}}");
  expect(CONNECTION_MESSAGE_VARIABLES).toContain("{{contato.cliente}}");
  expect(CONNECTION_MESSAGE_VARIABLES).toContain("{{contato.departamento}}");
  expect(CONNECTION_MESSAGE_VARIABLES).toContain("{{contato.perfil}}");
  expect(CONNECTION_MESSAGE_VARIABLES).not.toContain("{{cliente.nome}}");
  expect(CONNECTION_MESSAGE_VARIABLES).not.toContain("{{departamento}}");
  expect(CONNECTION_MESSAGE_VARIABLES).not.toContain("{{nome}}");
});

it("orders context before configured custom fields without changing tokens", () => {
  const tokens = [
    "{{contato.sexo}}",
    "{{perfil}}",
    "{{cliente.nome}}",
    "{{contato.nome}}",
    "{{instancia}}",
    "{{saudacao}}",
    "{{departamento}}",
    "{{cliente.codigo}}",
  ];
  expect(orderMessageVariables(tokens.map((token) => ({ token }))).map((x) => x.token)).toEqual([
    "{{saudacao}}",
    "{{instancia}}",
    "{{contato.nome}}",
    "{{cliente.nome}}",
    "{{departamento}}",
    "{{perfil}}",
    "{{contato.sexo}}",
    "{{cliente.codigo}}",
  ]);
});

it("places contact phone and email immediately after the contact name", () => {
  const tokens = mergeMessageVariables(CONNECTION_MESSAGE_VARIABLES, []).map((item) => item.token);
  const name = tokens.indexOf("{{contato.nome}}");
  expect(tokens.slice(name, name + 3)).toEqual([
    "{{contato.nome}}",
    "{{contato.telefone}}",
    "{{contato.email}}",
  ]);
});
