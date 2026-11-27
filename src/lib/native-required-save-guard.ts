import { showRequiredFieldsToast } from "./required-fields";

type RequiredControl = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
export function missingNativeRequiredControls(form: HTMLFormElement): RequiredControl[] {
  return Array.from(form.elements).filter(
    (element): element is RequiredControl =>
      (element instanceof HTMLInputElement ||
        element instanceof HTMLSelectElement ||
        element instanceof HTMLTextAreaElement) &&
      element.willValidate &&
      (element.validity.valueMissing || element.hasAttribute("data-required-selection-invalid")),
  );
}
const controlLabel = (input: RequiredControl) => {
  const labelled = input
    .getAttribute("aria-labelledby")
    ?.split(/\s+/)
    .map((id) => document.getElementById(id)?.textContent ?? "")
    .join(" ");
  const label = input.labels?.[0]?.cloneNode(true) as HTMLElement | undefined;
  label
    ?.querySelectorAll("input,select,textarea,button,[role=listbox]")
    .forEach((node) => node.remove());
  return (
    input.getAttribute("aria-label") ||
    labelled ||
    label?.textContent ||
    input.name ||
    "Campo obrigatório"
  )
    .replace(/\s*\*\s*$/, "")
    .trim();
};
/** Native forms otherwise display only their first empty field; retain their validation and FormData. */
export function guardNativeRequiredSave(button: HTMLButtonElement): boolean {
  const form = button.form;
  if (
    !form ||
    form.noValidate ||
    button.formNoValidate ||
    form.hasAttribute("data-native-validation-only")
  )
    return true;
  const missing = missingNativeRequiredControls(form);
  if (!missing.length) return true;
  for (const control of missing) {
    control.setAttribute("data-native-required-invalid", "true");
    const clear = () => {
      if (control.validity.valueMissing || control.hasAttribute("data-required-selection-invalid"))
        return;
      control.removeAttribute("data-native-required-invalid");
      control.removeEventListener("input", clear);
      control.removeEventListener("change", clear);
    };
    if (!control.hasAttribute("data-native-required-listening")) {
      control.setAttribute("data-native-required-listening", "true");
      const onceClear = () => {
        if (
          control.validity.valueMissing ||
          control.hasAttribute("data-required-selection-invalid")
        )
          return;
        clear();
        control.removeAttribute("data-native-required-listening");
        control.removeEventListener("input", onceClear);
        control.removeEventListener("change", onceClear);
      };
      control.addEventListener("input", onceClear);
      control.addEventListener("change", onceClear);
    }
  }
  showRequiredFieldsToast(missing.map(controlLabel));
  missing[0].focus();
  return false;
}
