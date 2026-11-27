import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  usePresentedSession,
  captureUnifiedSessionRequestGuard,
} from "@/lib/unified-session-runtime";
import { Modal } from "@/components/trixus-library";
import { Button, Field, Textarea, Input } from "@/components/trixus-library";
import { controlApi } from "./api";
import { PolicyForm } from "./page";

export function TenantPolicyManager({
  tenantId,
  onClose,
  onSaved,
  onOverrides,
}: {
  onOverrides?: () => void;
  tenantId: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const user = usePresentedSession((state) => state.user);
  const client = useQueryClient();
  const scope = ["tenant-access-policy", user?.empresaId, user?.id, tenantId];
  const capabilities = useQuery({
    queryKey: [...scope, "capabilities"],
    queryFn: controlApi.capabilities,
  });
  const detail = useQuery({
    queryKey: scope,
    queryFn: () => controlApi.detail(tenantId),
    refetchOnWindowFocus: false,
  });
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState("");
  const [action, setAction] = React.useState<string | null>(null);
  const [reason, setReason] = React.useState("");
  const [confirmation, setConfirmation] = React.useState("");
  const can = (permission: string) =>
    capabilities.data?.mutationsEnabled === true &&
    capabilities.data.permissions.includes(permission);
  async function perform(
    work: () => Promise<unknown>,
    close: boolean,
    permission = "platform.tenants.update",
  ) {
    if (!can(permission)) {
      setError("Seu perfil não pode executar esta alteração.");
      return;
    }
    const current = captureUnifiedSessionRequestGuard();
    setPending(true);
    setError("");
    try {
      current();
      await work();
      current();
      await client.invalidateQueries({ queryKey: ["tenant-access-policy"] });
      if (close) await onSaved();
      else await detail.refetch();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível concluir a operação.");
    } finally {
      setPending(false);
    }
  }
  const row = detail.data;
  const actions =
    row?.migrated && !row.root
      ? [
          ...(["ACTIVE", "TRIAL", "PAST_DUE"].includes(row.status) &&
          can("platform.tenants.suspend")
            ? [{ id: "suspend", label: "Suspender" }]
            : []),
          ...(row.status === "SUSPENDED" && can("platform.tenants.update")
            ? [{ id: "reactivate", label: "Reativar" }]
            : []),
          ...(row.status === "SUSPENDED" && can("platform.tenants.terminate")
            ? [{ id: "terminate", label: "Encerrar" }]
            : []),
        ]
      : [];
  return (
    <Modal
      open
      title="Configuração da Tenant"
      size="lg"
      dismissible={!pending}
      onClose={onClose}
      footer={
        action ? (
          <>
            <Button
              variant="ghost"
              disabled={pending}
              onClick={() => {
                setAction(null);
                setError("");
              }}
            >
              Voltar
            </Button>
            <Button
              disabled={pending || !row || reason.trim().length < 3 || confirmation !== row.slug}
              onClick={() =>
                row &&
                void perform(
                  () =>
                    controlApi.transition(row.id, action, {
                      expectedStatus: row.status,
                      confirmSlug: confirmation,
                      reason,
                    }),
                  true,
                  action === "suspend"
                    ? "platform.tenants.suspend"
                    : action === "terminate"
                      ? "platform.tenants.terminate"
                      : "platform.tenants.update",
                )
              }
            >
              Confirmar
            </Button>
          </>
        ) : undefined
      }
    >
      {error && (
        <p role="alert" className="mb-3 text-destructive">
          {error}
        </p>
      )}
      {detail.isPending || capabilities.isPending ? (
        <p>Carregando...</p>
      ) : detail.isError || capabilities.isError ? (
        <div role="alert">
          <p>Não foi possível consultar a configuração e as permissões.</p>
          <Button
            onClick={() => {
              void detail.refetch();
              void capabilities.refetch();
            }}
          >
            Tentar novamente
          </Button>
        </div>
      ) : (
        row && (
          <>
            <p className="mb-3 text-sm">
              {row.name}
              {row.root ? " · Raiz" : ""}
              {" · "}
              {row.migrated ? "Política independente" : "Direitos legados"}
            </p>
            {!capabilities.data?.mutationsEnabled && (
              <p className="mb-3 text-muted-foreground">
                Consulta disponível. Alterações estão desabilitadas no ambiente.
              </p>
            )}
            {!action && onOverrides && (
              <Button className="mb-3" variant="secondary" disabled={pending} onClick={onOverrides}>
                Sobrescritas individuais
              </Button>
            )}
            {action ? (
              <div className="space-y-3">
                <p>A operação preserva os dados da empresa. Sessões anteriores serão revogadas.</p>
                <Field label="Motivo *">
                  <Textarea
                    value={reason}
                    maxLength={500}
                    onChange={(e) => setReason(e.target.value)}
                  />
                </Field>
                <Field label={`Digite ${row.slug} para confirmar *`}>
                  <Input value={confirmation} onChange={(e) => setConfirmation(e.target.value)} />
                </Field>
              </div>
            ) : (
              <>
                {actions.length > 0 && (
                  <div className="mb-3 flex gap-2">
                    {actions.map((item) => (
                      <Button
                        key={item.id}
                        variant="secondary"
                        disabled={pending}
                        onClick={() => {
                          setAction(item.id);
                          setReason("");
                          setConfirmation("");
                          setError("");
                        }}
                      >
                        {item.label}
                      </Button>
                    ))}
                  </div>
                )}
                <PolicyForm
                  key={`${row.id}:${row.policy?.revision}`}
                  tenant={row}
                  writable={can("platform.tenants.update")}
                  pending={pending}
                  onSave={(body) => perform(() => controlApi.policy(row.id, body), true)}
                  onImport={() => perform(() => controlApi.importLegacy(row.id), false)}
                />
              </>
            )}
          </>
        )
      )}
    </Modal>
  );
}
