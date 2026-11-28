import * as React from "react";
import { toast } from "sonner";
import { Modal, Button, Field, Input, Select } from "@/components/trixus-library";
import { useQueuePrefs } from "@/lib/queue-prefs";
import { sortByOptionLabel } from "@/lib/sort-options";
import { availableTransferQueues, type TransferQueue } from "@/lib/conversation-transfer";
/* -------- Unified Transfer modal (departamento, atendente ou status) -------- */
export function TransferModal({
  open,
  onClose,
  onSubmitAgent,
  onSubmitDepartment,
  onSubmitStatus,
  currentStatus,
  agents,
  departments,
  administrativeIntervention = false,
}: {
  open: boolean;
  onClose: () => void;
  onSubmitAgent: (id: string, interventionReason?: string) => void | Promise<void>;
  administrativeIntervention?: boolean;
  onSubmitDepartment: (id: string) => void | Promise<void>;
  onSubmitStatus: (status: "fila" | "standby") => void | Promise<void>;
  currentStatus: TransferQueue | null;
  agents: { id: string; nome: string }[];
  departments: { id: string; nome: string }[];
}) {
  const [mode, setMode] = React.useState<"department" | "agent" | "status">("department");
  const [selectedAgent, setSelectedAgent] = React.useState("");
  const [interventionReason, setInterventionReason] = React.useState("");
  const [selectedDept, setSelectedDept] = React.useState("");
  const [selectedStatus, setSelectedStatus] = React.useState<TransferQueue | "">("");
  const queuePrefs = useQueuePrefs();
  const filaLabel = queuePrefs.find((p) => p.id === "fila")?.label ?? "Fila";
  const standbyLabel = queuePrefs.find((p) => p.id === "standby")?.label ?? "Stand By";
  const filaEnabled = queuePrefs.find((p) => p.id === "fila")?.enabled ?? true;
  const standbyEnabled = queuePrefs.find((p) => p.id === "standby")?.enabled ?? true;
  const statusOptions = React.useMemo(() => {
    const enabledOptions = (["fila", "standby"] as const)
      .map((id) => {
        const preference = queuePrefs.find((queue) => queue.id === id);
        return {
          id,
          label: id === "fila" ? filaLabel : standbyLabel,
          enabled: preference?.enabled ?? true,
        };
      })
      .filter((option) => option.enabled);
    return availableTransferQueues(enabledOptions, currentStatus);
  }, [currentStatus, filaLabel, queuePrefs, standbyLabel]);
  React.useEffect(() => {
    if (open) {
      setMode("department");
      setInterventionReason("");
      setSelectedAgent(agents[0]?.id ?? "");
      setSelectedDept(departments[0]?.id ?? "");
      setSelectedStatus(statusOptions[0]?.id ?? "");
    }
  }, [open, agents, departments, statusOptions]);

  const handleSubmit = () => {
    if (mode === "agent") {
      if (!selectedAgent) return toast.error("Selecione um atendente.");
      return onSubmitAgent(selectedAgent, interventionReason.trim() || undefined);
    }
    if (mode === "department") {
      if (!selectedDept) return toast.error("Selecione um departamento.");
      return onSubmitDepartment(selectedDept);
    }
    if (!selectedStatus || selectedStatus === currentStatus) {
      return toast.error("Selecione um status diferente do atual.");
    }
    const enabled = selectedStatus === "fila" ? filaEnabled : standbyEnabled;
    if (!enabled) return toast.error("Essa fila está desativada.");
    return onSubmitStatus(selectedStatus);
  };

  const tabBtn = (id: "department" | "agent" | "status", label: string) => (
    <button
      key={id}
      type="button"
      onClick={() => setMode(id)}
      className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${mode === id ? "bg-surface-2 text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
    >
      {label}
    </button>
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Transferir Atendimento"
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={handleSubmit}
            disabled={mode === "status" && !selectedStatus}
          >
            Transferir
          </Button>
        </>
      }
    >
      <div className="mb-4 inline-flex rounded-lg border border-border bg-surface-1 p-1">
        {tabBtn("department", "Departamento")}
        {tabBtn("agent", "Atendente")}
        {tabBtn("status", "Status")}
      </div>

      {mode === "department" && (
        <Field label="Departamento">
          <Select value={selectedDept} onChange={(e) => setSelectedDept(e.target.value)}>
            {sortByOptionLabel(departments, (d) => d.nome).map((d) => (
              <option key={d.id} value={d.id}>
                {d.nome}
              </option>
            ))}
            {departments.length === 0 && <option value="">Nenhum outro departamento</option>}
          </Select>
        </Field>
      )}
      {mode === "agent" && (
        <Field label="Novo atendente">
          <Select value={selectedAgent} onChange={(e) => setSelectedAgent(e.target.value)}>
            {sortByOptionLabel(agents, (a) => a.nome).map((a) => (
              <option key={a.id} value={a.id}>
                {a.nome}
              </option>
            ))}
            {agents.length === 0 && <option value="">Nenhum outro atendente</option>}
          </Select>
        </Field>
      )}
      {mode === "agent" && administrativeIntervention && (
        <div className="mt-4">
          <Field label="Justificativa da intervenção administrativa">
            <Input
              value={interventionReason}
              maxLength={1000}
              onChange={(event) => setInterventionReason(event.target.value)}
            />
            <p className="mt-1 text-xs text-muted-foreground">
              Obrigatória ao transferir para outro atendente fora da preferência ou suplência
              autorizada. A intervenção será registrada no histórico.
            </p>
          </Field>
        </div>
      )}
      {mode === "status" &&
        (() => {
          return (
            <Field label="Novo status">
              {statusOptions.length === 0 ? (
                <div className="text-sm text-muted-foreground">
                  Nenhuma fila ativa. Ative uma em Configurações › Geral.
                </div>
              ) : (
                <Select
                  value={selectedStatus}
                  onChange={(e) => setSelectedStatus(e.target.value as TransferQueue)}
                >
                  {statusOptions.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          );
        })()}
    </Modal>
  );
}
