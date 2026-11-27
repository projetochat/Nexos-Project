export type CompanyRegistry = {
  name: string;
  legalName: string;
  zipCode: string;
  address: string;
  addressNumber: string;
  addressComplement: string;
  neighborhood: string;
  city: string;
  state: string;
};
export function validCnpj(value: string): boolean {
  if (!/^\d{14}$/.test(value) || /^(\d)\1+$/.test(value)) return false;
  const digit = (base: string) => {
    let weight = base.length - 7;
    let sum = 0;
    for (const char of base) {
      sum += Number(char) * weight--;
      if (weight < 2) weight = 9;
    }
    const rest = sum % 11;
    return rest < 2 ? 0 : 11 - rest;
  };
  return (
    digit(value.slice(0, 12)) === Number(value[12]) &&
    digit(value.slice(0, 13)) === Number(value[13])
  );
}
export async function fetchCompanyRegistry(
  cnpj: string,
  signal: AbortSignal,
): Promise<CompanyRegistry> {
  if (!validCnpj(cnpj)) throw new Error("Informe um CNPJ válido para consultar.");
  const response = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${cnpj}`, {
    signal,
    credentials: "omit",
    referrerPolicy: "no-referrer",
  });
  if (!response.ok)
    throw new Error(
      response.status === 404
        ? "CNPJ não encontrado."
        : "Consulta de CNPJ indisponível. Você pode preencher manualmente.",
    );
  const data: unknown = await response.json();
  if (!data || typeof data !== "object") throw new Error("Resposta inválida da consulta de CNPJ.");
  const record = data as Record<string, unknown>;
  const text = (key: string) =>
    typeof record[key] === "string" ? (record[key] as string).trim().slice(0, 250) : "";
  if (text("cnpj").replace(/\D/g, "") !== cnpj || !text("razao_social"))
    throw new Error("Resposta incompatível com o CNPJ consultado.");
  return {
    name: text("nome_fantasia") || text("razao_social"),
    legalName: text("razao_social"),
    zipCode: text("cep").replace(/\D/g, ""),
    address: [text("descricao_tipo_de_logradouro"), text("logradouro")].filter(Boolean).join(" "),
    addressNumber: text("numero"),
    addressComplement: text("complemento"),
    neighborhood: text("bairro"),
    city: text("municipio"),
    state: text("uf"),
  };
}
export function fillEmptyCompanyFields<T extends Record<string, unknown>>(
  current: T,
  fields: Record<string, unknown>,
): T {
  const next = { ...current };
  for (const [key, value] of Object.entries(fields))
    if (
      key in current &&
      typeof current[key] === "string" &&
      !(current[key] as string).trim() &&
      typeof value === "string" &&
      value.trim()
    )
      (next as Record<string, unknown>)[key] = value;
  return next;
}
