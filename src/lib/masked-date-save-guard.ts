import { toast } from "sonner";

/** Click-based saves must not discard an invalid masked date as an optional empty value. */
export function guardMaskedDateSave(button: HTMLButtonElement): boolean {
  const scope = button.form ?? button.closest('[role="dialog"], form');
  if (!scope) return true;
  const invalid = Array.from(
    scope.querySelectorAll<HTMLInputElement>("input[data-masked-date-input]"),
  ).filter((input) => !input.disabled && !input.readOnly && input.validity.customError);
  if (!invalid.length) return true;
  const labels = [
    ...new Set(
      invalid.map((input) => {
        const text =
          input.getAttribute("aria-label") ||
          input.labels?.[0]?.textContent ||
          input.closest("label")?.textContent ||
          "Data";
        return text.replace(/\s*\*\s*$/, "").trim();
      }),
    ),
  ];
  toast.error(`Corrija os campos de data: ${labels.join(", ")}.`, { position: "top-right" });
  invalid[0].focus();
  return false;
}
