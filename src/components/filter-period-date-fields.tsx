import { Field, Select } from "@/components/ui-kit";
import { DateInput as DashboardDateInput } from "@/components/trixus-library/date-input";
import { DASHBOARD_PERIOD_OPTIONS, datesForOperationalPeriod } from "@/lib/operational-filters";
import type { OperationalPeriod } from "@/lib/trixus-api";
export type FilterDateSelection = { period: OperationalPeriod; start: string; end: string };
/** Place after other filter fields, before the panel clear action. Values are inclusive civil dates. */
export function FilterPeriodDateFields({
  period,
  start,
  end,
  onChange,
  startLabel = "Dt. Inicial",
  endLabel = "Dt. Final",
}: {
  period: OperationalPeriod;
  start: string;
  end: string;
  onChange: (value: FilterDateSelection) => void;
  startLabel?: string;
  endLabel?: string;
}) {
  return (
    <>
      <Field label="Período">
        <Select
          aria-label="Período"
          value={period}
          onChange={(event) => {
            const next = event.target.value as OperationalPeriod;
            const dates = next === "custom" ? { start, end } : datesForOperationalPeriod(next);
            onChange({ period: next, ...dates });
          }}
        >
          {DASHBOARD_PERIOD_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={startLabel}>
        <DashboardDateInput
          readOnly={period !== "custom"}
          value={start}
          onChange={(date) => onChange({ period: "custom", start: date, end })}
        />
      </Field>
      <Field label={endLabel}>
        <DashboardDateInput
          readOnly={period !== "custom"}
          value={end}
          onChange={(date) => onChange({ period: "custom", start, end: date })}
        />
      </Field>
    </>
  );
}
