import { type RecordStatusFilterValue, matchesRecordStatus } from "@/lib/record-status-filter";
import { Field, Select } from "./ui-kit";
export function RecordStatusFilter({
  value,
  onChange,
  allLabel = "Todas",
  activeLabel = "Ativo",
  inactiveLabel = "Inativo",
}: {
  allLabel?: string;
  activeLabel?: string;
  inactiveLabel?: string;
  value: RecordStatusFilterValue;
  onChange: (value: RecordStatusFilterValue) => void;
}) {
  return (
    <Field label="Situação">
      <Select
        aria-label="Situação"
        value={value}
        onChange={(event) => onChange(event.target.value as RecordStatusFilterValue)}
      >
        <option value="all">{allLabel}</option>
        <option value="active">{activeLabel}</option>
        <option value="inactive">{inactiveLabel}</option>
      </Select>
    </Field>
  );
}
