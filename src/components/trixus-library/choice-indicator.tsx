import { Check } from "lucide-react";
export function ChoiceIndicator({ selected }: { selected: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`pointer-events-none absolute right-3 top-3 flex h-4 w-4 items-center justify-center rounded-full border ${selected ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card"}`}
    >
      {selected && <Check className="h-3 w-3" />}
    </span>
  );
}
