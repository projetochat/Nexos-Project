import type { ReactNode } from "react";
import { Modal } from "../modal";
import { Button } from "../ui-kit";
import { RecordAuditFooter } from "./record-audit-footer";
/** Shared record presentation: values in ReadonlySection; never mount editable fieldsets. */
export function ReadonlyRecordModal({
  open,
  onClose,
  title,
  createdAt,
  updatedAt,
  children,
  size = "lg",
  actions,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  createdAt?: string | null;
  updatedAt?: string | null;
  children: ReactNode;
  size?: "sm" | "md" | "lg" | "xl";
  actions?: ReactNode;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      size={size}
      footer={
        <div className="flex w-full items-center justify-between gap-3">
          <RecordAuditFooter createdAt={createdAt} updatedAt={updatedAt} />
          <div className="flex items-center gap-2">
            {actions}
            <Button variant="secondary" size="sm" onClick={onClose}>
              Fechar
            </Button>
          </div>
        </div>
      }
    >
      {children}
    </Modal>
  );
}
