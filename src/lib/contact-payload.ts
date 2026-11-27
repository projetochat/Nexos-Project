import type { ApiContactRoutingDraft } from "./trixus-api";
import { parsePhoneNumberFromString } from "libphonenumber-js/min";
import { onlyDigits } from "./input-masks";

export function normalizeBrazilMobileDigits(digits: string, countryCode = "55") {
  if (onlyDigits(countryCode) !== "55") return digits;
  const local = digits.startsWith("55") && digits.length > 11 ? digits.slice(2) : digits;
  if (local.length === 10) {
    return `${local.slice(0, 2)}9${local.slice(2)}`;
  }
  return local;
}

export function formatPhoneForSubmit(value: string, countryCode = "55") {
  const digits = normalizeBrazilMobileDigits(onlyDigits(value), countryCode);
  if (!digits) return value;
  const code = onlyDigits(countryCode) || "55";
  const fullNumber = digits.startsWith(code) ? `+${digits}` : `+${code}${digits}`;
  const phone = parsePhoneNumberFromString(fullNumber);
  return phone?.number ?? fullNumber;
}

export function contactPayload(data: {
  routing?: ApiContactRoutingDraft;
  active?: boolean;
  nome: string;
  telefone: string;
  countryCode?: string;
  customer_id: string | null;
  customerBranchId?: string | null;
  customerDepartmentId?: string | null;
  email: string | null;
  contactDepartmentId?: string | null;
  contactProfileId: string | null;
  instanceIds: string[];
  tag_ids: string[];
  customFields?: Record<string, string | boolean>;
  avatarUrl?: string | null;
}) {
  return {
    ...(data.routing ? { routing: data.routing } : {}),
    name: data.nome,
    active: data.active ?? true,
    phone: formatPhoneForSubmit(data.telefone, data.countryCode),
    customerId: data.customer_id,
    customerBranchId: data.customerBranchId ?? null,
    customerDepartmentId: data.customerDepartmentId ?? null,
    email: data.email,
    contactProfileId: data.contactProfileId,
    instanceIds: data.instanceIds,
    instance: data.instanceIds[0] ?? null,
    tagIds: data.tag_ids,
    customFields: data.customFields ?? {},
    avatarUrl: data.avatarUrl ?? null,
  };
}
