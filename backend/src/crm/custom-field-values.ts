import { ContactCustomFieldType } from "../generated/prisma";
import {
  isHtmlContactCustomField,
  sanitizeContactCustomFieldHtml,
} from "./contact-custom-field-html";
export function normalizeContactCustomFieldValue(
  field: { type: ContactCustomFieldType; mask: string | null },
  raw: string | number | boolean | null | undefined,
) {
  const value = raw === undefined || raw === null ? "" : String(raw).trim();
  if (field.type === ContactCustomFieldType.LIST && isMultiListField(field.mask)) {
    const selected = parseMultiListValue(value);
    return selected.length ? JSON.stringify(selected) : "";
  }
  if (field.type === ContactCustomFieldType.TEXT && isHtmlContactCustomField(field.mask)) {
    return sanitizeContactCustomFieldHtml(value);
  }
  if (field.type === ContactCustomFieldType.TEXT && isEmailContactCustomField(field.mask)) {
    return value.toLowerCase();
  }
  if (!value || field.type !== ContactCustomFieldType.DATE) return value;
  return parseContactCustomDateValue(value, field.mask) ?? value;
}

function isEmailContactCustomField(mask: string | null) {
  if (!mask?.trim().startsWith("{")) return false;
  try {
    const parsed = JSON.parse(mask) as { custom?: { format?: string } };
    return parsed.custom?.format === "email";
  } catch {
    return false;
  }
}

export function isCityContactCustomField(mask: string | null) {
  if (!mask?.trim().startsWith("{")) return false;
  try {
    const parsed = JSON.parse(mask) as { custom?: { format?: string } };
    return parsed.custom?.format === "city";
  } catch {
    return false;
  }
}

export function validContactListValue(
  field: { mask: string | null; options: string[] },
  value: string,
) {
  if (!isMultiListField(field.mask)) return field.options.includes(value);
  return parseMultiListValue(value).every((item) => field.options.includes(item));
}

function isMultiListField(mask: string | null) {
  if (!mask?.trim().startsWith("{")) return false;
  try {
    const parsed = JSON.parse(mask) as { list?: { variant?: string } };
    return parsed.list?.variant === "multi";
  } catch {
    return false;
  }
}

function parseMultiListValue(value: string) {
  try {
    const parsed = JSON.parse(value);
    if (Array.isArray(parsed)) {
      return parsed.filter((item): item is string => typeof item === "string");
    }
  } catch {
    return value
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [];
}

function parseContactCustomDateValue(value: string, mask: string | null) {
  const isoDate = new Date(value);
  if (!Number.isNaN(isoDate.getTime())) return isoDate.toISOString();

  const variant = contactDateVariantFromMask(mask);
  const digits = value.replace(/\D/g, "");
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
  return valid ? date.toISOString() : null;
}

function contactDateVariantFromMask(mask: string | null) {
  if (!mask?.trim().startsWith("{")) return "date";
  try {
    const parsed = JSON.parse(mask) as { date?: { variant?: string } };
    return parsed.date?.variant === "datetime" ? "datetime" : "date";
  } catch {
    return "date";
  }
}
