import { displayDateTime } from "@/lib/format";
/** Creation/edit metadata only: the caller decides when an existing record is shown. */
export function RecordAuditFooter({
  show = true,
  createdAt,
  updatedAt,
}: {
  show?: boolean;
  createdAt?: string | null;
  updatedAt?: string | null;
}) {
  if (!show) return <span aria-hidden="true" />;
  return (
    <div className="min-w-0 text-left text-[11px] leading-4 text-muted-foreground sm:text-xs sm:leading-5">
      <div className="truncate">
        <span className="font-semibold text-foreground">Criado:</span>{" "}
        {displayDateTime(createdAt, undefined, "-")}
      </div>
      <div className="truncate">
        <span className="font-semibold text-foreground">Editado:</span>{" "}
        {displayDateTime(updatedAt, undefined, "-")}
      </div>
    </div>
  );
}
