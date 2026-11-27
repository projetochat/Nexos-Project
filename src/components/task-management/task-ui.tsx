import { Switch } from "@/components/ui/switch";
import { GridPaginationFooter } from "@/components/trixus-library";
import * as React from "react";
import { Badge, Button } from "@/components/ui-kit";

import { taskStatusLabels, taskPriorityLabels, taskDeliveryFailureMessage } from "./task-labels";

export function TaskStatus({ value }: { value: string }) {
  return (
    <Badge
      tone={
        value === "failed" || value === "ambiguous"
          ? "destructive"
          : value === "completed" || value === "sent"
            ? "success"
            : value === "paused" || value === "pending"
              ? "warning"
              : "info"
      }
    >
      {taskStatusLabels[value] ?? value}
    </Badge>
  );
}
export function TaskPriority({ value }: { value: string }) {
  return (
    <Badge tone={value === "high" ? "destructive" : value === "medium" ? "warning" : "success"}>
      {taskPriorityLabels[value] ?? value}
    </Badge>
  );
}
export function TaskPager({
  page,
  totalPages,
  total,
  pageSize,
  onPage,
  onPageSize,
}: {
  page: number;
  totalPages: number;
  total: number;
  pageSize: number;
  onPage: (value: number) => void;
  onPageSize: (value: number) => void;
}) {
  const visible = Math.min(pageSize, Math.max(0, total - (page - 1) * pageSize));
  return (
    <GridPaginationFooter
      visible={visible}
      total={total}
      page={page}
      totalPages={Math.max(1, totalPages)}
      pageSize={pageSize}
      pageSizeOptions={[25, 50, 100]}
      pageSizeLabel="Registros por página"
      onPage={onPage}
      onPageSize={onPageSize}
    />
  );
}
export function TaskCheck({
  label,
  checked,
  onChange,
  disabled = false,
}: {
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      {label}
    </label>
  );
}
export function TaskToggle({
  label,
  checked,
  onChange,
  disabled = false,
}: React.ComponentProps<typeof TaskCheck>) {
  return (
    <div className="flex min-h-10 items-center justify-between gap-3 text-sm">
      <span className="min-w-0 break-words">{label}</span>
      <Switch
        className="shrink-0"
        aria-label={label}
        checked={checked}
        onCheckedChange={onChange}
        disabled={disabled}
      />
    </div>
  );
}
export function TaskError({ error }: { error: unknown }) {
  return error ? (
    <p
      role="alert"
      className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
    >
      {error instanceof Error ? error.message : String(error)}
    </p>
  ) : null;
}

export function TaskDeliveryFailure({ code }: { code: string }) {
  return <p className="text-xs text-destructive">{taskDeliveryFailureMessage(code)}</p>;
}
