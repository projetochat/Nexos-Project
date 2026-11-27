import { formatInstantInTimezone, localDateTimeParts } from "./message-local-time";
import {
  CONTACT_CUSTOM_FIELD_VARIABLE_KEY_STOP_WORDS,
  NATIVE_RESERVED_VARIABLE_KEYS,
} from "../crm/contact-custom-field-catalog";
import { formatPhoneVariable } from "../common/phone-display";

const NATIVE_VARIABLE_KEYS = new Set<string>(NATIVE_RESERVED_VARIABLE_KEYS);
const LEGACY_STOP_WORDS = new Set<string>(CONTACT_CUSTOM_FIELD_VARIABLE_KEY_STOP_WORDS);

export type TemplateCustomField = {
  table?: "CONTACTS" | "CUSTOMERS";
  label?: string | null;
  variableKey?: string | null;
  type?: string | null;
  mask?: string | null;
  value?: string | number | boolean | null;
};

export type TemplateContext = {
  contactName?: string | null;
  phone?: string | null;
  email?: string | null;
  instance?: string | null;
  department?: string | null;
  profile?: string | null;
  customer?: string | null;
  /** Values keyed by the persisted technical key. */
  customFields?: Record<string, string | number | boolean | null | undefined>;
  customFieldValues?: TemplateCustomField[];
  customerCustomFields?: Record<string, string | number | boolean | null | undefined>;
  customerCustomFieldValues?: TemplateCustomField[];
  now?: Date;
  timezone?: string | null;
};

export class MissingMessageClockError extends Error {
  constructor() {
    super("O instante de envio deve ser informado para resolver variaveis temporais.");
    this.name = "MissingMessageClockError";
  }
}

export function resolveMessageTemplate(text: string, context: TemplateContext = {}) {
  const requestedKeys = new Set(
    Array.from(text.matchAll(/{{\s*([^{}]+?)\s*}}/g), (match) =>
      normalizeVariable(match[1] ?? ""),
    ).filter(Boolean),
  );
  const values: Record<string, string> = {
    contato: context.contactName?.trim() ?? "",
    nome: context.contactName?.trim() ?? "",
    telefone: formatPhoneVariable(context.phone ?? ""),
    whatsapp: formatPhoneVariable(context.phone ?? ""),
    email: context.email?.trim() ?? "",
    instancia: context.instance?.trim() ?? "",
    departamento: context.department?.trim() ?? "",
    cliente: context.customer?.trim() ?? "",
    empresa: context.customer?.trim() ?? "",
  };
  values["contato.nome"] = values.nome;
  values["contato.telefone"] = values.telefone;
  values["contato.whatsapp"] = values.whatsapp;
  values["contato.email"] = values.email;
  values["cliente.nome"] = values.cliente;
  values["contato.cliente"] = values.cliente;
  values["contato.departamento"] = values.departamento;
  values["contato.perfil"] = context.profile?.trim() ?? "";
  for (const [technicalKey, value] of Object.entries(context.customFields ?? {})) {
    if (technicalKey.includes(".")) continue;
    const key = normalizeWords(technicalKey).join("_");
    if (key && requestedKeys.has(key) && !NATIVE_VARIABLE_KEYS.has(key)) {
      values[key] = renderUntyped(value);
    }
  }
  for (const [scope, source] of [
    ["contato", context.customFields],
    ["cliente", context.customerCustomFields],
  ] as const) {
    for (const [technicalKey, value] of Object.entries(source ?? {})) {
      if (technicalKey.includes(".")) continue;
      const key = `${scope}.${normalizeWords(technicalKey).join("_")}`;
      if (requestedKeys.has(key) && !(key in values)) values[key] = renderUntyped(value);
    }
  }
  for (const [scope, source] of [
    ["contato", context.customFieldValues],
    ["cliente", context.customerCustomFieldValues],
  ] as const) {
    for (const field of source ?? []) {
      if (field.table && field.table !== (scope === "contato" ? "CONTACTS" : "CUSTOMERS")) continue;
      if (!field.variableKey || field.variableKey.includes(".")) continue;
      const key = `${scope}.${normalizeWords(field.variableKey).join("_")}`;
      if (requestedKeys.has(key) && !(key in values)) {
        values[key] = renderCustomField(field, context.timezone);
      }
    }
  }
  const fields = (context.customFieldValues ?? [])
    .filter(
      (field) => (!field.table || field.table === "CONTACTS") && !field.variableKey?.includes("."),
    )
    .map((field) => {
      const officialKey = normalizeWords(field.variableKey ?? "").join("_");
      const labelWords = normalizeWords(field.label ?? "");
      const meaningful = labelWords.filter((word) => !LEGACY_STOP_WORDS.has(word));
      return {
        field,
        officialKey,
        aliases: Array.from(new Set([meaningful.join("_"), labelWords.join("_")])).filter(Boolean),
      };
    });
  const officialKeys = new Set(
    fields
      .map(({ officialKey }) => officialKey)
      .filter((key) => key && !NATIVE_VARIABLE_KEYS.has(key)),
  );
  const aliasUseCount = new Map<string, number>();
  for (const { aliases } of fields) {
    for (const alias of aliases) {
      if (NATIVE_VARIABLE_KEYS.has(alias) || officialKeys.has(alias)) continue;
      aliasUseCount.set(alias, (aliasUseCount.get(alias) ?? 0) + 1);
    }
  }
  for (const { field, officialKey, aliases } of fields) {
    const safeAliases = aliases.filter((alias) => aliasUseCount.get(alias) === 1);
    if (![officialKey, ...safeAliases].some((key) => requestedKeys.has(key))) continue;
    const rendered = renderCustomField(field, context.timezone);
    registerCustomValue(values, officialKey, rendered);
    for (const alias of safeAliases) registerCustomValue(values, alias, rendered);
  }
  return text.replace(/{{\s*([^{}]+?)\s*}}/g, (token, rawKey: string) => {
    const key = normalizeVariable(rawKey);
    if (key === "saudacao" || key === "cumprimento") {
      if (!context.now) throw new MissingMessageClockError();
      return greeting(context.now, context.timezone);
    }
    return key in values ? values[key] : token;
  });
}

function registerCustomValue(values: Record<string, string>, key: string, rendered: string) {
  if (key && !NATIVE_VARIABLE_KEYS.has(key) && !(key in values)) values[key] = rendered;
}

function renderUntyped(value: string | number | boolean | null | undefined) {
  return value === true ? "Sim" : value === false ? "Não" : String(value ?? "").trim();
}

function renderCustomField(field: TemplateCustomField, timezone?: string | null) {
  const value = field.value;
  if (value === null || value === undefined || value === "") return "";
  const type = field.type?.trim().toUpperCase();
  if (type === "CHECKBOX") {
    if (value === true || String(value).trim().toLowerCase() === "true") return "Sim";
    if (value === false || String(value).trim().toLowerCase() === "false") return "Não";
    return "";
  }
  const mask = parseMask(field.mask);
  if (type === "TEXT" && mask?.custom?.format === "phone") {
    return formatPhoneVariable(String(value));
  }
  if (type === "DATE") {
    if (mask?.date?.variant === "datetime") {
      const instant = new Date(String(value));
      return Number.isNaN(instant.getTime())
        ? String(value).trim()
        : formatInstantInTimezone(instant, timezone);
    }
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value).trim());
    return match ? `${match[3]}/${match[2]}/${match[1]}` : String(value).trim();
  }
  if (type === "LIST" && mask?.list?.variant === "multi") {
    return parseMultipleValues(value)
      .map((item) => `- ${item}`)
      .join("\n");
  }
  return renderUntyped(value);
}

type MessageFieldMask = {
  custom?: { format?: string };
  date?: { variant?: string };
  list?: { variant?: string };
};

function parseMask(value: string | null | undefined): MessageFieldMask | null {
  if (!value?.trim()) return null;
  try {
    return JSON.parse(value) as MessageFieldMask;
  } catch {
    return null;
  }
}

function parseMultipleValues(value: string | number | boolean) {
  const source = String(value).trim();
  if (!source) return [];
  try {
    const parsed = JSON.parse(source);
    if (Array.isArray(parsed))
      return parsed
        .map(String)
        .map((item) => item.trim())
        .filter(Boolean);
  } catch {
    // Legacy values may have been stored as a comma-separated string.
  }
  return source
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

// Scope separators are semantic: never collapse contato.codigo into contato_codigo.
function normalizeVariable(value: string) {
  return value
    .split(".")
    .map((part) => normalizeWords(part).join("_"))
    .join(".");
}

function normalizeWords(value: string) {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLocaleLowerCase("pt-BR")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .split("_")
    .filter(Boolean);
}

function greeting(now: Date, timezone?: string | null) {
  const hour = localDateTimeParts(now, timezone).hour;
  return hour < 12 ? "Bom dia" : hour < 18 ? "Boa tarde" : "Boa noite";
}
