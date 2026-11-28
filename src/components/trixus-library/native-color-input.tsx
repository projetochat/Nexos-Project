import { useSelectorDismiss } from "./use-selector-dismiss";
import * as React from "react";
import { createPortal } from "react-dom";

const presets = [
  "#EF4444",
  "#F97316",
  "#F59E0B",
  "#EAB308",
  "#22C55E",
  "#14B8A6",
  "#06B6D4",
  "#3B82F6",
  "#6366F1",
  "#8B5CF6",
  "#EC4899",
  "#FFFFFF",
  "#CBD5E1",
  "#64748B",
  "#1E293B",
  "#000000",
];

/** Shared controlled palette: an outside click closes only the palette, without
 * depending on the platform-specific focus lifecycle of native color dialogs. */
export const NativeColorInput = React.forwardRef<
  HTMLInputElement,
  Omit<React.InputHTMLAttributes<HTMLInputElement>, "type">
>(function NativeColorInput(
  { value, defaultValue, onChange, onClick, onKeyDown, style, disabled, ...props },
  ref,
) {
  const input = React.useRef<HTMLInputElement | null>(null);
  const panel = React.useRef<HTMLDivElement>(null);
  const [open, setOpen] = React.useState(false);
  const [uncontrolled, setUncontrolled] = React.useState(String(defaultValue ?? "#000000"));
  const raw = String(value ?? uncontrolled);
  const color = /^#[\da-f]{6}$/i.test(raw) ? raw : "#000000";
  const [hex, setHex] = React.useState(color);
  const [position, setPosition] = React.useState({ left: 0, top: 0 });
  const updatePosition = React.useCallback(() => {
    const rect = input.current?.getBoundingClientRect();
    if (!rect) return;
    setPosition({
      left: Math.max(8, Math.min(rect.left, window.innerWidth - 288)),
      top: Math.max(8, Math.min(rect.bottom + 6, window.innerHeight - 340)),
    });
  }, []);
  React.useEffect(() => {
    setHex(color);
  }, [color]);
  React.useEffect(() => {
    if (!open) return;
    updatePosition();
    window.addEventListener("resize", updatePosition);
    return () => {
      window.removeEventListener("resize", updatePosition);
    };
  }, [open, updatePosition]);
  useSelectorDismiss(open, [input, panel], () => {
    setOpen(false);
    input.current?.focus();
  });
  const change = (next: string) => {
    const normalized = next.toUpperCase();
    setUncontrolled(normalized);
    setHex(normalized);
    if (input.current) {
      input.current.value = normalized;
      onChange?.({
        target: input.current,
        currentTarget: input.current,
      } as React.ChangeEvent<HTMLInputElement>);
    }
  };
  return (
    <>
      <input
        {...props}
        ref={(node) => {
          input.current = node;
          if (typeof ref === "function") ref(node);
          else if (ref) ref.current = node;
        }}
        type="text"
        readOnly
        disabled={disabled}
        value={color}
        data-native-color-picker
        aria-label={props["aria-label"] ?? "Escolher cor"}
        aria-haspopup="dialog"
        aria-expanded={open}
        style={{
          ...style,
          backgroundColor: color,
          color: "transparent",
          caretColor: "transparent",
        }}
        onClick={(event) => {
          onClick?.(event);
          if (!event.defaultPrevented && !disabled) {
            updatePosition();
            setOpen(!open);
          }
        }}
        onKeyDown={(event) => {
          onKeyDown?.(event);
          if (
            !event.defaultPrevented &&
            (event.key === "Enter" || event.key === " ") &&
            !disabled
          ) {
            event.preventDefault();
            updatePosition();
            setOpen(!open);
          }
        }}
      />
      {open &&
        createPortal(
          <div
            ref={panel}
            role="dialog"
            aria-label="Paleta de cores"
            data-color-palette
            className="fixed z-[1000] w-[280px] max-w-[calc(100vw-16px)] rounded-xl border border-border bg-card p-3 text-foreground shadow-xl"
            style={position}
          >
            <div
              className="mb-3 h-10 rounded-md border border-border"
              style={{ backgroundColor: color }}
            />
            <div className="mb-3 grid grid-cols-8 gap-2">
              {presets.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  aria-label={`Cor ${preset}`}
                  aria-pressed={preset === color.toUpperCase()}
                  className="h-6 w-6 rounded border border-border focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                  style={{ backgroundColor: preset }}
                  onClick={() => change(preset)}
                />
              ))}
            </div>
            {["R", "G", "B"].map((channel, index) => (
              <label key={channel} className="mb-2 flex items-center gap-2 text-xs">
                <span className="w-3">{channel}</span>
                <input
                  aria-label={`Canal ${channel}`}
                  type="range"
                  min={0}
                  max={255}
                  value={parseInt(color.slice(1 + index * 2, 3 + index * 2), 16)}
                  className="min-w-0 flex-1"
                  onChange={(event) =>
                    change(
                      color.slice(0, 1 + index * 2) +
                        Number(event.target.value).toString(16).padStart(2, "0") +
                        color.slice(3 + index * 2),
                    )
                  }
                />
                <span className="w-6 text-right tabular-nums">
                  {parseInt(color.slice(1 + index * 2, 3 + index * 2), 16)}
                </span>
              </label>
            ))}
            <label className="flex items-center gap-2 text-xs">
              HEX
              <input
                aria-label="Cor hexadecimal da paleta"
                value={hex}
                maxLength={7}
                spellCheck={false}
                className="h-9 min-w-0 flex-1 rounded-md border border-border bg-control px-2 text-sm"
                onChange={(event) => {
                  setHex(event.target.value);
                  if (/^#[\da-f]{6}$/i.test(event.target.value)) change(event.target.value);
                }}
              />
            </label>
          </div>,
          document.body,
        )}
    </>
  );
});
