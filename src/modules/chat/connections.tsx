import { ConnectionTypeSelector } from "@/components/connection-type-selector";
import { SiWhatsapp } from "@icons-pack/react-simple-icons";
import { MetaConnectionSetup } from "@/components/meta-connection-setup";
import { metaApi } from "@/lib/meta-api";
import { captureUnifiedSessionRequestGuard } from "@/lib/unified-session-runtime";
import type { ConnectionMigrationPreview } from "@/lib/trixus-api";
import { RecordActionGroup } from "@/components/trixus-library/record-action-group";
import {
  ReadonlySection,
  ReadonlyRecordModal,
  ReadonlyAttachment,
} from "@/components/trixus-library";
import { ConfirmationWarning } from "@/components/trixus-library/confirmation-warning";
import { RecordCard } from "@/components/trixus-library";
import {
  DataTable,
  DataTableHead,
  DataTableRow,
  DataTableHeaderCell,
  DataTableBody,
  DataTableCell,
} from "@/components/trixus-library";
import { recordCountLabel } from "@/lib/record-count-label";
import { RefreshButton } from "@/components/trixus-library";
import { registrationSaveLabel } from "@/lib/registration-button";
import { sanitizeServiceHourDraft, formatServiceHourDraft } from "@/lib/time-input";
import {
  canEditInstance,
  instanceNameAlreadyExists,
  instanceEditUnavailableReason,
  sameServiceHours,
  serviceHoursError,
} from "@/lib/instance-validation";
import { usePhotoCropper } from "@/hooks/use-photo-cropper";
import * as React from "react";
import { createPortal } from "react-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CalendarDays,
  Camera,
  Copy,
  Eye,
  MessageCircle,
  Pencil,
  ArrowRightLeft,
  Plus,
  Power,
  QrCode,
  RefreshCw,
  Trash2,
  Upload,
  Wifi,
  WifiOff,
} from "lucide-react";
import { toast } from "sonner";
import { AppShell, PageContainer } from "@/components/app-shell";
import {
  Avatar,
  Badge,
  Button,
  Card,
  Field,
  Input,
  SectionHeader,
  Select,
} from "@/components/trixus-library";
import { ConfirmDialog, Modal } from "@/components/trixus-library";
import { TimezoneSelect } from "@/components/timezone-select";
import { useDisclosure } from "@/hooks/use-disclosure";
import { InfoTooltip } from "@/components/info-tooltip";
import { GreetingMessageEditor } from "@/components/greeting-message-editor";
import { Switch } from "@/components/ui/switch";
import { QrGenerationLoadingOverlay } from "@/components/qr-generation-loading-overlay";
import { connectionRemoveErrorMessage } from "@/lib/connection-remove-errors";
import { todayDateValue, shouldFillTodayFromShortcut } from "@/lib/date-shortcuts";
import { num } from "@/lib/format";
import { maskBrazilPhone } from "@/lib/input-masks";
import { sortByOptionLabel } from "@/lib/sort-options";
import { usePresentedSession as useSession } from "@/lib/unified-session-runtime";
import { showRequiredFieldsToast } from "@/lib/required-fields";
import {
  connectionsApi,
  crmApi,
  type ApiContactCustomField,
  type ApiMessagingHistoryImport,
  type ApiMessagingConnection,
  type ApiServiceHoursRow,
  type QuickReplyAttachment,
} from "@/lib/trixus-api";
import {
  CONNECTION_MESSAGE_VARIABLES,
  mergeMessageVariables,
} from "@/lib/message-variable-options";

// Stable empty snapshot while the authenticated session is loading.
const EMPTY_PERMISSIONS: string[] = [];

export { GreetingMessageEditor } from "@/components/greeting-message-editor";

const STATUS_TONE: Record<
  ApiMessagingConnection["status"],
  "success" | "warning" | "destructive" | "default"
> = {
  connected: "success",
  connecting: "warning",
  error: "destructive",
  disconnected: "destructive",
  removed: "default",
};

const SHOW_INSTANCE_SERVICE_CONTROLS = false;

export function Page() {
  const qc = useQueryClient();
  const permissions = useSession((state) => state.user?.permissions) ?? EMPTY_PERMISSIONS;
  const canCreate = permissions.includes("connections.create");
  const canUpdate = permissions.includes("connections.update");
  const canDelete = permissions.includes("connections.delete");
  const canView = permissions.includes("connections.read");
  const novo = useDisclosure();
  const [qr, setQr] = React.useState<{
    connectionId: string;
    name: string;
    value: string | null;
    status?: string;
    errorCode?: string | null;
    expectedOwnerPhone?: string | null;
  } | null>(null);
  const [removing, setRemoving] = React.useState<ApiMessagingConnection | null>(null);
  const [disconnecting, setDisconnecting] = React.useState<ApiMessagingConnection | null>(null);
  const [migrating, setMigrating] = React.useState<ApiMessagingConnection | null>(null);
  const [editing, setEditing] = React.useState<ApiMessagingConnection | null>(null);
  const [metaEditing, setMetaEditing] = React.useState<string | null>(null);
  const [viewing, setViewing] = React.useState<ApiMessagingConnection | null>(null);
  const closeDestructiveFlow = () => {
    setRemoving(null);
    setDisconnecting(null);
  };
  const { data: items = [], isLoading } = useQuery({
    queryKey: ["trixus", "messaging-connections"],
    queryFn: connectionsApi.list,
    refetchInterval: 15_000,
  });
  const { data: contactCustomFields = [] } = useQuery({
    queryKey: ["trixus", "message-variable-fields", "ALL"],
    queryFn: () => crmApi.listContactCustomFields("ALL"),
  });
  const visibleItems = sortByOptionLabel(
    items.filter((item) => item.status !== "removed"),
    (item) => item.name,
  );
  const profileSyncAttempted = React.useRef(new Set<string>());

  React.useEffect(() => {
    const current = editing && items.find((item) => item.id === editing.id);
    if (current && !canEditInstance(current)) {
      setEditing(null);
      toast.info(instanceEditUnavailableReason(current));
    }
  }, [editing, items]);

  React.useEffect(() => {
    const pending = items.filter(
      (item) =>
        item.serviceEnabled !== false &&
        item.status === "connected" &&
        item.providerType === "evolution" &&
        !item.logoUrl &&
        !profileSyncAttempted.current.has(item.id),
    );
    if (pending.length === 0) return;
    pending.forEach((item) => profileSyncAttempted.current.add(item.id));
    void Promise.all(pending.map((item) => connectionsApi.status(item.id).catch(() => null))).then(
      (updated) => {
        const byId = new Map(
          updated
            .filter((item): item is ApiMessagingConnection => item !== null)
            .map((item) => [item.id, item]),
        );
        if (byId.size === 0) return;
        qc.setQueryData<ApiMessagingConnection[]>(["trixus", "messaging-connections"], (current) =>
          current?.map((item) => byId.get(item.id) ?? item),
        );
      },
    );
  }, [items, qc]);

  React.useEffect(() => {
    if (!qr) return;
    const current = items.find((item) => item.id === qr.connectionId);
    if (current?.status === "connected") {
      setQr(null);
      toast.success(`${current.name} conectada`);
    }
  }, [items, qr]);

  const create = useMutation({
    mutationFn: connectionsApi.createEvolution,
    onSuccess: (connection) => {
      qc.invalidateQueries({ queryKey: ["trixus", "messaging-connections"] });
      if (connection.status === "connected") {
        setQr(null);
        toast.success(`${connection.name} conectada`);
      } else {
        setQr({
          connectionId: connection.id,
          name: connection.name,
          value: connection.qrCodeBase64 ?? null,
          status: connection.status,
        });
        toast.success(
          connection.qrCodeBase64
            ? "Conexão criada. Leia o QR Code para concluir."
            : "Conexão criada. Gerando o QR Code...",
        );
      }
      novo.hide();
    },
    onError: (e) => {
      const message = (e as Error).message;
      toast.error(
        message === "Já existe um registro com essas informações."
          ? "Número máximo de conexões atingidas"
          : message,
      );
    },
  });
  const refresh = useMutation({
    mutationFn: async (id: string) => {
      await connectionsApi.ensureWebhook(id);
      return connectionsApi.status(id);
    },
    onSuccess: (connection) => {
      qc.setQueryData<ApiMessagingConnection[]>(["trixus", "messaging-connections"], (current) =>
        current?.map((item) => (item.id === connection.id ? connection : item)),
      );
      toast.success("Integração verificada");
    },
    onError: (e) => toast.error((e as Error).message),
  });
  const qrConnectionId = qr?.connectionId;
  const qrConnectionName = qr?.name;

  React.useEffect(() => {
    if (!qrConnectionId || !qrConnectionName) return;
    let active = true;

    let timeoutId: number | undefined;
    const syncQrCode = async () => {
      let shouldPoll = true;
      try {
        const result = await connectionsApi.qrStatus(qrConnectionId);
        if (!active) return;
        if (result.errorCode === "OWNER_PHONE_MISMATCH") {
          shouldPoll = false;
          setQr((current) =>
            current?.connectionId === result.connectionId
              ? {
                  ...current,
                  value: null,
                  status: "error",
                  errorCode: result.errorCode,
                  expectedOwnerPhone: result.expectedOwnerPhone,
                }
              : current,
          );
          void qc.invalidateQueries({ queryKey: ["trixus", "messaging-connections"] });
          toast.error("Número diferente recusado", {
            description: `Conecte o número original${result.expectedOwnerPhone ? ` ${result.expectedOwnerPhone}` : ""}.`,
          });
          return;
        }
        if (result.status.toLowerCase() === "connected") {
          setQr(null);
          qc.invalidateQueries({ queryKey: ["trixus", "messaging-connections"] });
          toast.success(`${qrConnectionName} conectada`);
          return;
        }
        setQr((current) => {
          if (current?.connectionId !== result.connectionId) return current;
          const value = result.qrCodeBase64 ?? current.value;
          if (value === current.value && result.status === current.status) return current;
          return { ...current, value, status: result.status };
        });
      } catch {
        // Uma falha transitória não remove um QR já exibido nem o vínculo da instância.
      } finally {
        if (active && shouldPoll) timeoutId = window.setTimeout(() => void syncQrCode(), 2_000);
      }
    };

    void syncQrCode();
    return () => {
      active = false;
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
    };
  }, [qc, qrConnectionId, qrConnectionName]);
  const update = useMutation({
    mutationFn: async ({
      connection,
      data,
    }: {
      connection: ApiMessagingConnection;
      data: ConnectionSettingsFormData;
    }) => {
      const saved = await connectionsApi.update(connection.id, data);
      if (
        data.serviceHours &&
        (!sameServiceHours(saved.serviceHours, data.serviceHours) ||
          saved.timezone !== data.timezone)
      ) {
        throw new Error(
          "O servidor não confirmou os horários. Reinicie o backend e tente salvar novamente.",
        );
      }
      return saved;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["trixus", "messaging-connections"] });
      setEditing(null);
      toast.success("Instância atualizada");
    },
    onError: (e) => toast.error((e as Error).message),
  });
  const qrCode = useMutation({
    mutationFn: async (connection: ApiMessagingConnection) => ({
      connection,
      result: await connectionsApi.qr(connection.id),
    }),
    onMutate: (connection) => {
      setQr({
        connectionId: connection.id,
        name: connection.name,
        value: null,
        status: "connecting",
      });
    },
    onSuccess: ({ connection, result }) => {
      if (result.status.toLowerCase() === "connected") {
        setQr(null);
        toast.success(`${connection.name} conectada`);
      } else {
        setQr({
          connectionId: connection.id,
          name: connection.name,
          value: result.qrCodeBase64,
          status: result.status,
          errorCode: result.errorCode,
          expectedOwnerPhone: result.expectedOwnerPhone,
        });
      }
      qc.invalidateQueries({ queryKey: ["trixus", "messaging-connections"] });
    },
    onError: (e) => {
      setQr((current) => (current ? { ...current, status: "error" } : current));
      toast.error((e as Error).message);
    },
  });
  const logout = useMutation({
    mutationFn: connectionsApi.logout,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["trixus", "messaging-connections"] });
      toast.success("Conexão desconectada");
    },
    onError: (e) => toast.error((e as Error).message),
  });
  const prepareRemoval = useMutation({
    mutationFn: (connection: ApiMessagingConnection) =>
      connection.status === "error" && connection.serviceEnabled === false
        ? Promise.resolve(connection)
        : connectionsApi.status(connection.id),
    onSuccess: (connection) => {
      qc.invalidateQueries({ queryKey: ["trixus", "messaging-connections"] });
      if (connection.status === "connected") {
        toast.error("Desconecte a instância antes de removê-la.");
        return;
      }
      setDisconnecting(null);
      setRemoving(connection);
    },
    onError: (error) => toast.error(connectionRemoveErrorMessage(error)),
  });
  const remove = useMutation({
    mutationFn: (connection: ApiMessagingConnection) => connectionsApi.remove(connection.id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["trixus", "messaging-connections"] });
      qc.invalidateQueries({ queryKey: ["trixus", "conversations"] });
      qc.invalidateQueries({ queryKey: ["operations", "history"] });
      qc.invalidateQueries({ queryKey: ["trixus", "groups"] });
      setRemoving(null);
    },
    onError: (e) => toast.error(connectionRemoveErrorMessage(e)),
  });

  return (
    <AppShell>
      <PageContainer>
        <SectionHeader
          title="Instâncias"
          subtitle={recordCountLabel(visibleItems.length)}
          actions={
            canCreate ? (
              <Button variant="primary" size="sm" onClick={novo.show}>
                <Plus className="h-3.5 w-3.5" /> Nova Instância
              </Button>
            ) : null
          }
        />

        {isLoading ? (
          <Card className="p-8 text-center text-sm text-muted-foreground">Carregando...</Card>
        ) : visibleItems.length === 0 ? (
          <Card className="p-12 text-center text-sm text-muted-foreground">
            Nenhuma instância cadastrada.
          </Card>
        ) : (
          <div className="grid gap-3 md:grid-cols-3 2xl:grid-cols-4">
            {visibleItems.map((connection) => {
              const canEdit =
                connection.providerType === "meta_cloud" || canEditInstance(connection);
              const canDisconnect =
                connection.providerType === "evolution" &&
                (connection.status === "connected" ||
                  Boolean(connection.ownerPhone || connection.ownerPhoneMasked));
              return (
                <RecordCard key={connection.id}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-3">
                      <InstanceLogo connection={connection} />
                      <div className="min-w-0">
                        <p className="truncate font-semibold">{connection.name}</p>
                        <p className="mt-1 text-xs uppercase tracking-widest text-muted-foreground">
                          {providerLabel(connection.providerType)}
                        </p>
                        <p className="mt-1 whitespace-nowrap font-mono text-xs text-muted-foreground">
                          {connection.ownerPhone
                            ? maskBrazilPhone(connection.ownerPhone)
                            : "Sem número"}
                        </p>
                      </div>
                    </div>
                    <Badge tone={STATUS_TONE[connection.status]}>
                      {statusIcon(connection.status)}
                      {statusLabel(connection.status)}
                    </Badge>
                  </div>
                  <div className="mt-3 space-y-2 border-t border-border pt-3 text-xs">
                    <div className="flex justify-between gap-3">
                      <span className="text-muted-foreground">Provedor</span>
                      <span>{providerLabel(connection.providerType)}</span>
                    </div>
                    <div className="flex justify-between gap-3">
                      <span className="text-muted-foreground">Referência</span>
                      <span className="truncate text-right">
                        {connection.reference ?? "Aguardando referência"}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Criada em</span>
                      <span>{formatCreatedAt(connection.createdAt)}</span>
                    </div>
                    {connection.provider?.reason && (
                      <div className="flex justify-between gap-3 text-destructive">
                        <span>Diagnostico</span>
                        <span className="text-right">
                          {diagnosticLabel(connection.provider.reason)}
                        </span>
                      </div>
                    )}
                    {connection.provider?.webhookUrl && (
                      <div className="flex justify-between gap-3">
                        <span className="text-muted-foreground">Webhook</span>
                        <span className="truncate text-right">
                          {connection.provider.webhookUrl}
                        </span>
                      </div>
                    )}
                  </div>
                  <div
                    data-record-actions
                    className="mt-3 flex flex-wrap justify-end gap-2 border-t border-border pt-3"
                  >
                    {canView && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setViewing(connection)}
                        title="Visualizar"
                        aria-label={`Visualizar ${connection.name}`}
                      >
                        <Eye className="h-3.5 w-3.5" />
                      </Button>
                    )}
                    {canUpdate && connection.providerType === "evolution" && (
                      <Button
                        variant="ghost"
                        size="sm"
                        title="Migrar histórico e vínculos"
                        aria-label="Migrar histórico e vínculos"
                        onClick={() => setMigrating(connection)}
                      >
                        <ArrowRightLeft className="h-3.5 w-3.5" />
                      </Button>
                    )}
                    {canUpdate && (
                      <RefreshButton
                        context="card"
                        errorMessage={null}
                        label="Verificar integração do WhatsApp"
                        title="Verificar integração do WhatsApp"
                        onRefresh={() =>
                          connection.providerType === "meta_cloud"
                            ? metaApi.verify(connection.id).then(() =>
                                qc.invalidateQueries({
                                  queryKey: ["trixus", "messaging-connections"],
                                }),
                              )
                            : refresh.mutateAsync(connection.id)
                        }
                      />
                    )}
                    {canUpdate && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          connection.providerType === "meta_cloud"
                            ? setMetaEditing(connection.id)
                            : setEditing(connection)
                        }
                        disabled={!canEdit}
                        title={canEdit ? "Editar" : instanceEditUnavailableReason(connection)}
                        aria-label="Editar"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                    )}
                    {connection.providerType === "evolution" &&
                      ((canUpdate && connection.status !== "connected") ||
                        (canDelete && connection.status === "connected")) && (
                        <Button
                          variant={connection.status === "connected" ? "ghost" : "secondary"}
                          size="sm"
                          onClick={() =>
                            connection.status === "connected"
                              ? (setRemoving(null), setDisconnecting(connection))
                              : qrCode.mutate(connection)
                          }
                          disabled={
                            connection.status === "connected" ? !canDisconnect : qrCode.isPending
                          }
                          title={
                            connection.status === "connected"
                              ? "Desligar instância"
                              : "Gerar QR Code"
                          }
                          aria-label={
                            connection.status === "connected"
                              ? "Desligar instância"
                              : "Gerar QR Code"
                          }
                          className={
                            connection.status === "connected"
                              ? "record-action-button hover:!bg-destructive hover:!text-destructive-foreground"
                              : "record-action-button hover:!bg-foreground hover:!text-background"
                          }
                        >
                          {connection.status === "connected" ? (
                            <Power className="h-3.5 w-3.5" />
                          ) : (
                            <QrCode className="h-3.5 w-3.5" />
                          )}
                        </Button>
                      )}
                    {canDelete && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="trash-action"
                        onClick={() => prepareRemoval.mutate(connection)}
                        disabled={
                          connection.providerType !== "evolution" ||
                          remove.isPending ||
                          prepareRemoval.isPending
                        }
                        title="Remover"
                        aria-label="Remover"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </RecordCard>
              );
            })}
          </div>
        )}

        {canUpdate && (
          <ConnectionMigrationModal
            source={migrating}
            items={visibleItems}
            canDeleteSource={canDelete}
            onClose={() => setMigrating(null)}
            onMigrated={() => {
              setMigrating(null);
              void qc.invalidateQueries();
            }}
          />
        )}
        {canUpdate && metaEditing && (
          <MetaConnectionSetup
            key={metaEditing}
            open
            onClose={() => setMetaEditing(null)}
            connectionId={metaEditing}
          />
        )}
        {canCreate && (
          <ConnectionForm
            open={novo.open}
            busy={create.isPending}
            connections={visibleItems}
            onClose={novo.hide}
            onSubmit={(data) => create.mutate(data)}
          />
        )}
        {canUpdate && (
          <ConnectionSettingsModal
            connection={editing}
            connections={visibleItems}
            contactCustomFields={contactCustomFields}
            busy={update.isPending}
            onClose={() => setEditing(null)}
            onSubmit={(connection, data) => update.mutate({ connection, data })}
          />
        )}
        {canView && (
          <ConnectionSettingsModal
            connection={viewing}
            connections={visibleItems}
            contactCustomFields={contactCustomFields}
            busy={false}
            readOnly
            onClose={() => setViewing(null)}
            onSubmit={() => undefined}
          />
        )}
        <QrModal qr={qr} onClose={() => setQr(null)} />
        {canDelete && (
          <RemoveConnectionModal
            connection={removing}
            busy={remove.isPending}
            onClose={closeDestructiveFlow}
            onConfirm={(connection) => remove.mutate(connection)}
          />
        )}
        {canUpdate && (
          <ConfirmDialog
            open={!!disconnecting}
            title="Desligar Instância?"
            description={
              <p>
                Deseja desligar a instância{" "}
                <strong className="font-semibold text-foreground">
                  "{disconnecting?.name ?? ""}"
                </strong>
                ? Será necessário conectá-la novamente para enviar e receber mensagens.
              </p>
            }
            confirmLabel="Desligar"
            destructive
            onClose={closeDestructiveFlow}
            onConfirm={() => {
              if (disconnecting) logout.mutate(disconnecting.id);
            }}
          />
        )}
      </PageContainer>
    </AppShell>
  );
}

function diagnosticLabel(reason: string) {
  const labels: Record<string, string> = {
    INSTANCE_NOT_FOUND: "Instance não encontrada na Evolution",
  };
  return labels[reason] ?? reason;
}

function ConnectionForm({
  open,
  onClose,
  onSubmit,
  busy,
  connections,
}: {
  open: boolean;
  onClose: () => void;
  onSubmit: (data: {
    name: string;
    color: string;
    serviceEnabled: boolean;
    importHistoryEnabled: boolean;
    importHistoryStartDate?: string;
    importGroupsEnabled: boolean;
    importGroupsStartDate?: string;
  }) => void;
  busy: boolean;
  connections: ApiMessagingConnection[];
}) {
  const [name, setName] = React.useState("");
  const [color, setColor] = React.useState("#22c55e");
  const [connectionType, setConnectionType] = React.useState<"qr-code" | "meta">("qr-code");
  const [serviceEnabled, setServiceEnabled] = React.useState(true);
  const [importHistory, setImportHistory] = React.useState(false);
  const [historyStartDate, setHistoryStartDate] = React.useState("");
  const [requiredErrors, setRequiredErrors] = React.useState<Record<string, boolean>>({});
  const missingImportDate = serviceEnabled && importHistory && !historyStartDate;
  const duplicateName = instanceNameAlreadyExists(name, connections);

  React.useEffect(() => {
    if (!open) {
      setName("");
      setColor("#22c55e");
      setConnectionType("qr-code");
      setServiceEnabled(true);
      setImportHistory(false);
      setHistoryStartDate("");
      setRequiredErrors({});
    }
  }, [open]);

  React.useEffect(() => {
    setRequiredErrors((current) => {
      const next = { ...current };
      if (name.trim().length >= 2) delete next.name;
      if (!missingImportDate) delete next.historyStartDate;
      return Object.keys(next).length === Object.keys(current).length ? current : next;
    });
  }, [missingImportDate, name]);

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const nextErrors: Record<string, boolean> = {};
    const pendingFields: string[] = [];
    if (name.trim().length < 2) {
      nextErrors.name = true;
      pendingFields.push("Nome da instância");
    }
    if (missingImportDate) {
      nextErrors.historyStartDate = true;
      pendingFields.push("Data inicial da importação");
    }
    if (pendingFields.length) {
      setRequiredErrors(nextErrors);
      showRequiredFieldsToast(pendingFields);
      return;
    }
    if (duplicateName || busy) return;
    onSubmit({
      name: name.trim(),
      color: completeHexColor(color, "#22c55e"),
      serviceEnabled,
      importHistoryEnabled: serviceEnabled && importHistory,
      importHistoryStartDate:
        serviceEnabled && importHistory ? historyStartDate || undefined : undefined,
      importGroupsEnabled: false,
      importGroupsStartDate: undefined,
    });
  };

  if (connectionType === "meta")
    return (
      <MetaConnectionSetup
        open={open}
        onClose={onClose}
        onSelectQrCode={() => setConnectionType("qr-code")}
        onCreated={() => {}}
      />
    );
  return (
    <>
      <Modal
        open={open}
        onClose={() => {
          if (!busy) onClose();
        }}
        title="Nova Instância"
        size="lg"
        closeOnBackdrop={false}
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={onClose} disabled={busy}>
              Cancelar
            </Button>
            <Button
              variant="primary"
              size="sm"
              type="submit"
              form="new-whatsapp-instance-form"
              disabled={busy || duplicateName}
            >
              Criar
            </Button>
          </>
        }
      >
        <form id="new-whatsapp-instance-form" className="space-y-5" onSubmit={submit}>
          <ConnectionTypeSelector
            value={connectionType}
            onChange={setConnectionType}
            disabled={busy}
          />

          <div className="grid grid-cols-[minmax(7rem,1fr)_8.5rem] gap-3 sm:grid-cols-[minmax(0,1fr)_8.5rem]">
            <Field label="Nome da instância *">
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Digite o nome da instância"
                aria-invalid={duplicateName || Boolean(requiredErrors.name)}
                className={
                  duplicateName ? "border-destructive focus:border-destructive" : undefined
                }
                required
              />
              {duplicateName && (
                <p className="mt-1 text-xs text-destructive" role="alert">
                  Já existe uma instância com este nome.
                </p>
              )}
            </Field>
            <Field label="Cor" asLabel={false}>
              <div className="flex h-10 items-center gap-1 rounded-lg border border-border bg-surface-1 px-1.5 transition focus-within:border-primary sm:gap-1.5 sm:px-2">
                <input
                  type="color"
                  aria-label="Selecionar cor da instância"
                  value={completeHexColor(color, "#22c55e")}
                  onChange={(event) => setColor(normalizeHexColor(event.target.value))}
                  className="h-7 w-8 shrink-0 cursor-pointer rounded border border-border bg-transparent p-0"
                />
                <input
                  type="text"
                  aria-label="Código da cor da instância"
                  value={color}
                  onChange={(event) => setColor(normalizeHexColor(event.target.value))}
                  placeholder="#22C55E"
                  maxLength={7}
                  className="min-w-0 flex-1 border-0 bg-transparent font-mono text-sm uppercase outline-none ring-0 focus:border-0 focus:outline-none focus:ring-0 max-sm:p-0"
                />
              </div>
            </Field>
          </div>

          <div className={SHOW_INSTANCE_SERVICE_CONTROLS ? "space-y-3" : "hidden"}>
            <ImportOption
              label="Ativar Atendimento"
              checked={serviceEnabled}
              onCheckedChange={setServiceEnabled}
            />
            <InstanceInfoNotice
              label="ativar atendimento"
              tooltip="Pausa o envio e recebimento de mensagens da instância, mantendo o WhatsApp conectado."
            >
              <p className="font-semibold">
                Pausa o envio e recebimento de mensagens da instância, mantendo o WhatsApp
                conectado.
              </p>
            </InstanceInfoNotice>
          </div>

          <section
            className={
              SHOW_INSTANCE_SERVICE_CONTROLS ? "space-y-3 border-t border-border pt-5" : "hidden"
            }
            aria-label="Importar mensagens"
          >
            <h3 className="text-base font-semibold">Importar Mensagens</h3>
            <div className="space-y-3 sm:grid sm:grid-cols-[minmax(0,1fr)_minmax(14rem,1fr)] sm:items-end sm:gap-3 sm:space-y-0">
              <div className="sm:flex sm:h-11 sm:items-center">
                <ImportOption
                  label="Importar histórico de mensagens"
                  checked={importHistory}
                  onCheckedChange={setImportHistory}
                  disabled={!serviceEnabled}
                />
              </div>
              {importHistory && (
                <ImportDate
                  label="Dt. início p/ importação"
                  required
                  value={historyStartDate}
                  onChange={setHistoryStartDate}
                  disabled={!serviceEnabled}
                  invalid={Boolean(requiredErrors.historyStartDate)}
                />
              )}
            </div>
            <InstanceInfoNotice
              label="importação de mensagens"
              tooltip="A importação de mensagens começará após ler o QR Code. Pode levar até 5 minutos para iniciar."
            >
              <div>
                <p className="font-semibold">
                  A importação de mensagens começará após ler o QR Code.
                </p>
                <p className="mt-0.5 text-sm font-normal text-blue-700">
                  Pode levar até 5 minutos para iniciar.
                </p>
              </div>
            </InstanceInfoNotice>
          </section>
        </form>
      </Modal>
      <QrGenerationLoadingOverlay open={busy} />
    </>
  );
}

function ImportOption({
  label,
  checked,
  onCheckedChange,
  disabled = false,
}: {
  label: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label
      className={`flex items-center gap-3 text-sm text-muted-foreground ${disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer"}`}
    >
      <Switch
        checked={checked}
        aria-label={label}
        disabled={disabled}
        onCheckedChange={onCheckedChange}
      />
      <span>{label}</span>
    </label>
  );
}

function InstanceInfoNotice({
  label,
  tooltip,
  children,
}: {
  label: string;
  tooltip: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-stretch gap-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800">
      <span className="flex w-6 shrink-0 items-center justify-center [&_svg]:h-5 [&_svg]:w-5">
        <InfoTooltip label={label}>{tooltip}</InfoTooltip>
      </span>
      <div>{children}</div>
    </div>
  );
}

function ImportStatusBadge({ job }: { job?: ApiMessagingHistoryImport }) {
  if (!job) return <Badge dot={false}>Aguardando conexão</Badge>;
  const labels: Record<ApiMessagingHistoryImport["status"], string> = {
    PENDING: "Na fila",
    RUNNING: "Em andamento",
    COMPLETED: "Concluída",
    PARTIAL_FAILED: "Concluída com falhas",
    FAILED: "Falhou",
  };
  const tones: Record<
    ApiMessagingHistoryImport["status"],
    React.ComponentProps<typeof Badge>["tone"]
  > = {
    PENDING: "warning",
    RUNNING: "info",
    COMPLETED: "success",
    PARTIAL_FAILED: "warning",
    FAILED: "destructive",
  };
  return (
    <Badge tone={tones[job.status]} dot={false}>
      {labels[job.status]}
    </Badge>
  );
}

function ImportDate({
  label,
  required = false,
  value,
  onChange,
  disabled,
  invalid = false,
}: {
  label: string;
  required?: boolean;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
  invalid?: boolean;
}) {
  return (
    <label className="block text-sm font-medium text-muted-foreground">
      {label}
      {required ? <span className="text-destructive"> *</span> : null}
      <span className="mt-1.5 block">
        <Input
          type="date"
          value={value.slice(0, 10)}
          disabled={disabled}
          aria-label={label}
          aria-invalid={invalid}
          required={required}
          onChange={(event) => onChange(event.target.value)}
          className="h-11 rounded-xl text-center"
        />
      </span>
    </label>
  );
}

function formatImportDate(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/.exec(value);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : value;
}

function limitImportDateInput(value: string) {
  let digits = 0;
  let slashes = 0;
  let result = "";
  for (const character of value) {
    if (/\d/.test(character) && digits < 8) {
      result += character;
      digits += 1;
    } else if (character === "/" && slashes < 2) {
      result += character;
      slashes += 1;
    }
  }
  return result;
}
function parseImportDate(value: string) {
  const digits = value.replace(/\D/g, "");
  if (digits.length !== 8) return null;
  const day = Number(digits.slice(0, 2));
  const month = Number(digits.slice(2, 4));
  const year = Number(digits.slice(4, 8));
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return null;
  }
  const display = `${String(day).padStart(2, "0")}/${String(month).padStart(2, "0")}/${year}`;
  return {
    display,
    iso: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
  };
}
type ConnectionSettingsFormData = {
  serviceEnabled?: boolean;
  timezone?: string;
  serviceHours?: ApiServiceHoursRow[];
  name: string;
  color: string | null;
  welcomeEnabled: boolean;
  welcomeNewMessage: string | null;
  welcomeExistingMessage: string | null;
  welcomeNewAttachment: QuickReplyAttachment | null;
  welcomeExistingAttachment: QuickReplyAttachment | null;
  absenceEnabled: boolean;
  absenceMessage: string | null;
  absenceAttachment: QuickReplyAttachment | null;
  notes: string | null;
};

type ConnectionSettingsTab = "general" | "greeting" | "absence";

type ServiceHoursRow = {
  day: string;
  active: boolean;
  periods: ServiceHoursPeriod[];
};

type ServiceHoursPeriod = {
  id: string;
  start: string;
  end: string;
};

const NEW_CONTACT_MESSAGE_PLACEHOLDER = `Olá!
Seja bem-vindo(a)

Poderia informar seu nome para iniciarmos o atendimento?`;

const EXISTING_CONTACT_MESSAGE_PLACEHOLDER = `{{saudacao}} *{{nome}}*!
Tudo bem?

Já identificamos você na nossa base, informe seu problema que logo iremos te atender.`;

const ABSENCE_MESSAGE_PLACEHOLDER = `Olá *{{nome}}*,
Tudo bem?

Estamos fora do horário de atendimento.
Retornaremos assim que possível.

Equipe Trixus`;

const WEEKDAYS = ["Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado", "Domingo"];

function defaultServiceHours(): ServiceHoursRow[] {
  return WEEKDAYS.map((day, index) => ({
    day,
    active: index < 5,
    periods: [createServiceHoursPeriod()],
  }));
}

function serviceHoursPeriodId() {
  return `service-period-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function createServiceHoursPeriod(start = "08:00", end = "18:00"): ServiceHoursPeriod {
  return { id: serviceHoursPeriodId(), start, end };
}

function normalizeServiceHours(rows: ApiServiceHoursRow[] | null | undefined): ServiceHoursRow[] {
  if (!rows || rows.length !== WEEKDAYS.length) return defaultServiceHours();
  const byDay = new Map(rows.map((row) => [row.day, row]));
  if (WEEKDAYS.some((day) => !byDay.has(day))) return defaultServiceHours();
  return WEEKDAYS.map((day) => {
    const row = byDay.get(day)!;
    const periods = row.periods?.length
      ? row.periods.map((period) => createServiceHoursPeriod(period.start, period.end))
      : [createServiceHoursPeriod(row.start || "08:00", row.end || "18:00")];
    return { day, active: row.active, periods };
  });
}

function serializeServiceHours(rows: ServiceHoursRow[]): ApiServiceHoursRow[] {
  return rows.map((row) => {
    const periods = row.periods.map(({ start, end }) => ({
      start: formatServiceHourDraft(start),
      end: formatServiceHourDraft(end),
    }));
    const first = periods[0] ?? { start: "08:00", end: "18:00" };
    return { day: row.day, active: row.active, start: first.start, end: first.end, periods };
  });
}

function ConnectionSettingsModal({
  connection,
  connections,
  contactCustomFields,
  busy,
  onClose,
  onSubmit,
  readOnly = false,
}: {
  connection: ApiMessagingConnection | null;
  connections: ApiMessagingConnection[];
  contactCustomFields: ApiContactCustomField[];
  busy: boolean;
  onClose: () => void;
  onSubmit: (connection: ApiMessagingConnection, data: ConnectionSettingsFormData) => void;
  readOnly?: boolean;
}) {
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const qc = useQueryClient();
  const logoButtonRef = React.useRef<HTMLButtonElement | null>(null);
  const [tab, setTab] = React.useState<ConnectionSettingsTab>("general");
  const [logoMenuOpen, setLogoMenuOpen] = React.useState(false);
  const [logoPreview, setLogoPreview] = React.useState<string | null>(null);
  const [cameraOpen, setCameraOpen] = React.useState(false);
  const [logoPreviewOpen, setLogoPreviewOpen] = React.useState(false);
  const [serviceEnabled, setServiceEnabled] = React.useState(true);
  const [timezone, setTimezone] = React.useState("America/Sao_Paulo");
  const [aiAgentId, setAiAgentId] = React.useState("");
  const [absenceEnabled, setAbsenceEnabled] = React.useState(false);
  const [absenceActivation, setAbsenceActivation] = React.useState(0);
  const [absenceMessage, setAbsenceMessage] = React.useState("");
  const [absenceAttachment, setAbsenceAttachment] = React.useState<QuickReplyAttachment | null>(
    null,
  );
  const [serviceHours, setServiceHours] = React.useState<ServiceHoursRow[]>(defaultServiceHours);
  const [showWelcomeValidation, setShowWelcomeValidation] = React.useState(false);
  const [showAbsenceValidation, setShowAbsenceValidation] = React.useState(false);
  const [form, setForm] = React.useState<ConnectionSettingsFormData>({
    name: "",
    color: "#22c55e",
    welcomeEnabled: false,
    welcomeNewMessage: "",
    welcomeExistingMessage: "",
    welcomeNewAttachment: null,
    welcomeExistingAttachment: null,
    absenceEnabled: false,
    absenceMessage: "",
    absenceAttachment: null,
    notes: "",
  });
  const duplicateName = instanceNameAlreadyExists(form.name, connections, connection?.id);
  const { data: importJobs = [] } = useQuery({
    queryKey: ["trixus", "messaging-connection-imports", connection?.id],
    queryFn: () => connectionsApi.importStatus(connection!.id),
    enabled: Boolean(connection),
    refetchInterval: connection ? 3_000 : false,
  });
  const retryImport = useMutation({
    mutationFn: (kind?: ApiMessagingHistoryImport["kind"]) =>
      connectionsApi.retryImport(connection!.id, kind),
    onSuccess: () => {
      qc.invalidateQueries({
        queryKey: ["trixus", "messaging-connection-imports", connection?.id],
      });
      toast.success("Importação agendada para nova tentativa.");
    },
    onError: (error) => toast.error((error as Error).message),
  });

  const initializedConnection = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!connection) {
      initializedConnection.current = null;
      return;
    }
    if (initializedConnection.current === connection.id) return;
    initializedConnection.current = connection.id;
    setTab("general");
    setLogoMenuOpen(false);
    setLogoPreview(connection.logoUrl ?? null);
    setCameraOpen(false);
    setLogoPreviewOpen(false);
    setServiceEnabled(connection.serviceEnabled ?? true);
    setTimezone(connection.timezone ?? "America/Sao_Paulo");
    setAiAgentId("");
    setAbsenceEnabled(connection.absenceEnabled ?? false);
    setAbsenceActivation(0);
    setAbsenceMessage(connection.absenceMessage ?? "");
    setAbsenceAttachment(connection.absenceAttachment ?? null);
    setServiceHours(normalizeServiceHours(connection.serviceHours));
    setShowWelcomeValidation(false);
    setShowAbsenceValidation(false);
    setForm({
      name: connection.name,
      color: connection.color || "#22c55e",
      welcomeEnabled: connection.welcomeEnabled ?? false,
      welcomeNewMessage: connection.welcomeNewMessage ?? "",
      welcomeExistingMessage: connection.welcomeExistingMessage ?? "",
      welcomeNewAttachment: connection.welcomeNewAttachment ?? null,
      welcomeExistingAttachment: connection.welcomeExistingAttachment ?? null,
      absenceEnabled: connection.absenceEnabled ?? false,
      absenceMessage: connection.absenceMessage ?? "",
      absenceAttachment: connection.absenceAttachment ?? null,
      notes: connection.notes || "",
    });
  }, [connection]);

  const applyConnectionUpdate = (updated: ApiMessagingConnection) => {
    setLogoPreview(updated.logoUrl ?? null);
    qc.setQueryData<ApiMessagingConnection[]>(["trixus", "messaging-connections"], (items) =>
      items?.map((item) => (item.id === updated.id ? updated : item)),
    );
  };

  const updateWhatsAppProfilePicture = async (dataUrl: string) => {
    if (!connection) return;
    const updated = await connectionsApi.updateProfilePicture(connection.id, dataUrl);
    applyConnectionUpdate(updated);
    toast.success("Foto de perfil do WhatsApp atualizada.");
  };

  const photoCrop = usePhotoCropper(updateWhatsAppProfilePicture, !!connection);
  const handleLogoFile = (file?: File | null) => {
    photoCrop.choose(file);
    setLogoMenuOpen(false);
  };

  const showWhatsAppProfilePicture = () => {
    if (!connection) return;
    const hasCurrentPicture = Boolean(logoPreview);
    setLogoMenuOpen(false);

    if (hasCurrentPicture) {
      setLogoPreviewOpen(true);
    }

    void connectionsApi
      .refreshProfilePicture(connection.id)
      .then((updated) => {
        applyConnectionUpdate(updated);
        if (!updated.logoUrl && !hasCurrentPicture) {
          toast.info("Esta instância não possui foto de perfil no WhatsApp.");
          return;
        }
        if (!hasCurrentPicture && updated.logoUrl) {
          setLogoPreviewOpen(true);
        }
      })
      .catch((error) => toast.error((error as Error).message));
  };

  const save = () => {
    if (!connection || form.name.trim().length < 2 || duplicateName) return;
    const missingWelcomeNewMessage = form.welcomeEnabled && !form.welcomeNewMessage?.trim();
    const missingWelcomeExistingMessage =
      form.welcomeEnabled && !form.welcomeExistingMessage?.trim();
    if (missingWelcomeNewMessage || missingWelcomeExistingMessage) {
      setTab("greeting");
      setShowWelcomeValidation(true);
      toast.error("Preencha as mensagens de saudação para salvar.");
      return;
    }
    if (absenceEnabled && !absenceMessage.trim()) {
      setTab("absence");
      setShowAbsenceValidation(true);
      toast.error("Preencha a mensagem de ausência para salvar.");
      return;
    }
    const normalizedHours = serializeServiceHours(serviceHours);
    const hoursError = serviceHoursError(normalizedHours);
    if (hoursError) {
      setTab("absence");
      toast.error(hoursError);
      return;
    }
    onSubmit(connection, {
      serviceEnabled,
      timezone,
      serviceHours: normalizedHours,
      ...form,
      name: form.name.trim(),
      color: completeHexColor(form.color, "#22c55e"),
      welcomeNewMessage: form.welcomeNewMessage?.trim() || null,
      welcomeExistingMessage: form.welcomeExistingMessage?.trim() || null,
      welcomeNewAttachment: form.welcomeNewAttachment,
      welcomeExistingAttachment: form.welcomeExistingAttachment,
      absenceEnabled,
      absenceMessage: absenceMessage.trim() || null,
      absenceAttachment,
      notes: form.notes?.trim() || null,
    });
  };

  if (readOnly)
    return (
      <ReadonlyRecordModal
        open={!!connection}
        onClose={onClose}
        title="Visualizar Instância"
        createdAt={connection?.createdAt}
        updatedAt={connection?.updatedAt}
      >
        <ReadonlySection
          title="Dados gerais"
          rows={[
            ...(logoPreview
              ? [
                  [
                    "Foto",
                    <img
                      src={logoPreview}
                      alt={form.name}
                      className="h-20 w-20 rounded-full object-cover"
                    />,
                  ],
                ]
              : []),
            ["Nome", form.name || "-"],
            ["Situação", connection ? statusLabel(connection.status) : "-"],
            ["Provedor", connection ? providerLabel(connection.providerType) : "-"],
            [
              "Telefone",
              connection?.ownerPhone
                ? maskBrazilPhone(connection.ownerPhone)
                : "Sem número conectado",
            ],
            ["Cor", form.color],
            ["Fuso horário", timezone],
            ["Nota", form.notes || "-"],
            ...(SHOW_INSTANCE_SERVICE_CONTROLS
              ? [
                  ["Atendimento", serviceEnabled ? "Ativado" : "Desativado"],
                  [
                    "Importação do histórico",
                    connection?.importHistoryEnabled ? "Ativada" : "Desativada",
                  ],
                ]
              : []),
          ]}
        />
        {SHOW_INSTANCE_SERVICE_CONTROLS && (
          <ReadonlySection
            title="Importação de mensagens"
            rows={[
              ["Data inicial", connection?.importHistoryStartDate || "-"],
              ...importJobs
                .filter((job) => job.kind === "DIRECT")
                .flatMap((job) => [
                  ["Situação", <ImportStatusBadge job={job} />],
                  ["Conversas processadas", job.chatsProcessed],
                  ["Mensagens importadas", job.messagesImported],
                  ...(job.error ? [["Erro", job.error]] : []),
                ]),
            ]}
          />
        )}
        <ReadonlySection
          title="Mensagem de Saudação"
          rows={[
            ["Situação", form.welcomeEnabled ? "Ativada" : "Desativada"],
            [
              "Novo contato",
              <span className="whitespace-pre-wrap">{form.welcomeNewMessage || "-"}</span>,
            ],
            [
              "Anexo para novo contato",
              <ReadonlyAttachment attachment={form.welcomeNewAttachment} />,
            ],
            [
              "Contato existente",
              <span className="whitespace-pre-wrap">{form.welcomeExistingMessage || "-"}</span>,
            ],
            [
              "Anexo para contato existente",
              <ReadonlyAttachment attachment={form.welcomeExistingAttachment} />,
            ],
          ]}
        />
        <ReadonlySection
          title="Mensagem de Ausência"
          rows={[
            ["Situação", absenceEnabled ? "Ativada" : "Desativada"],
            ["Mensagem", <span className="whitespace-pre-wrap">{absenceMessage || "-"}</span>],
            ["Anexo", <ReadonlyAttachment attachment={absenceAttachment} />],
          ]}
        />
        <ReadonlySection
          title="Horário de Atendimento"
          rows={serviceHours.map((day) => [
            day.day,
            day.active
              ? day.periods.map((period) => `${period.start} às ${period.end}`).join("; ")
              : "Não atende",
          ])}
        />
      </ReadonlyRecordModal>
    );
  return (
    <>
      <Modal
        open={!!connection}
        onClose={onClose}
        title={readOnly ? "Visualizar Instância" : "Editar Instância"}
        size="xl"
        className="sm:max-w-[35.84rem] lg:max-h-[calc(90dvh-2rem)]"
        footer={
          <div className="flex w-full items-center justify-between gap-2">
            <EntityFormLog
              show={!!connection}
              createdAt={connection?.createdAt}
              updatedAt={connection?.updatedAt}
            />
            <div className="flex shrink-0 justify-end gap-2">
              <Button variant="ghost" size="sm" onClick={onClose} disabled={busy}>
                {readOnly ? "Fechar" : "Cancelar"}
              </Button>
              {!readOnly && (
                <Button
                  variant="primary"
                  size="sm"
                  className="save-action-button"
                  onClick={save}
                  disabled={busy || form.name.trim().length < 2 || duplicateName}
                >
                  {registrationSaveLabel(true)}
                </Button>
              )}
            </div>
          </div>
        }
      >
        <div className="space-y-5">
          <div className="grid grid-cols-3 border-b border-border text-sm sm:flex sm:overflow-x-auto">
            <TabButton active={tab === "general"} onClick={() => setTab("general")}>
              Geral
            </TabButton>
            <TabButton active={tab === "greeting"} onClick={() => setTab("greeting")}>
              Mensagem de Saudação
            </TabButton>
            <TabButton active={tab === "absence"} onClick={() => setTab("absence")}>
              Mensagem de Ausência
            </TabButton>
          </div>

          <fieldset disabled={readOnly} className="contents">
            {tab === "general" && (
              <div className="space-y-5">
                <div className="grid gap-5 lg:gap-8">
                  <div className="relative grid max-w-md grid-cols-[7rem_minmax(0,1fr)] items-center gap-3 lg:mx-auto lg:w-full lg:max-w-[32rem] lg:grid-cols-[9rem_minmax(0,1fr)] lg:place-items-center lg:gap-16">
                    <button
                      ref={logoButtonRef}
                      type="button"
                      className="group relative flex h-28 w-28 shrink-0 items-center justify-center justify-self-center overflow-hidden rounded-full border border-border bg-surface-1 text-center text-sm font-semibold text-muted-foreground lg:h-36 lg:w-36"
                      onClick={() => setLogoMenuOpen((open) => !open)}
                      aria-label="Opções da foto"
                    >
                      {logoPreview ? (
                        <img
                          src={logoPreview}
                          alt="Foto de perfil do WhatsApp"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <MessageCircle className="h-10 w-10 text-[#25D366]" aria-label="WhatsApp" />
                      )}
                      <span className="absolute inset-0 flex items-center justify-center bg-black/25 text-white opacity-0 transition group-hover:opacity-100">
                        <Camera className="h-8 w-8" />
                      </span>
                    </button>
                    <div className="flex min-w-0 flex-1 flex-col items-center gap-1.5 text-center">
                      {connection && (
                        <div className="mb-3">
                          <Badge tone={STATUS_TONE[connection.status]}>
                            {statusIcon(connection.status)}
                            {statusLabel(connection.status)}
                          </Badge>
                        </div>
                      )}
                      <span className="text-base uppercase tracking-wide text-muted-foreground">
                        {connection ? providerLabel(connection.providerType) : "WhatsApp"}
                      </span>
                      <span className="text-base font-medium text-foreground">
                        {connection?.ownerPhone
                          ? maskBrazilPhone(connection.ownerPhone)
                          : "Sem número conectado"}
                      </span>
                    </div>
                    <FloatingLogoMenu
                      open={logoMenuOpen}
                      anchorRef={logoButtonRef}
                      onClose={() => setLogoMenuOpen(false)}
                    >
                      <LogoMenuButton
                        icon={<Eye className="h-4 w-4" />}
                        onClick={showWhatsAppProfilePicture}
                      >
                        Mostrar foto
                      </LogoMenuButton>
                      <LogoMenuButton
                        icon={<Camera className="h-4 w-4" />}
                        onClick={() => {
                          setLogoMenuOpen(false);
                          setCameraOpen(true);
                        }}
                      >
                        Tirar foto
                      </LogoMenuButton>
                      <LogoMenuButton
                        icon={<Upload className="h-4 w-4" />}
                        onClick={() => fileInputRef.current?.click()}
                      >
                        Carregar foto
                      </LogoMenuButton>
                      <div className="my-1 border-t border-border" />
                      <LogoMenuButton
                        className="trash-action"
                        icon={<Trash2 className="h-3.5 w-3.5" />}
                        onClick={async () => {
                          if (!connection) return;
                          try {
                            applyConnectionUpdate(
                              await connectionsApi.removeProfilePicture(connection.id),
                            );
                            toast.success("Foto removida do perfil do WhatsApp.");
                          } catch (error) {
                            toast.error((error as Error).message);
                          } finally {
                            setLogoMenuOpen(false);
                          }
                        }}
                      >
                        Remover foto
                      </LogoMenuButton>
                    </FloatingLogoMenu>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(event) => {
                        void handleLogoFile(event.target.files?.[0]);
                        event.currentTarget.value = "";
                      }}
                    />
                  </div>

                  <div className="space-y-3">
                    <div className="grid grid-cols-[minmax(7rem,1fr)_8.5rem] gap-3 sm:grid-cols-2 sm:gap-3 lg:grid-cols-[minmax(0,1fr)_9.75rem]">
                      <div className="min-w-0">
                        <Field label="Nome *">
                          <Input
                            value={form.name}
                            onChange={(event) => setForm({ ...form, name: event.target.value })}
                            aria-invalid={duplicateName}
                            className={
                              duplicateName
                                ? "border-destructive focus:border-destructive"
                                : undefined
                            }
                          />
                          {duplicateName && (
                            <p className="mt-1 text-xs text-destructive" role="alert">
                              Já existe uma instância com este nome.
                            </p>
                          )}
                        </Field>
                      </div>
                      <div className="min-w-0">
                        <Field label="Cor">
                          <div className="flex min-h-10 items-center gap-1.5 rounded-lg border border-border bg-surface-1 px-2 py-1.5 transition focus-within:border-primary max-sm:gap-1 max-sm:px-1.5 max-sm:py-0">
                            <input
                              type="color"
                              value={completeHexColor(form.color, "#22c55e")}
                              onChange={(event) =>
                                setForm({
                                  ...form,
                                  color: normalizeHexColor(event.target.value, "#22c55e"),
                                })
                              }
                              className="h-7 w-8 shrink-0 cursor-pointer rounded border border-border bg-transparent p-0 max-sm:h-6 max-sm:w-9"
                            />
                            <input
                              type="text"
                              value={form.color || ""}
                              onChange={(event) =>
                                setForm({
                                  ...form,
                                  color: normalizeHexColor(event.target.value, "#22c55e"),
                                })
                              }
                              placeholder={completeHexColor("#22c55e")}
                              maxLength={7}
                              className="min-w-0 flex-1 border-0 bg-transparent font-mono text-sm uppercase outline-none ring-0 focus:border-0 focus:outline-none focus:ring-0 max-sm:p-0"
                            />
                          </div>
                        </Field>
                      </div>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <div className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                          <label htmlFor="instance-ai-agent">Agente de IA</label>
                          <InfoTooltip label="agente de IA">
                            Será preenchido pelos agentes cadastrados no módulo de IA.
                          </InfoTooltip>
                        </div>
                        <Select
                          id="instance-ai-agent"
                          value={aiAgentId}
                          onChange={(event) => setAiAgentId(event.target.value)}
                        >
                          <option value="">- Selecione um agente -</option>
                        </Select>
                      </div>
                      <Field label="Time Zone">
                        <TimezoneSelect value={timezone} onChange={setTimezone} />
                      </Field>
                    </div>
                  </div>
                </div>
                <div className={SHOW_INSTANCE_SERVICE_CONTROLS ? "space-y-3" : "hidden"}>
                  <ImportOption
                    label="Ativar Atendimento"
                    checked={serviceEnabled}
                    onCheckedChange={setServiceEnabled}
                    disabled={busy}
                  />
                  <InstanceInfoNotice
                    label="ativar atendimento"
                    tooltip="Pausa o envio e recebimento de mensagens da instância, mantendo o WhatsApp conectado."
                  >
                    <p className="font-semibold">
                      Pausa o envio e recebimento de mensagens da instância, mantendo o WhatsApp
                      conectado.
                    </p>
                  </InstanceInfoNotice>
                </div>
                <section
                  className={
                    SHOW_INSTANCE_SERVICE_CONTROLS
                      ? "space-y-3 border-t border-border pt-5"
                      : "hidden"
                  }
                  aria-label="Importar mensagens"
                >
                  <h3 className="text-base font-semibold text-foreground">Importar Mensagens</h3>
                  <div className="space-y-3 sm:grid sm:grid-cols-[minmax(0,1fr)_minmax(14rem,1fr)] sm:items-end sm:gap-3 sm:space-y-0">
                    {(() => {
                      const job = importJobs.find((item) => item.kind === "DIRECT");
                      return (
                        <>
                          <div className="sm:flex sm:h-11 sm:items-center">
                            <ImportOption
                              label="Importar histórico de mensagens"
                              checked={connection?.importHistoryEnabled === true}
                              onCheckedChange={() => undefined}
                              disabled
                            />
                          </div>
                          {connection?.importHistoryEnabled === true && (
                            <ImportDate
                              label="Dt. início p/ importação"
                              value={connection.importHistoryStartDate ?? ""}
                              onChange={() => undefined}
                              disabled
                            />
                          )}
                          <div className="rounded-lg border border-border bg-background px-3 py-2 text-xs sm:col-span-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-medium text-foreground">
                                Histórico de mensagens
                              </span>
                              <ImportStatusBadge job={job} />
                            </div>
                            {job && (
                              <p className="mt-1 text-muted-foreground">
                                {job.chatsProcessed} conversa(s) · {job.messagesImported}{" "}
                                mensagem(ns) importada(s)
                              </p>
                            )}
                            {job?.error && <p className="mt-1 text-destructive">{job.error}</p>}
                            {job &&
                              (job.status === "FAILED" || job.status === "PARTIAL_FAILED") && (
                                <div className="mt-2 flex justify-end">
                                  <Button
                                    type="button"
                                    variant="secondary"
                                    size="sm"
                                    disabled={retryImport.isPending}
                                    onClick={() => retryImport.mutate("DIRECT")}
                                  >
                                    Tentar novamente
                                  </Button>
                                </div>
                              )}
                          </div>
                        </>
                      );
                    })()}
                  </div>
                </section>
              </div>
            )}

            {tab === "greeting" && (
              <div className="space-y-3">
                <ImportOption
                  label="Ativar mensagem de saudação"
                  checked={form.welcomeEnabled}
                  onCheckedChange={(checked) => {
                    setForm({ ...form, welcomeEnabled: checked });
                    setShowWelcomeValidation(false);
                  }}
                />
                <Field
                  label={
                    form.welcomeEnabled
                      ? "Mensagem para novo contato *"
                      : "Mensagem para novo contato"
                  }
                  error={
                    showWelcomeValidation && form.welcomeEnabled && !form.welcomeNewMessage?.trim()
                      ? "Preencha a mensagem para novo contato."
                      : undefined
                  }
                >
                  <GreetingMessageEditor
                    value={form.welcomeNewMessage ?? ""}
                    attachment={form.welcomeNewAttachment}
                    showEmoji
                    attachmentLayout="segmented"
                    variables={mergeMessageVariables(
                      CONNECTION_MESSAGE_VARIABLES,
                      contactCustomFields,
                    )}
                    disabled={readOnly || !form.welcomeEnabled}
                    invalid={
                      showWelcomeValidation &&
                      form.welcomeEnabled &&
                      !form.welcomeNewMessage?.trim()
                    }
                    placeholder={NEW_CONTACT_MESSAGE_PLACEHOLDER}
                    onSubmit={save}
                    onChange={(welcomeNewMessage, welcomeNewAttachment) =>
                      setForm({ ...form, welcomeNewMessage, welcomeNewAttachment })
                    }
                  />
                </Field>
                <Field
                  label={
                    form.welcomeEnabled
                      ? "Mensagem para contato existente *"
                      : "Mensagem para contato existente"
                  }
                  error={
                    showWelcomeValidation &&
                    form.welcomeEnabled &&
                    !form.welcomeExistingMessage?.trim()
                      ? "Preencha a mensagem para contato existente."
                      : undefined
                  }
                >
                  <GreetingMessageEditor
                    value={form.welcomeExistingMessage ?? ""}
                    attachment={form.welcomeExistingAttachment}
                    showEmoji
                    attachmentLayout="segmented"
                    variables={mergeMessageVariables(
                      CONNECTION_MESSAGE_VARIABLES,
                      contactCustomFields,
                    )}
                    disabled={readOnly || !form.welcomeEnabled}
                    invalid={
                      showWelcomeValidation &&
                      form.welcomeEnabled &&
                      !form.welcomeExistingMessage?.trim()
                    }
                    placeholder={EXISTING_CONTACT_MESSAGE_PLACEHOLDER}
                    onSubmit={save}
                    onChange={(welcomeExistingMessage, welcomeExistingAttachment) =>
                      setForm({ ...form, welcomeExistingMessage, welcomeExistingAttachment })
                    }
                  />
                </Field>
              </div>
            )}

            {tab === "absence" && (
              <div className="space-y-3">
                <ImportOption
                  label="Ativar mensagem de ausência"
                  checked={absenceEnabled}
                  onCheckedChange={(checked) => {
                    setAbsenceEnabled(checked);
                    setShowAbsenceValidation(false);
                    if (checked) {
                      setServiceHours((current) =>
                        current.map((row) => ({
                          ...row,
                          periods: row.periods.length ? row.periods : [createServiceHoursPeriod()],
                        })),
                      );
                      setAbsenceActivation((current) => current + 1);
                    }
                  }}
                />
                <Field
                  label={absenceEnabled ? "Mensagem de Ausência *" : "Mensagem de Ausência"}
                  error={
                    showAbsenceValidation && absenceEnabled && !absenceMessage.trim()
                      ? "Preencha a mensagem de ausência."
                      : undefined
                  }
                >
                  <GreetingMessageEditor
                    value={absenceMessage}
                    attachment={absenceAttachment}
                    showEmoji
                    attachmentLayout="segmented"
                    variables={mergeMessageVariables(
                      CONNECTION_MESSAGE_VARIABLES,
                      contactCustomFields,
                    )}
                    disabled={readOnly || !absenceEnabled}
                    invalid={showAbsenceValidation && absenceEnabled && !absenceMessage.trim()}
                    placeholder={ABSENCE_MESSAGE_PLACEHOLDER}
                    onChange={(value, attachment) => {
                      setAbsenceMessage(value);
                      setAbsenceAttachment(attachment);
                      setShowAbsenceValidation(false);
                    }}
                  />
                </Field>
                <ServiceHoursTable
                  rows={serviceHours}
                  onChange={setServiceHours}
                  enabled={absenceEnabled}
                  focusStartSignal={absenceActivation}
                />
              </div>
            )}
          </fieldset>
        </div>
      </Modal>
      {photoCrop.dialog}
      <CameraCaptureModal
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onCapture={(dataUrl) => {
          photoCrop.choose(dataUrl);
          setCameraOpen(false);
        }}
      />
      <LogoPreviewModal
        open={logoPreviewOpen}
        title={form.name ? `Logo de ${form.name}` : "Logo da Instância"}
        src={logoPreview}
        onClose={() => setLogoPreviewOpen(false)}
      />
    </>
  );
}

function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      className={`min-w-0 border-b px-2 py-2 text-center leading-tight transition sm:shrink-0 sm:px-3 sm:py-3 sm:text-left sm:leading-normal ${
        active
          ? "border-primary text-primary"
          : "border-transparent text-muted-foreground hover:text-foreground"
      }`}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function LogoMenuButton({
  icon,
  onClick,
  children,
  className = "",
}: {
  icon: React.ReactNode;
  onClick: () => void;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      className={
        "flex w-full items-center gap-3 px-4 py-2 text-left text-foreground transition hover:bg-surface-1 " +
        className
      }
      onClick={onClick}
    >
      <span className="text-muted-foreground">{icon}</span>
      {children}
    </button>
  );
}

function FloatingLogoMenu({
  open,
  anchorRef,
  onClose,
  children,
}: {
  open: boolean;
  anchorRef: React.RefObject<HTMLElement | null>;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const menuRef = React.useRef<HTMLDivElement | null>(null);
  const [position, setPosition] = React.useState({ top: 0, left: 0 });

  React.useEffect(() => {
    if (!open) return;
    const updatePosition = () => {
      const anchor = anchorRef.current;
      if (!anchor) return;
      const rect = anchor.getBoundingClientRect();
      setPosition({
        top: Math.min(window.innerHeight - 220, rect.bottom + 8),
        left: Math.max(12, Math.min(window.innerWidth - 204, rect.left)),
      });
    };

    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [anchorRef, open]);

  React.useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (menuRef.current?.contains(target) || anchorRef.current?.contains(target)) return;
      onClose();
    };

    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [anchorRef, onClose, open]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      ref={menuRef}
      className="fixed z-[260] w-48 rounded-lg border border-border bg-card py-2 text-sm shadow-xl"
      style={{ top: position.top, left: position.left }}
    >
      {children}
    </div>,
    document.body,
  );
}

function CameraCaptureModal({
  open,
  onClose,
  onCapture,
}: {
  open: boolean;
  onClose: () => void;
  onCapture: (dataUrl: string) => void;
}) {
  const videoRef = React.useRef<HTMLVideoElement | null>(null);
  const streamRef = React.useRef<MediaStream | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    setError(null);

    const stopCamera = () => {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    };

    navigator.mediaDevices
      ?.getUserMedia({ video: { facingMode: "environment" }, audio: false })
      .then((stream) => {
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      })
      .catch(() => {
        setError("Não foi possível acessar a câmera neste dispositivo.");
      });

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [open]);

  const capture = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) {
      setError("A câmera ainda não está pronta.");
      return;
    }
    const maxSize = 2048;
    const ratio = Math.min(1, maxSize / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(video.videoWidth * ratio));
    canvas.height = Math.max(1, Math.round(video.videoHeight * ratio));
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      setError("Não foi possível capturar a imagem.");
      return;
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    onCapture(canvas.toDataURL("image/jpeg", 0.82));
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Tirar Foto"
      size="md"
      className="lg:max-w-[40.25rem]"
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" size="sm" onClick={capture} disabled={!!error}>
            Capturar
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {error ? (
          <div className="rounded-lg border border-border bg-surface-1 p-6 text-center text-sm text-muted-foreground">
            {error}
          </div>
        ) : (
          <video
            ref={videoRef}
            playsInline
            muted
            className="aspect-video w-full rounded-lg border border-border bg-black object-cover"
          />
        )}
      </div>
    </Modal>
  );
}

function LogoPreviewModal({
  open,
  title,
  src,
  onClose,
}: {
  open: boolean;
  title: string;
  src?: string | null;
  onClose: () => void;
}) {
  return (
    <Modal open={open && !!src} onClose={onClose} title={title} size="md">
      <div className="flex justify-center">
        {src && (
          <img
            src={src}
            alt={title}
            className="max-h-[70vh] w-full max-w-sm rounded-xl border border-border object-contain"
          />
        )}
      </div>
    </Modal>
  );
}

function VariableDictionary({ customFields }: { customFields: ApiContactCustomField[] }) {
  const variables = React.useMemo(
    () => mergeMessageVariables(CONNECTION_MESSAGE_VARIABLES, customFields),
    [customFields],
  );

  return (
    <div className="overflow-hidden rounded-lg border border-border bg-surface-1">
      <p className="border-b border-border px-3 py-2 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
        Variáveis Disponíveis
      </p>
      <div className="divide-y divide-border">
        {variables.map(({ token, description }) => (
          <div
            key={token}
            className="grid gap-2 px-3 py-2 text-xs md:grid-cols-[13rem_minmax(0,1fr)] md:items-center md:gap-3"
          >
            <VariableTokenButton token={token} />
            <span className="min-w-0 text-muted-foreground">{description}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function CopyPlaceholderButton({ value }: { value: string }) {
  const copyPlaceholder = () => {
    const copyFallback = () => {
      const textarea = document.createElement("textarea");
      textarea.value = value;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      textarea.remove();
      toast.success("Mensagem padrão copiada.");
    };

    if (!navigator.clipboard?.writeText) {
      copyFallback();
      return;
    }

    void navigator.clipboard
      .writeText(value)
      .then(() => toast.success("Mensagem padrão copiada."))
      .catch(copyFallback);
  };

  return (
    <div className="flex justify-end">
      <Button type="button" variant="ghost" size="sm" onClick={copyPlaceholder}>
        <Copy className="h-3.5 w-3.5" /> Copiar mensagem padrão
      </Button>
    </div>
  );
}

function VariableTokenButton({ token }: { token: string }) {
  const tokenRef = React.useRef<HTMLSpanElement>(null);

  const selectToken = () => {
    const element = tokenRef.current;
    if (!element) return;
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(element);
    selection?.removeAllRanges();
    selection?.addRange(range);
  };

  const copyToken = () => {
    selectToken();
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(token).then(() => toast.success("Variável copiada."));
      return;
    }
    document.execCommand("copy");
    toast.success("Variável copiada.");
  };

  return (
    <button
      type="button"
      className="w-fit max-w-full whitespace-nowrap rounded-md border border-border bg-card px-2 py-1 font-mono transition hover:border-primary hover:bg-primary/10 hover:text-primary focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
      onClick={selectToken}
      onDoubleClick={copyToken}
      title="Clique para selecionar. Duplo clique para copiar."
      aria-label={`Selecionar variável ${token}`}
    >
      <span ref={tokenRef} className="select-text">
        {token}
      </span>
    </button>
  );
}

export function ServiceHoursTable({
  rows,
  onChange,
  enabled,
  focusStartSignal,
}: {
  rows: ServiceHoursRow[];
  onChange: (rows: ServiceHoursRow[]) => void;
  enabled: boolean;
  focusStartSignal: number;
}) {
  const errorPrefix = React.useId();
  const [selectedRow, setSelectedRow] = React.useState<number | null>(null);
  const firstActiveStartRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (!enabled) {
      setSelectedRow(null);
    }
  }, [enabled]);

  React.useEffect(() => {
    if (!enabled || focusStartSignal === 0) return;
    const frame = requestAnimationFrame(() => {
      firstActiveStartRef.current?.focus({ preventScroll: true });
      firstActiveStartRef.current?.select();
      firstActiveStartRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
    return () => cancelAnimationFrame(frame);
  }, [enabled, focusStartSignal]);

  const updateRow = (index: number, patch: Partial<ServiceHoursRow>) => {
    onChange(rows.map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row)));
  };

  const updatePeriod = (rowIndex: number, periodId: string, patch: Partial<ServiceHoursPeriod>) => {
    updateRow(rowIndex, {
      periods: rows[rowIndex].periods.map((period) =>
        period.id === periodId ? { ...period, ...patch } : period,
      ),
    });
  };

  const addPeriod = (rowIndex: number) => {
    const periods = rows[rowIndex].periods;
    const previous = periods[periods.length - 1];
    updateRow(rowIndex, {
      periods: [...periods, createServiceHoursPeriod(previous?.end || "", "")],
    });
  };

  const removePeriod = (rowIndex: number, periodId: string) => {
    const periods = rows[rowIndex].periods.filter((period) => period.id !== periodId);
    updateRow(rowIndex, {
      periods: periods.length ? periods : [createServiceHoursPeriod()],
    });
  };

  const copyToAll = (sourceIndex: number) => {
    const source = rows[sourceIndex];
    onChange(
      rows.map((row, index) =>
        index !== sourceIndex && row.active
          ? {
              ...row,
              periods: source.periods.map((period) =>
                createServiceHoursPeriod(period.start, period.end),
              ),
            }
          : row,
      ),
    );
  };

  const timeInputOrder = (rowIndex: number, periodIndex: number, fieldOffset: 0 | 1) =>
    rows.slice(0, rowIndex).reduce((total, row) => total + row.periods.length * 2, 0) +
    periodIndex * 2 +
    fieldOffset;

  const handleTimeInputTab = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Tab" || event.altKey || event.ctrlKey || event.metaKey) return;
    const table = event.currentTarget.closest("table");
    if (!table) return;
    const inputs = Array.from(
      table.querySelectorAll<HTMLInputElement>("input[data-service-hour-order]:not(:disabled)"),
    ).sort(
      (left, right) =>
        Number(left.dataset.serviceHourOrder) - Number(right.dataset.serviceHourOrder),
    );
    const currentIndex = inputs.indexOf(event.currentTarget);
    const target = inputs[currentIndex + (event.shiftKey ? -1 : 1)];
    if (!target) return;
    event.preventDefault();
    target.focus();
    target.select();
  };

  return (
    <div className="space-y-2">
      <p className="text-xs font-medium text-muted-foreground">Horário de Atendimento</p>
      <div className="overflow-hidden rounded-lg border border-border sm:overflow-x-auto">
        <DataTable className="w-full table-fixed border-collapse text-sm">
          <colgroup>
            <col className="w-[18%] sm:w-[30%]" />
            <col className="w-[calc(41%_-_66px)] sm:w-[20%]" />
            <col className="w-[calc(41%_-_66px)] sm:w-[20%]" />
            <col className="w-[132px] sm:w-[30%]" />
          </colgroup>
          <DataTableHead className="bg-surface-1 text-[10px] uppercase tracking-[0.08em] text-muted-foreground sm:text-[11px] sm:tracking-widest">
            <DataTableRow>
              <DataTableHeaderCell className="px-1 py-2 text-left font-semibold sm:px-3 sm:py-3">
                <span className="sm:hidden">Dia</span>
                <span className="hidden sm:inline">Dia da semana</span>
              </DataTableHeaderCell>
              <DataTableHeaderCell className="!px-0 py-2 text-center font-semibold sm:!px-2 sm:py-3">
                Início
              </DataTableHeaderCell>
              <DataTableHeaderCell className="!px-0 py-2 text-center font-semibold sm:!px-2 sm:py-3">
                Fim
              </DataTableHeaderCell>
              <DataTableHeaderCell
                className="!pl-0 !pr-2 py-2 text-center sm:!px-2 sm:py-3"
                aria-label="Ações"
              />
            </DataTableRow>
          </DataTableHead>
          <DataTableBody>
            {rows.map((row, index) => {
              const errors = enabled
                ? row.periods.map((period) =>
                    serviceHoursError([
                      {
                        day: row.day,
                        active: row.active,
                        periods: [
                          {
                            start: formatServiceHourDraft(period.start),
                            end: formatServiceHourDraft(period.end),
                          },
                        ],
                      },
                    ]),
                  )
                : [];
              const dayError = errors.find(Boolean) ?? "";
              const dayErrorId = `${errorPrefix}-${index}`;
              const dayBorder = index < rows.length - 1 ? "border-b border-border" : "";
              return (
                <React.Fragment key={row.day}>
                  <DataTableRow
                    className={`transition hover:bg-surface-1/60 ${dayError ? "" : dayBorder}`}
                  >
                    <DataTableCell className="py-3 pl-1 pr-0.5 align-top text-xs sm:px-3 sm:text-sm">
                      <div className="flex items-center gap-1 sm:gap-2">
                        <input
                          type="checkbox"
                          checked={row.active}
                          onChange={(event) => {
                            setSelectedRow(index);
                            updateRow(index, { active: event.target.checked });
                          }}
                          disabled={!enabled}
                          className="h-4 w-4 shrink-0 accent-primary"
                          aria-label={`Ativar atendimento em ${row.day}`}
                        />
                        <p aria-label={row.day}>
                          <span aria-hidden="true" className="sm:hidden">
                            {row.day.slice(0, 3)}
                          </span>
                          <span aria-hidden="true" className="hidden sm:inline">
                            {row.day}
                          </span>
                        </p>
                      </div>
                    </DataTableCell>
                    <DataTableCell className="!px-0 py-2 align-top text-center sm:!px-2">
                      <div className="flex flex-col gap-2">
                        {row.periods.map((period, periodIndex) => {
                          const error = errors[periodIndex];
                          return (
                            <Input
                              key={period.id}
                              ref={
                                index === rows.findIndex((item) => item.active) && periodIndex === 0
                                  ? firstActiveStartRef
                                  : undefined
                              }
                              aria-label={
                                periodIndex === 0
                                  ? `Início de ${row.day}`
                                  : `Início do período ${periodIndex + 1} de ${row.day}`
                              }
                              aria-invalid={!!error}
                              aria-describedby={error ? dayErrorId : undefined}
                              type="text"
                              inputMode="numeric"
                              data-service-hour-order={timeInputOrder(index, periodIndex, 0)}
                              value={period.start}
                              placeholder="00:00"
                              disabled={!enabled || !row.active}
                              onFocus={() => setSelectedRow(index)}
                              onKeyDown={handleTimeInputTab}
                              onChange={(event) =>
                                updatePeriod(index, period.id, {
                                  start: sanitizeServiceHourDraft(event.target.value),
                                })
                              }
                              onBlur={(event) =>
                                updatePeriod(index, period.id, {
                                  start: formatServiceHourDraft(event.target.value),
                                })
                              }
                              className={`!h-9 !min-h-9 mx-auto !w-4/5 sm:!w-full min-w-0 px-1 !text-[13px] text-center sm:px-3 sm:!text-sm ${error ? "!border-destructive" : ""}`}
                            />
                          );
                        })}
                      </div>
                    </DataTableCell>
                    <DataTableCell className="!px-0 py-2 align-top text-center sm:!px-2">
                      <div className="flex flex-col gap-2">
                        {row.periods.map((period, periodIndex) => {
                          const error = errors[periodIndex];
                          return (
                            <Input
                              key={period.id}
                              type="text"
                              inputMode="numeric"
                              data-service-hour-order={timeInputOrder(index, periodIndex, 1)}
                              aria-label={
                                periodIndex === 0
                                  ? `Fim de ${row.day}`
                                  : `Fim do período ${periodIndex + 1} de ${row.day}`
                              }
                              aria-invalid={!!error}
                              aria-describedby={error ? dayErrorId : undefined}
                              value={period.end}
                              placeholder="00:00"
                              disabled={!enabled || !row.active}
                              onFocus={() => setSelectedRow(index)}
                              onKeyDown={handleTimeInputTab}
                              onChange={(event) =>
                                updatePeriod(index, period.id, {
                                  end: sanitizeServiceHourDraft(event.target.value),
                                })
                              }
                              onBlur={(event) =>
                                updatePeriod(index, period.id, {
                                  end: formatServiceHourDraft(event.target.value),
                                })
                              }
                              className={`!h-9 !min-h-9 mx-auto !w-4/5 sm:!w-full min-w-0 px-1 !text-[13px] text-center sm:px-3 sm:!text-sm ${error ? "!border-destructive" : ""}`}
                            />
                          );
                        })}
                      </div>
                    </DataTableCell>
                    <DataTableCell className="!pl-0 !pr-2 py-2 align-top text-center sm:!px-2">
                      <div className="flex flex-col gap-2">
                        {row.periods.map((period, periodIndex) => (
                          <div
                            key={period.id}
                            data-record-actions
                            className="flex h-9 items-center justify-center gap-1"
                          >
                            <RecordActionGroup>
                              {enabled && selectedRow === index && row.active && (
                                <>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => removePeriod(index, period.id)}
                                    title="Excluir horário"
                                    aria-label={`Excluir período ${periodIndex + 1} de ${row.day}`}
                                    className="record-action-button trash-action"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </Button>
                                  {periodIndex === 0 && (
                                    <>
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        onClick={() => copyToAll(index)}
                                        className="record-action-button duplicate-action-button"
                                        title="Copiar para todos"
                                        aria-label={`Copiar horários de ${row.day} para todos os dias ativos`}
                                      >
                                        <Copy className="h-3.5 w-3.5" />
                                      </Button>
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        onClick={() => addPeriod(index)}
                                        title="Incluir novo horário"
                                        aria-label={`Incluir horário em ${row.day}`}
                                        className="record-action-button new-hour-action group"
                                      >
                                        <Plus className="h-3.5 w-3.5 transition-colors" />
                                      </Button>
                                    </>
                                  )}
                                </>
                              )}
                            </RecordActionGroup>
                          </div>
                        ))}
                      </div>
                    </DataTableCell>
                  </DataTableRow>
                  {dayError && (
                    <DataTableRow className={dayBorder}>
                      <DataTableCell className="p-0" aria-hidden="true" />
                      <DataTableCell colSpan={3} className="px-2 pb-2 pt-0">
                        <p
                          id={dayErrorId}
                          role="alert"
                          className="block w-full whitespace-normal text-[11px] leading-tight text-destructive sm:text-xs"
                        >
                          {dayError}
                        </p>
                      </DataTableCell>
                    </DataTableRow>
                  )}
                </React.Fragment>
              );
            })}
          </DataTableBody>
        </DataTable>
      </div>
    </div>
  );
}

function EntityFormLog({
  show,
  createdAt,
  updatedAt,
}: {
  show: boolean;
  createdAt?: string | null;
  updatedAt?: string | null;
}) {
  if (!show) return <span aria-hidden="true" />;
  return (
    <div className="min-w-0 text-left text-[11px] leading-4 text-muted-foreground sm:text-xs sm:leading-5">
      <div className="truncate">
        <span className="font-semibold text-foreground">Criado:</span> {formatDateTime(createdAt)}
      </div>
      <div className="truncate">
        <span className="font-semibold text-foreground">Editado:</span> {formatDateTime(updatedAt)}
      </div>
    </div>
  );
}

function QrModal({
  qr,
  onClose,
}: {
  qr: {
    connectionId: string;
    name: string;
    value: string | null;
    status?: string;
    errorCode?: string | null;
    expectedOwnerPhone?: string | null;
  } | null;
  onClose: () => void;
}) {
  return (
    <Modal
      open={!!qr}
      onClose={onClose}
      title={qr ? `QR Code - ${qr.name}` : "QR"}
      size="sm"
      className="sm:max-w-[30.125rem]"
    >
      {qr?.value ? (
        <div className="flex justify-center py-2">
          <img
            src={qr.value}
            alt="QR Code WhatsApp"
            className="h-auto w-[20rem] max-w-full rounded-md border border-border sm:w-[27rem]"
          />
        </div>
      ) : (
        <div className="flex flex-col items-center gap-3 p-8 text-center text-sm text-muted-foreground">
          {qr?.status !== "error" ? (
            <RefreshCw className="h-6 w-6 animate-spin text-blue-600" aria-hidden="true" />
          ) : (
            <AlertTriangle className="h-6 w-6 text-destructive" aria-hidden="true" />
          )}
          {qr?.errorCode === "OWNER_PHONE_MISMATCH"
            ? `Este número foi recusado. Conecte o número original${qr.expectedOwnerPhone ? ` ${qr.expectedOwnerPhone}` : ""}.`
            : qr?.status === "error"
              ? "Não foi possível gerar o QR Code. Feche esta janela e tente novamente."
              : "Gerando um novo QR Code. A instância e todo o histórico estão preservados."}
        </div>
      )}
    </Modal>
  );
}

function RemoveConnectionModal({
  connection,
  busy,
  onClose,
  onConfirm,
}: {
  connection: ApiMessagingConnection | null;
  busy: boolean;
  onClose: () => void;
  onConfirm: (connection: ApiMessagingConnection) => void;
}) {
  const [confirmation, setConfirmation] = React.useState("");
  React.useEffect(() => {
    setConfirmation("");
  }, [connection]);
  return (
    <Modal
      open={!!connection}
      onClose={onClose}
      title="Remover Instância?"
      initialFocus="[data-remove-confirmation]"
      footer={
        <>
          <Button
            variant="ghost"
            size="sm"
            className="h-8 rounded-lg sm:min-w-20"
            onClick={onClose}
            disabled={busy}
          >
            Cancelar
          </Button>
          <Button
            variant="destructive"
            size="sm"
            className="h-8 rounded-lg sm:min-w-20 focus:ring-2 focus:ring-blue-400 focus:ring-offset-2 focus:ring-offset-card"
            data-confirm-action
            data-delete-confirm
            onClick={() => connection && onConfirm(connection)}
            disabled={busy || confirmation !== "REMOVER"}
          >
            <Trash2 className="h-3.5 w-3.5" /> Excluir permanentemente
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <ConfirmationWarning framed>
          <div className="min-w-0">
            <p className="font-medium">
              Instância: <strong className="font-semibold">"{connection?.name}"</strong>
            </p>
            <p className="mt-1 text-foreground">
              A instância, conversas, mensagens, mídias, análises de IA, campanhas, destinatários,
              notificações, agendamentos e importações vinculadas serão excluídos permanentemente.
              Contatos, departamentos e chamados serão preservados sem vínculo com a instância. Esta
              ação não pode ser desfeita.
            </p>
          </div>
        </ConfirmationWarning>
        <div className="space-y-2">
          <Field label={'Digite "REMOVER" para confirmar'}>
            <Input
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value.toUpperCase())}
              autoComplete="off"
              disabled={busy}
              placeholder="REMOVER"
              aria-label='Digite "REMOVER" para confirmar'
              data-remove-confirmation
            />
          </Field>
        </div>
      </div>
    </Modal>
  );
}

function statusIcon(status: ApiMessagingConnection["status"]) {
  if (status === "connected") return <Wifi className="h-3 w-3" />;
  if (status === "connecting") return <QrCode className="h-3 w-3" />;
  if (status === "error") return <AlertTriangle className="h-3 w-3" />;
  if (status === "removed") return <Trash2 className="h-3 w-3" />;
  return <WifiOff className="h-3 w-3" />;
}

function InstanceLogo({ connection }: { connection: ApiMessagingConnection }) {
  const [imageFailed, setImageFailed] = React.useState(false);
  React.useEffect(() => setImageFailed(false), [connection.logoUrl]);

  if (!connection.logoUrl || imageFailed) {
    return (
      <span className="relative block h-10 w-10 shrink-0">
        <Avatar
          name={connection.name || "Instância"}
          size={40}
          className="rounded-lg border border-border"
        />
        <span
          aria-hidden="true"
          className="absolute -bottom-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full border border-white bg-emerald-50 text-emerald-600 shadow-sm"
        >
          <SiWhatsapp className="h-3 w-3" />
        </span>
      </span>
    );
  }

  return (
    <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-surface-1 text-xs font-semibold text-muted-foreground">
      <img
        src={connection.logoUrl}
        alt={`Foto de perfil do WhatsApp de ${connection.name}`}
        className="h-full w-full object-cover"
        onError={() => setImageFailed(true)}
      />
    </span>
  );
}

function statusLabel(status: ApiMessagingConnection["status"]) {
  const labels = {
    connected: "Conectada",
    connecting: "Conectando",
    disconnected: "Desconectada",
    error: "Erro",
    removed: "Removida",
  } as const;
  return labels[status];
}

function formatCreatedAt(value: string) {
  const date = new Date(value);
  const day = date.toLocaleDateString("pt-BR");
  const time = date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  return `${day} ${time}`;
}

function formatDateTime(value?: string | null) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }).replace(",", "");
}

function providerLabel(provider: ApiMessagingConnection["providerType"]) {
  const labels = {
    development: "Development",
    evolution: "WhatsApp",
    meta_cloud: "Meta Cloud API",
  } as const;
  return labels[provider];
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");
}

function normalizeHexColor(value?: string | null, _fallback = "#22c55e") {
  const digits = String(value ?? "")
    .replace(/[^0-9a-fA-F]/g, "")
    .slice(0, 6);
  return `#${digits.toUpperCase()}`;
}

function completeHexColor(value?: string | null, fallback = "#22c55e") {
  const normalized = normalizeHexColor(value);
  return normalized.length === 7 ? normalized : normalizeHexColor(fallback);
}

function ConnectionMigrationModal({
  source,
  items,
  canDeleteSource,
  onClose,
  onMigrated,
}: {
  source: ApiMessagingConnection | null;
  items: ApiMessagingConnection[];
  canDeleteSource: boolean;
  onClose: () => void;
  onMigrated: () => void;
}) {
  const [destination, setDestination] = React.useState("");
  const [preview, setPreview] = React.useState<ConnectionMigrationPreview | null>(null);
  const [deleteSource, setDeleteSource] = React.useState(false);
  const [deleteConfirmation, setDeleteConfirmation] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const request = React.useRef(0);
  React.useEffect(() => {
    request.current++;
    setDestination("");
    setPreview(null);
    setDeleteSource(false);
    setDeleteConfirmation("");
    setError("");
    setBusy(false);
  }, [source?.id]);
  const labels: Record<string, string> = {
    conversations: "Conversas",
    messages: "Mensagens",
    departments: "Departamentos",
    contacts: "Contatos",
    accessProfiles: "Perfis de acesso",
    campaigns: "Campanhas",
    schedules: "Agendamentos legados",
    tasks: "Agendamentos",
  };
  async function run(apply: boolean) {
    if (!source || !destination) return;
    const current = ++request.current;
    const guard = captureUnifiedSessionRequestGuard();
    setBusy(true);
    setError("");
    try {
      if (apply && preview) {
        const result = await connectionsApi.migrate(source.id, preview.token, { deleteSource });
        guard();
        if (current === request.current) {
          if (result.sourceDeleted === true)
            toast.success(
              "Histórico migrado e instância de origem excluída. Nenhuma mensagem foi reenviada.",
            );
          else if (deleteSource)
            toast.error(
              `Histórico migrado. A origem permaneceu: ${result.sourceDeletionError ?? "a exclusão não foi confirmada."}`,
            );
          else toast.success("Histórico e vínculos migrados. Nenhuma mensagem foi reenviada.");
          onMigrated();
        }
      } else {
        const result = await connectionsApi.previewMigration(source.id, destination);
        guard();
        if (current === request.current) setPreview(result);
      }
    } catch (error) {
      if (current === request.current) {
        setError((error as Error).message);
        setPreview(null);
      }
    } finally {
      if (current === request.current) setBusy(false);
    }
  }
  return (
    <Modal
      open={!!source}
      onClose={() => {
        if (!busy) {
          request.current++;
          onClose();
        }
      }}
      title="Migrar histórico e vínculos"
      size="lg"
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={onClose}>
            Cancelar
          </Button>
          {preview ? (
            <Button
              variant="primary"
              disabled={
                busy ||
                preview.blockedReasons.length > 0 ||
                (deleteSource && deleteConfirmation !== "REMOVER")
              }
              onClick={() => void run(true)}
            >
              {busy
                ? deleteSource
                  ? "Migrando e excluindo..."
                  : "Migrando..."
                : deleteSource
                  ? "Migrar e excluir origem"
                  : "Confirmar migração"}
            </Button>
          ) : (
            <Button
              variant="primary"
              disabled={busy || !destination}
              onClick={() => void run(false)}
            >
              {busy ? "Conferindo..." : "Conferir migração"}
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-sm">
          Origem: <strong>{source?.name}</strong>
        </p>
        <Field label="Instância de destino *">
          <Select
            value={destination}
            disabled={busy}
            onChange={(event) => {
              request.current++;
              setDestination(event.target.value);
              setPreview(null);
              setError("");
            }}
          >
            <option value="">Selecione</option>
            {items
              .filter(
                (item) =>
                  item.id !== source?.id &&
                  item.providerType === source?.providerType &&
                  item.status !== "removed",
              )
              .map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
          </Select>
        </Field>
        <div className="rounded-xl bg-blue-50 p-3 text-xs text-blue-600">
          As conversas e mensagens serão preservadas separadamente. Vínculos de departamentos,
          acessos e agendamentos serão transferidos. A origem ficará com o atendimento desativado.
          Não haverá reenvio de mensagens ao WhatsApp.
        </div>
        {canDeleteSource && (
          <div className="rounded-xl border border-border p-3">
            <label className="flex items-center justify-between gap-4 text-sm font-medium">
              <span>Excluir instância de origem após migração</span>
              <Switch
                checked={deleteSource}
                disabled={busy}
                aria-label="Excluir instância de origem após migração"
                onCheckedChange={(checked) => {
                  setDeleteSource(checked);
                  setDeleteConfirmation("");
                  setError("");
                }}
              />
            </label>
            {deleteSource && (
              <div className="mt-3 space-y-3">
                <p className="text-xs text-destructive">
                  A exclusão só será tentada depois da migração. Se ainda houver registros
                  vinculados ou a remoção no provedor falhar, a origem será mantida para proteger os
                  dados.
                </p>
                {preview && (
                  <Field label={'Digite "REMOVER" para confirmar a exclusão da origem'}>
                    <Input
                      value={deleteConfirmation}
                      disabled={busy}
                      autoComplete="off"
                      onChange={(event) => setDeleteConfirmation(event.target.value)}
                    />
                  </Field>
                )}
              </div>
            )}
          </div>
        )}
        {preview && (
          <>
            <dl className="grid grid-cols-2 gap-2 text-sm">
              {Object.entries(preview.counts).map(([key, count]) => (
                <div key={key} className="rounded-lg border border-border p-2">
                  <dt className="text-xs text-muted-foreground">{labels[key] ?? key}</dt>
                  <dd>{count}</dd>
                </div>
              ))}
            </dl>
            {preview.blockedReasons.length > 0 && (
              <div
                role="alert"
                className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
              >
                <ul className="list-disc pl-4">
                  {preview.blockedReasons.map((reason) => (
                    <li key={reason}>{reason}</li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
        {error && (
          <div
            role="alert"
            className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
          >
            {error}
          </div>
        )}
      </div>
    </Modal>
  );
}
