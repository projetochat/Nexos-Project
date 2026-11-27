import { normalizeHexColor } from "@/lib/chat-appearance";

export function ColorInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="flex h-10 w-full min-w-0 items-center overflow-hidden rounded-lg border border-border bg-control px-2">
      <input
        type="color"
        aria-label={label}
        value={normalizeHexColor(value, "#FFFFFF")}
        onChange={(e) => onChange(e.target.value.toUpperCase())}
        className="h-6 w-6 shrink-0 lg:w-12 cursor-pointer border-0 bg-transparent p-0"
      />
      <input
        aria-label={`${label} hexadecimal`}
        value={value}
        maxLength={7}
        onChange={(e) => onChange(e.target.value.toUpperCase())}
        className="h-full w-full min-w-0 border-0 bg-transparent px-2 text-base outline-none sm:text-sm"
        spellCheck={false}
        autoComplete="off"
      />
    </div>
  );
}
