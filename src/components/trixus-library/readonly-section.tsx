import type { ReactNode } from "react";
export function ReadonlySection({ title, rows }: { title: string; rows: Array<Array<ReactNode>> }) {
  return (
    <section className="mb-6 min-w-0">
      <h3 className="mb-2 border-b border-border pb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        {title}
      </h3>
      {rows.map(([label, value], index) => (
        <div
          key={index}
          className="grid grid-cols-[8rem_minmax(0,1fr)] gap-3 border-b border-border/70 py-2.5 text-sm"
        >
          <span className="text-muted-foreground">{label}</span>
          <span className="min-w-0 break-words font-medium">{value}</span>
        </div>
      ))}
    </section>
  );
}
