import {
  canonicalContactFieldVariableKey,
  CONTACT_CUSTOM_FIELD_VARIABLE_KEY_STOP_WORDS,
  NATIVE_CONTACT_FIELD_NAMES,
  NATIVE_MESSAGE_VARIABLE_KEYS,
  NATIVE_RESERVED_VARIABLE_KEYS,
  normalizeCanonicalContactFieldName,
} from "../../backend/src/crm/contact-custom-field-catalog";
import { formatPhoneVariable } from "../../backend/src/common/phone-display";

export { NATIVE_CONTACT_FIELD_NAMES, NATIVE_MESSAGE_VARIABLE_KEYS };

export type MessageVariableField = {
  label: string;
  variableKey?: string | null;
  qualifiedVariableKey?: string | null;
  table?: "CONTACTS" | "CUSTOMERS";
  type?: string | null;
  mask?: string | null;
  value?: string | boolean | number | null;
};

export type MessageVariableContext = {
  contactName?: string | null;
  phone?: string | null;
  email?: string | null;
  instance?: string | null;
  customer?: string | null;
  department?: string | null;
  profile?: string | null;
  customFields?: Record<string, string | boolean | number | null | undefined>;
  customFieldValues?: MessageVariableField[];
  customerCustomFields?: Record<string, string | boolean | number | null | undefined>;
  customerCustomFieldValues?: MessageVariableField[];
  now?: Date;
  timezone?: string | null;
};

const VARIABLE_NAME_STOP_WORDS = new Set<string>(CONTACT_CUSTOM_FIELD_VARIABLE_KEY_STOP_WORDS);
const NATIVE_MESSAGE_VARIABLE_KEY_SET = new Set<string>(NATIVE_RESERVED_VARIABLE_KEYS);
const NATIVE_CONTACT_FIELD_NAME_SET = new Set<string>(NATIVE_CONTACT_FIELD_NAMES);

export function normalizeCustomFieldName(value: string) {
  return normalizeCanonicalContactFieldName(value);
}

export function isNativeContactFieldName(value: string) {
  return NATIVE_CONTACT_FIELD_NAME_SET.has(normalizeCustomFieldName(value));
}

/** Preview only; the backend persists and owns the actual technical key. */
export function previewCustomFieldVariableKey(label: string) {
  return customFieldVariableKey(label);
}

export function customFieldVariableKey(label: string) {
  return canonicalContactFieldVariableKey(label);
}

function normalizedVariableWords(label: string) {
  return label
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLocaleLowerCase("pt-BR")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .split("_")
    .filter(Boolean);
}

/** Dots mark the source namespace and are never interchangeable with underscores. */
export function normalizeMessageVariableKey(value: string) {
  return value
    .split(".")
    .map((part) => normalizedVariableWords(part).join("_"))
    .join(".");
}

export function qualifiedCustomFieldVariableKey(
  table: "CONTACTS" | "CUSTOMERS",
  variableKey: string,
) {
  const namespace = table === "CUSTOMERS" ? "cliente" : "contato";
  const base = domainFieldKey(variableKey, namespace);
  return base ? `${namespace}.${base}` : "";
}

function domainFieldKey(variableKey: string, namespace: "contato" | "cliente") {
  const key = normalizeMessageVariableKey(variableKey);
  if (!key.includes(".")) return key;
  const parts = key.split(".");
  return parts.length === 2 && parts[0] === namespace ? parts[1] : "";
}

/** Preview resolver. The backend repeats resolution at enqueue time as the source of truth. */
export function resolveMessageVariables(text: string, context: MessageVariableContext = {}) {
  const requestedKeys = new Set(
    Array.from(text.matchAll(/{{\s*([^{}]+?)\s*}}/g), (match) =>
      normalizeMessageVariableKey(match[1] ?? ""),
    ).filter(Boolean),
  );
  const values: Record<string, string> = {
    contato: context.contactName?.trim() ?? "",
    nome: context.contactName?.trim() ?? "",
    telefone: formatPhoneVariable(context.phone ?? ""),
    whatsapp: formatPhoneVariable(context.phone ?? ""),
    email: context.email?.trim() ?? "",
    instancia: context.instance?.trim() ?? "",
    cliente: context.customer?.trim() ?? "",
    empresa: context.customer?.trim() ?? "",
    departamento: context.department?.trim() ?? "",
    "contato.nome": context.contactName?.trim() ?? "",
    "contato.telefone": formatPhoneVariable(context.phone ?? ""),
    "contato.whatsapp": formatPhoneVariable(context.phone ?? ""),
    "contato.email": context.email?.trim() ?? "",
    "cliente.nome": context.customer?.trim() ?? "",
    "contato.cliente": context.customer?.trim() ?? "",
    "contato.departamento": context.department?.trim() ?? "",
    "contato.perfil": context.profile?.trim() ?? "",
  };
  addDomainFields(
    "contato",
    context.customFields,
    context.customFieldValues?.filter((field) => field.table !== "CUSTOMERS"),
    true,
  );
  addDomainFields(
    "cliente",
    context.customerCustomFields,
    context.customerCustomFieldValues?.filter((field) => field.table !== "CONTACTS"),
    false,
  );
  return text.replace(/{{\s*([^{}]+?)\s*}}/g, (token, rawKey: string) => {
    const key = normalizeMessageVariableKey(rawKey);
    if (key === "saudacao" || key === "cumprimento") {
      if (!context.now) throw new Error("O instante de envio deve ser informado.");
      return greetingFor(context.now, context.timezone);
    }
    return Object.hasOwn(values, key) ? values[key] : token;
  });

  function addDomainFields(
    namespace: "contato" | "cliente",
    untyped: MessageVariableContext["customFields"],
    sourceFields: MessageVariableField[] | undefined,
    legacy: boolean,
  ) {
    const keysFor = (base: string) =>
      legacy ? [base, `${namespace}.${base}`] : [`${namespace}.${base}`];
    const add = (base: string, rendered: string) => {
      if (!base || NATIVE_MESSAGE_VARIABLE_KEY_SET.has(base)) return;
      for (const key of keysFor(base)) if (!Object.hasOwn(values, key)) values[key] = rendered;
    };
    for (const [technicalKey, value] of Object.entries(untyped ?? {})) {
      const base = domainFieldKey(technicalKey, namespace);
      if (base && keysFor(base).some((key) => requestedKeys.has(key)))
        add(base, renderUntyped(value));
    }
    const fields = (sourceFields ?? [])
      .filter(
        (field) =>
          !field.variableKey?.includes(".") ||
          Boolean(domainFieldKey(field.variableKey, namespace)),
      )
      .map((field) => {
        const officialKey = domainFieldKey(field.variableKey ?? "", namespace);
        const labelWords = normalizedVariableWords(field.label);
        const meaningful = labelWords.filter((word) => !VARIABLE_NAME_STOP_WORDS.has(word));
        return {
          field,
          officialKey,
          aliases: Array.from(new Set([meaningful.join("_"), labelWords.join("_")])).filter(
            Boolean,
          ),
        };
      });
    const officialKeys = new Set(
      fields
        .map((field) => field.officialKey)
        .filter((key) => key && !NATIVE_MESSAGE_VARIABLE_KEY_SET.has(key)),
    );
    const aliasUseCount = new Map<string, number>();
    for (const { aliases } of fields)
      for (const alias of aliases) {
        if (NATIVE_MESSAGE_VARIABLE_KEY_SET.has(alias) || officialKeys.has(alias)) continue;
        aliasUseCount.set(alias, (aliasUseCount.get(alias) ?? 0) + 1);
      }
    for (const { field, officialKey, aliases } of fields) {
      const safeAliases = aliases.filter((alias) => aliasUseCount.get(alias) === 1);
      if (
        ![officialKey, ...safeAliases]
          .filter(Boolean)
          .flatMap(keysFor)
          .some((key) => requestedKeys.has(key))
      )
        continue;
      const rendered = renderField(field, context.timezone);
      add(officialKey, rendered);
      for (const alias of safeAliases) add(alias, rendered);
    }
  }
}

function renderUntyped(value: string | boolean | number | null | undefined) {
  return value === true ? "Sim" : value === false ? "Não" : String(value ?? "").trim();
}

function renderField(field: MessageVariableField, timezone?: string | null) {
  const value = field.value;
  if (value === null || value === undefined || value === "") return "";
  const type = field.type?.toUpperCase();
  if (type === "CHECKBOX") {
    if (value === true || String(value).toLowerCase() === "true") return "Sim";
    if (value === false || String(value).toLowerCase() === "false") return "Não";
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
        : formatInstant(instant, timezone);
    }
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value).trim());
    return match ? `${match[3]}/${match[2]}/${match[1]}` : String(value).trim();
  }
  if (type === "LIST" && mask?.list?.variant === "multi") {
    return parseList(value)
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
  try {
    return value ? (JSON.parse(value) as MessageFieldMask) : null;
  } catch {
    return null;
  }
}

function parseList(value: string | boolean | number) {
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
    // Legacy values may be comma-separated.
  }
  return source
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function requireTimezone(timezone: string | null | undefined) {
  const value = timezone?.trim();
  if (!value) throw new Error("Time zone da instância ausente ou inválido.");
  try {
    new Intl.DateTimeFormat("pt-BR", { timeZone: value }).format(0);
  } catch {
    throw new Error("Time zone da instância ausente ou inválido.");
  }
  return value;
}

function localParts(at: Date, timezone: string | null | undefined) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: requireTimezone(timezone),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(at);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: Number(get("hour")),
    minute: get("minute"),
  };
}

function greetingFor(now: Date, timezone: string | null | undefined) {
  const hour = localParts(now, timezone).hour;
  return hour < 12 ? "Bom dia" : hour < 18 ? "Boa tarde" : "Boa noite";
}

function formatInstant(at: Date, timezone: string | null | undefined) {
  const local = localParts(at, timezone);
  return `${local.day}/${local.month}/${local.year} ${String(local.hour).padStart(2, "0")}:${local.minute}`;
}
