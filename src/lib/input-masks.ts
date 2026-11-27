import {
  formatBrazilPhoneWithDdi,
  formatPhoneForDisplay,
  formatPhoneVariable,
  onlyPhoneDigits,
} from "../../backend/src/common/phone-display";

export { formatBrazilPhoneWithDdi, formatPhoneForDisplay, formatPhoneVariable };

export function onlyDigits(value: string) {
  return onlyPhoneDigits(value);
}

export function maskBrazilPhone(value: string) {
  const digits = onlyDigits(value).slice(0, 13);
  const local = digits.startsWith("55") && digits.length > 11 ? digits.slice(2) : digits;
  if (local.length <= 10) {
    return local.replace(/(\d{2})(\d{4})(\d{0,4}).*/, "($1) $2-$3").replace(/-$/, "");
  }
  return local.replace(/(\d{2})(\d{5})(\d{0,4}).*/, "($1) $2-$3").replace(/-$/, "");
}

export function maskCnpj(value: string) {
  return onlyDigits(value)
    .slice(0, 14)
    .replace(/^(\d{2})(\d)/, "$1.$2")
    .replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3")
    .replace(/\.(\d{3})(\d)/, ".$1/$2")
    .replace(/(\d{4})(\d)/, "$1-$2");
}

export function isValidEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

/** Read-only document presentation; incomplete or foreign values are preserved. */
export function brazilDocumentDisplay(value: string | null | undefined) {
  const digits = onlyDigits(value ?? "");
  if (digits.length === 11)
    return { label: "CPF", value: digits.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4") };
  if (digits.length === 14) return { label: "CNPJ", value: maskCnpj(digits) };
  return { label: "CPF / CNPJ", value: value ?? "" };
}
