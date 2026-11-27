import type { ApiContactCustomField } from "@/lib/trixus-api";
import { customFieldFormat, formatCustomField } from "@/lib/custom-field-formats";
import { onlyDigits } from "@/lib/input-masks";
export type ContactCustomField = ApiContactCustomField;

export type ContactTextVariant = "short" | "long" | "html";

export type ContactNumberSymbol = "" | "R$" | "%" | "$" | "€" | "£" | "¥";

export type ContactDateVariant = "date" | "datetime";

export type ContactListVariant = "single" | "multi";

export type ContactFieldConfig = {
  text?: { variant?: ContactTextVariant };
  number?: { decimals?: number; thousands?: boolean; symbol?: ContactNumberSymbol };
  date?: { variant?: ContactDateVariant };
  list?: { variant?: ContactListVariant };
  checkbox?: { description?: string };
};

export function normalizeCustomFieldValues(
  values: Record<string, string | boolean>,
  fields: ContactCustomField[],
) {
  const normalized = { ...values };
  for (const field of fields) {
    const format = customFieldFormat(field);
    if (format && typeof values[field.id] === "string")
      normalized[field.id] = formatCustomField(String(values[field.id]), format);
    if (field.type !== "date") continue;
    const value = values[field.id];
    if (typeof value !== "string" || !value.trim()) continue;
    const parsed = parseDateDraft(value, contactDateVariant(field));
    if (parsed) normalized[field.id] = parsed.iso;
  }
  return normalized;
}

export function parseContactFieldConfig(mask?: string | null): ContactFieldConfig {
  if (!mask?.trim().startsWith("{")) return {};
  try {
    return JSON.parse(mask) as ContactFieldConfig;
  } catch {
    return {};
  }
}

export function contactDateVariant(field: ContactCustomField): ContactDateVariant {
  return parseContactFieldConfig(field.mask).date?.variant ?? "date";
}

export function parseDateDraft(value: string, variant: ContactDateVariant) {
  const digits = onlyDigits(value);
  const expectedLength = variant === "datetime" ? 12 : 8;
  if (digits.length < expectedLength) return null;
  const day = Number(digits.slice(0, 2));
  const month = Number(digits.slice(2, 4));
  const year = Number(digits.slice(4, 8));
  const hour = variant === "datetime" ? Number(digits.slice(8, 10)) : 0;
  const minute = variant === "datetime" ? Number(digits.slice(10, 12)) : 0;
  const date = new Date(year, month - 1, day, hour, minute, 0, 0);
  const valid =
    date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day &&
    date.getHours() === hour &&
    date.getMinutes() === minute;
  if (!valid) return null;
  const pad = (part: number) => String(part).padStart(2, "0");
  const displayDate = `${pad(day)}/${pad(month)}/${year}`;
  return {
    display: variant === "datetime" ? `${displayDate} ${pad(hour)}:${pad(minute)}` : displayDate,
    iso: date.toISOString(),
  };
}
