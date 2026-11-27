import { recordCountLabel } from "@/lib/record-count-label";
import * as React from "react";
import { redirect, createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Plus, Trash2, Workflow, Zap } from "lucide-react";
import { toast } from "sonner";
import { AppShell, PageContainer } from "@/components/app-shell";
import {
  Badge,
  Button,
  Card,
  Field,
  Input,
  SectionHeader,
  Select,
  Textarea,
} from "@/components/trixus-library";
import {
  automationApi,
  organizationApi,
  type ApiAutomationRule,
  type ApiDepartment,
} from "@/lib/trixus-api";
import { num } from "@/lib/format";
import { sortByOptionLabel } from "@/lib/sort-options";
import { usePresentedSession as useSession } from "@/lib/unified-session-runtime";
import { ComingSoonPage } from "@/components/coming-soon-page";
import { DeletionConfirmDialog } from "@/components/trixus-library";

// Stable empty snapshot while the authenticated session is loading.
const EMPTY_PERMISSIONS: string[] = [];

export const Route = createFileRoute("/chat/automacoes")({
  beforeLoad: ({ location }) => {
    throw redirect({ href: "/cadastros/automacoes" + location.searchStr, replace: true });
  },
  head: () => ({ meta: [{ title: "Trixus | App" }] }),
  component: Page,
});

const MODULE_AVAILABLE = false;

const automationQueryKey = ["trixus", "automations"] as const;
const departmentsQueryKey = ["trixus", "departments"] as const;

type AutomationActionInput = "BOT_REPLY" | "ASSIGN_DEPARTMENT" | "NOTIFY_TEAM";

const ACTION_LABEL: Record<ApiAutomationRule["actionType"], string> = {
  bot_reply: "Resposta do bot",
  assign_department: "Atribuir departamento",
  notify_team: "Notificar equipe",
};

export function Page() {
  if (!MODULE_AVAILABLE) {
    return (
      <ComingSoonPage
        title="Automações"
        description="O módulo de Automações está sendo preparado e estará disponível em breve."
        icon={<Workflow className="h-6 w-6" />}
      />
    );
  }

  return <AutomationsPage />;
}

function AutomationsPage() {
  const qc = useQueryClient();
  const permissions = useSession((state) => state.user?.permissions) ?? EMPTY_PERMISSIONS;
  const canCreate = permissions.includes("automations.create");
  const canUpdate = permissions.includes("automations.update");
  const canDelete = permissions.includes("automations.delete");
  const [creating, setCreating] = React.useState(false);
  const [deleting, setDeleting] = React.useState<ApiAutomationRule | null>(null);
  const { data, isLoading } = useQuery({
    queryKey: automationQueryKey,
    queryFn: () => automationApi.list({ pageSize: 100 }),
  });
  const { data: departments = [] } = useQuery({
    queryKey: departmentsQueryKey,
    queryFn: organizationApi.listDepartments,
  });
  const rules = React.useMemo(
    () => sortByOptionLabel(data?.items ?? [], (rule) => rule.name),
    [data?.items],
  );
  const refresh = () => qc.invalidateQueries({ queryKey: automationQueryKey });

  return (
    <AppShell>
      <PageContainer>
        <SectionHeader
          title="Automações"
          subtitle={recordCountLabel(rules.length)}
          actions={
            canCreate ? (
              <Button variant="primary" size="sm" onClick={() => setCreating(true)}>
                <Plus className="h-3.5 w-3.5" /> Nova automação
              </Button>
            ) : null
          }
        />

        {canCreate && creating && (
          <AutomationForm
            departments={departments.filter((department) => department.active)}
            onCancel={() => setCreating(false)}
            onSubmit={async (payload) => {
              await automationApi.create(payload);
              toast.success("Automação criada");
              setCreating(false);
              refresh();
            }}
          />
        )}

        <Card padding={false}>
          <div className="divide-y divide-border">
            {rules.map((rule) => (
              <AutomationRow
                key={rule.id}
                rule={rule}
                canUpdate={canUpdate}
                canDelete={canDelete}
                onToggle={async () => {
                  await automationApi.update(rule.id, {
                    status: rule.status === "active" ? "DISABLED" : "ACTIVE",
                  });
                  toast.success("Automação atualizada");
                  refresh();
                }}
                onDelete={() => setDeleting(rule)}
              />
            ))}
            {isLoading && (
              <div className="p-8 text-center text-sm text-muted-foreground">Carregando...</div>
            )}
            {!isLoading && rules.length === 0 && (
              <div className="p-8 text-center text-sm text-muted-foreground">
                Nenhuma automação cadastrada.
              </div>
            )}
          </div>
        </Card>
        <DeletionConfirmDialog
          open={!!deleting}
          resourceKey={`automation:${deleting?.id ?? "none"}`}
          onOpenChange={(open) => {
            if (!open) setDeleting(null);
          }}
          loadImpact={(signal) => {
            if (!deleting) return Promise.reject(new Error("Automação não selecionada."));
            return automationApi.deletionPreview(deleting.id, signal);
          }}
          onConfirm={({ snapshotToken, signal }) => {
            if (!deleting) return Promise.reject(new Error("Automação não selecionada."));
            return automationApi.remove(deleting.id, snapshotToken, signal);
          }}
          onDeleted={() => {
            setDeleting(null);
            refresh();
          }}
          formatError={(error) => (error instanceof Error ? error.message : "Falha ao excluir.")}
        />
      </PageContainer>
    </AppShell>
  );
}

function AutomationRow({
  rule,
  canUpdate,
  canDelete,
  onToggle,
  onDelete,
}: {
  rule: ApiAutomationRule;
  canUpdate: boolean;
  canDelete: boolean;
  onToggle: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="flex items-center gap-3 p-4">
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-primary">
        <Workflow className="h-4 w-4" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <h3 className="truncate text-sm font-medium">{rule.name}</h3>
          <Badge tone={rule.status === "active" ? "success" : "default"}>{rule.status}</Badge>
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1 rounded-md bg-surface-2 px-1.5 py-0.5">
            <Zap className="h-3 w-3" /> {rule.matchText}
          </span>
          <ArrowRight className="h-3 w-3" />
          <span className="inline-flex items-center gap-1 rounded-md bg-surface-2 px-1.5 py-0.5">
            {ACTION_LABEL[rule.actionType]}
          </span>
          {rule.department && <span>{rule.department.nome}</span>}
          {rule.responseText && <span className="truncate">{rule.responseText}</span>}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {canUpdate && (
          <Button variant="outline" size="sm" onClick={onToggle}>
            {rule.status === "active" ? "Pausar" : "Ativar"}
          </Button>
        )}
        {canDelete && (
          <Button
            variant="ghost"
            size="sm"
            className="trash-action"
            onClick={onDelete}
            aria-label="Excluir automação"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        )}
      </div>
    </div>
  );
}

function AutomationForm({
  departments,
  onCancel,
  onSubmit,
}: {
  departments: ApiDepartment[];
  onCancel: () => void;
  onSubmit: (payload: {
    name: string;
    matchText: string;
    responseText?: string;
    actionType: AutomationActionInput;
    departmentId?: string;
  }) => Promise<void>;
}) {
  const [name, setName] = React.useState("");
  const [matchText, setMatchText] = React.useState("");
  const [responseText, setResponseText] = React.useState("");
  const [actionType, setActionType] = React.useState<AutomationActionInput>("BOT_REPLY");
  const [departmentId, setDepartmentId] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const requiresResponse = actionType === "BOT_REPLY";
  const requiresDepartment = actionType === "ASSIGN_DEPARTMENT";

  return (
    <Card className="mb-3">
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="Nome">
          <Input value={name} onChange={(event) => setName(event.target.value)} />
        </Field>
        <Field label="Texto de disparo">
          <Input value={matchText} onChange={(event) => setMatchText(event.target.value)} />
        </Field>
      </div>
      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <Field label="Ação">
          <Select
            value={actionType}
            onChange={(event) => setActionType(event.target.value as AutomationActionInput)}
          >
            <option value="BOT_REPLY">Resposta do bot</option>
            <option value="ASSIGN_DEPARTMENT">Atribuir departamento</option>
            <option value="NOTIFY_TEAM">Notificar equipe</option>
          </Select>
        </Field>
        {requiresDepartment && (
          <Field label="Departamento">
            <Select value={departmentId} onChange={(event) => setDepartmentId(event.target.value)}>
              <option value="">Selecione</option>
              {sortByOptionLabel(departments, (department) => department.name).map((department) => (
                <option key={department.id} value={department.id}>
                  {department.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
      </div>
      <Field label={requiresResponse ? "Resposta" : "Mensagem interna opcional"}>
        <Textarea value={responseText} onChange={(event) => setResponseText(event.target.value)} />
      </Field>
      <div className="mt-3 flex justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onCancel}>
          Cancelar
        </Button>
        <Button
          variant="primary"
          size="sm"
          className="save-action-button"
          disabled={busy}
          onClick={async () => {
            if (!name.trim() || !matchText.trim()) {
              toast.error("Preencha nome e texto de disparo.");
              return;
            }
            if (requiresResponse && !responseText.trim()) {
              toast.error("Preencha a resposta do bot.");
              return;
            }
            if (requiresDepartment && !departmentId) {
              toast.error("Selecione o departamento.");
              return;
            }
            setBusy(true);
            try {
              await onSubmit({
                name: name.trim(),
                matchText: matchText.trim(),
                responseText: responseText.trim() || undefined,
                actionType,
                departmentId: requiresDepartment ? departmentId : undefined,
              });
            } finally {
              setBusy(false);
            }
          }}
        >
          Salvar
        </Button>
      </div>
    </Card>
  );
}
