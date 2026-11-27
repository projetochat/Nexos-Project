import type { HTMLAttributes } from "react";
/** Independent page blocks share one gap, without accumulating child margins. */
export function SectionStack({ className = "", ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      {...props}
      data-section-stack
      className={`flex min-w-0 flex-col gap-[var(--trixus-section-gap)] ${className}`}
    />
  );
}
