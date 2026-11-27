import { Input } from "../ui-kit";

export function DateInput({
  value,
  readOnly,
  mobilePlaceholder = "dd/mm/aaaa",
  onChange,
}: {
  value: string;
  readOnly: boolean;
  mobilePlaceholder?: string;
  onChange: (date: string) => void;
}) {
  return (
    <Input
      type="date"
      value={value}
      readOnly={readOnly}
      aria-readonly={readOnly}
      placeholder={mobilePlaceholder}
      title={readOnly ? "Selecione o período personalizado para alterar a data" : "Selecionar data"}
      onChange={(event) => onChange(event.target.value)}
      className={`dashboard-date-input min-w-0 px-2 text-center text-xs sm:px-3 sm:text-sm ${readOnly ? "cursor-not-allowed text-muted-foreground" : ""}`}
    />
  );
}
