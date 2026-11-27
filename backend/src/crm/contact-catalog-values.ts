import { BadRequestException, ConflictException } from "@nestjs/common";
import { ContactCustomFieldType } from "../generated/prisma";
export function parseContactCustomFieldType(value: string) {
  const normalized = value.trim().toUpperCase();
  if (["TEXT", "NUMBER", "CHECKBOX", "LIST", "DATE"].includes(normalized)) {
    return normalized as ContactCustomFieldType;
  }
  throw new BadRequestException("Tipo de campo inválido.");
}
export const SUPPORTED_CONTACT_CUSTOM_FIELD_FORMATS = new Set([
  "cpf_cnpj",
  "cep",
  "phone",
  "email",
  "city",
]);
export function assertSupportedContactCustomFieldFormat(mask: string) {
  if (!mask.trim().startsWith("{")) return;
  try {
    const parsed = JSON.parse(mask) as { custom?: { format?: unknown } };
    const format = parsed.custom?.format;
    if (format !== undefined && !SUPPORTED_CONTACT_CUSTOM_FIELD_FORMATS.has(String(format))) {
      throw new BadRequestException("Formato de campo personalizado inválido.");
    }
  } catch (error) {
    if (error instanceof BadRequestException) throw error;
  }
}
export function unique<T>(items: T[]) {
  return [...new Set(items)];
}
export function normalizeCatalogName(value: string) {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}
export function hasDeletionVariableReference(value: unknown, token: string | string[]) {
  const normalize = (key: string) =>
    key
      .split(".")
      .map((part) =>
        part
          .normalize("NFKD")
          .replace(/[\u0300-\u036f]/g, "")
          .trim()
          .toLocaleLowerCase("pt-BR")
          .replace(/[^a-z0-9]+/g, "_")
          .replace(/^_+|_+$/g, ""),
      )
      .join(".");
  const keys = new Set(
    (Array.isArray(token) ? token : [token]).map((item) =>
      normalize(item.replace(/^{{\s*|\s*}}$/g, "")),
    ),
  );
  const visit = (item: unknown): boolean => {
    if (typeof item === "string")
      return Array.from(item.matchAll(/{{\s*([^{}]+?)\s*}}/g)).some((match) =>
        keys.has(normalize(match[1])),
      );
    if (Array.isArray(item)) return item.some(visit);
    if (item && typeof item === "object") return Object.values(item).some(visit);
    return false;
  };
  return visit(value);
}
export function handleContactCatalogUniqueError(
  error: unknown,
  kind: "department" | "profile",
  name: string,
): never {
  if (isPrismaError(error, "P2002")) {
    throw new ConflictException({
      code:
        kind === "department"
          ? "CONTACT_DEPARTMENT_ALREADY_EXISTS"
          : "CONTACT_PROFILE_ALREADY_EXISTS",
      message:
        kind === "department"
          ? `Departamento do Contato "${name}" já existente.`
          : `Perfil do Contato "${name}" já existente.`,
    });
  }
  throw error;
}
export function isPrismaError(error: unknown, code: string) {
  return typeof error === "object" && error !== null && "code" in error && error.code === code;
}
