import type { ComponentProps } from "react";
import { LayoutGrid, List } from "lucide-react";
import { Button } from "../ui-kit";

type Props = Omit<ComponentProps<typeof Button>, "children"> & { mode: "cards" | "list" };
/** Controlled display switch. The screen retains permissions, selection and preferences. */
export function PresentationToggleButton({ mode, className = "", style, ...props }: Props) {
  const Icon = mode === "cards" ? LayoutGrid : List;
  return (
    <Button
      type="button"
      size="icon"
      data-presentation-toggle
      {...props}
      style={{ ...style, borderRadius: 8 }}
      className={`!rounded-[8px] ${className}`}
    >
      <Icon className="h-4 w-4" />
    </Button>
  );
}
