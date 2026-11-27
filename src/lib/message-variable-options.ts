import { qualifiedCustomFieldVariableKey } from "./message-variables";
export const CONNECTION_MESSAGE_VARIABLES = [
  "{{saudacao}}",
  "{{instancia}}",
  "{{contato.nome}}",
  "{{contato.cliente}}",
  "{{contato.departamento}}",
  "{{contato.perfil}}",
  "{{contato.telefone}}",
  "{{contato.email}}",
];

const CONNECTION_MESSAGE_VARIABLE_DESCRIPTIONS: Record<string, string> = {
  "{{contato.nome}}": "Nome do contato.",
  "{{contato.telefone}}": "Telefone do contato.",
  "{{contato.whatsapp}}": "WhatsApp do contato.",
  "{{contato.email}}": "E-mail do contato.",
  "{{contato.cliente}}": "Nome do cliente vinculado ao contato.",
  "{{contato.departamento}}": "Departamento do contato.",
  "{{contato.perfil}}": "Perfil do contato.",
  "{{cliente.nome}}": "Nome do cliente vinculado ao contato.",
  "{{saudacao}}": "Bom dia, Boa tarde e Boa noite conforme o fuso horário da instância.",
  "{{contato}}": "Nome do contato (equivalente a {{nome}}).",
  "{{nome}}": "Nome do contato.",
  "{{telefone}}": "Telefone do contato.",
  "{{email}}": "E-mail do contato.",
  "{{instancia}}": "Instância da conversa.",
  "{{cliente}}": "Cliente do contato.",
  "{{empresa}}": "Empresa do contato (equivalente a {{cliente}}).",
  "{{departamento}}": "Departamento do contato.",
};

export function mergeMessageVariables(
  baseTokens: string[],
  customFields: Array<{
    label: string;
    variableKey: string;
    table?: "CONTACTS" | "CUSTOMERS";
    qualifiedVariableKey?: string;
  }>,
) {
  const variables = baseTokens.map((token) => ({
    token,
    description: CONNECTION_MESSAGE_VARIABLE_DESCRIPTIONS[token] ?? "Variável disponível.",
  }));
  const knownTokens = new Set(baseTokens);

  customFields.forEach((field) => {
    const qualifiedKey = qualifiedCustomFieldVariableKey(
      field.table ?? "CONTACTS",
      field.variableKey,
    );
    const token = qualifiedKey ? `{{${qualifiedKey}}}` : null;
    if (!token || knownTokens.has(token)) return;
    knownTokens.add(token);
    variables.push({
      token,
      description: `Campo adicional de ${field.table === "CUSTOMERS" ? "Clientes" : "Contatos"}: ${field.label}.`,
    });
  });

  return orderMessageVariables(variables);
}

/** Native context first; unknown/custom tokens keep their configured relative order. */
export function orderMessageVariables<T extends { token: string }>(variables: readonly T[]): T[] {
  const groups = [
    ["saudacao"],
    ["instancia"],
    ["contato.nome", "nome", "contato"],
    ["contato.telefone", "contato.whatsapp", "telefone", "whatsapp"],
    ["contato.email", "email"],
    ["contato.cliente", "cliente.nome", "cliente", "empresa"],
    ["departamento", "contato.departamento"],
    ["perfil", "contato.perfil"],
  ];
  const rank = (token: string) => {
    const key = token.replace(/[{}\s]/g, "").toLocaleLowerCase("pt-BR");
    const index = groups.findIndex((group) => group.includes(key));
    return index < 0 ? groups.length : index;
  };
  return variables
    .map((item, index) => ({ item, index }))
    .sort((a, b) => rank(a.item.token) - rank(b.item.token) || a.index - b.index)
    .map(({ item }) => item);
}
