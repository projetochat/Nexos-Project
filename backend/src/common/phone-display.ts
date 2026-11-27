import { AsYouType, parsePhoneNumberFromString } from "libphonenumber-js/min";

export function onlyPhoneDigits(value: string) {
  return value.replace(/\D/g, "");
}

/** Brazilian legacy mobile addresses may omit the ninth digit. This is a
 * contact/display projection only: provider message/chat identifiers stay intact. */
export function brazilMobilePhoneDigits(value: string): string {
  const digits = onlyPhoneDigits(value);
  if (value.trim().startsWith("+") && !digits.startsWith("55")) return digits;
  const hasCountry = digits.startsWith("55") && digits.length === 12;
  const local = hasCountry ? digits.slice(2) : digits;
  const validArea =
    /^(?:1[1-9]|2[12478]|3[1-578]|4[1-9]|5[1345]|6[1-9]|7[134579]|8[1-9]|9[1-9])$/.test(
      local.slice(0, 2),
    );
  if (local.length === 10 && validArea && /^[6-9]/.test(local.slice(2)))
    return `${hasCountry ? "55" : ""}${local.slice(0, 2)}9${local.slice(2)}`;
  return digits;
}
export function contactPhoneForStorage(value: string): string {
  const corrected = brazilMobilePhoneDigits(value);
  return corrected !== onlyPhoneDigits(value)
    ? `+${corrected.length === 11 ? "55" : ""}${corrected}`
    : value;
}

export function formatPhoneForDisplay(value: string): string {
  const digits = brazilMobilePhoneDigits(value);
  if (!digits) return "";

  const brazilian = formatBrazilPhoneWithDdi(value, false);
  if (brazilian) return brazilian;

  const phone = parsePhoneNumberFromString(`+${digits}`);
  if (!phone?.country || !phone.nationalNumber) return value.trim();

  const nationalNumber = new AsYouType(phone.country).input(String(phone.nationalNumber));
  return `+${phone.countryCallingCode} ${nationalNumber}`.trim();
}

export function formatBrazilPhoneWithDdi(value: string, fallback = true): string {
  const digits = brazilMobilePhoneDigits(value);
  if (!digits) return "";
  if (value.trim().startsWith("+") && !digits.startsWith("55"))
    return fallback ? formatPhoneForDisplay(value) : "";

  const local = digits.startsWith("55") && digits.length > 11 ? digits.slice(2) : digits;
  if (local.length === 11) {
    return `+55 ${local.slice(0, 2)} ${local.slice(2, 7)}-${local.slice(7)}`;
  }
  if (local.length === 10) {
    return `+55 ${local.slice(0, 2)} ${local.slice(2, 6)}-${local.slice(6)}`;
  }

  return fallback ? formatPhoneForDisplay(value) : "";
}

export function formatPhoneVariable(value: string): string {
  return formatPhoneForDisplay(value);
}
