import type { ComponentProps, ReactNode } from "react";
import { AlertTriangle, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/** Shared presentation only: callers retain confirmation, impact and permission rules. */
export function ConfirmationWarning({
  children,
  icon: Icon = AlertTriangle,
  framed = false,
  iconBackground = !framed,
  tone = "destructive",
  className,
  ...props
}: ComponentProps<"div"> & {
  children: ReactNode;
  icon?: LucideIcon;
  framed?: boolean;
  iconBackground?: boolean;
  tone?: "destructive" | "primary" | "warning";
}) {
  const color =
    tone === "primary" ? "text-primary" : tone === "warning" ? "text-warning" : "text-destructive";
  return (
    <div
      {...props}
      data-confirmation-warning
      data-standard-alert={framed ? tone : undefined}
      className={cn(
        "flex min-w-0 items-center gap-3 text-left text-sm text-foreground",
        framed && "rounded-xl border p-3",
        framed &&
          (tone === "primary"
            ? "border-primary/30 bg-primary/10"
            : tone === "warning"
              ? "border-warning/30 bg-warning/10"
              : "border-destructive/30 bg-destructive/10"),
        className,
      )}
    >
      {iconBackground ? (
        <span
          data-alert-icon-frame
          aria-hidden="true"
          className={cn(
            "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
            color,
            tone === "primary"
              ? "bg-primary/10"
              : tone === "warning"
                ? "bg-warning/10"
                : "bg-destructive/10",
          )}
        >
          <Icon className="h-[30px] w-[30px]" />
        </span>
      ) : (
        <Icon aria-hidden="true" className={cn("h-[30px] w-[30px] shrink-0", color)} />
      )}
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
