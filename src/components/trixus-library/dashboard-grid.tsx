import type { HTMLAttributes, ReactNode } from "react";

/** Visual distribution only: persisted component widths remain unchanged. */
export function DashboardGrid({
  children,
  cardLayout = "wide",
  ...status
}: {
  children: ReactNode;
  cardLayout?: "wide" | "widgets-four" | "widgets-two";
} & Pick<HTMLAttributes<HTMLDivElement>, "role" | "aria-busy" | "aria-live">) {
  return (
    <div className="dashboard-layout-boundary grid min-w-0">
      <div
        className="dashboard-layout-grid grid gap-3"
        data-dashboard-layout={cardLayout}
        {...status}
      >
        {children}
      </div>
    </div>
  );
}
