import { redirect as settingsRedirect } from "@tanstack/react-router";
import { settingsDestination } from "@/lib/settings-route-context";
import { CompanySettingsTabs } from "@/components/company-settings-tabs";
import * as React from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { usePresentedSession as useSession } from "@/lib/unified-session-runtime";
import { Copy } from "lucide-react";
import { toast } from "sonner";
import { Card, Button } from "@/components/trixus-library";
import { crmApi } from "@/lib/trixus-api";
import {
  CONNECTION_MESSAGE_VARIABLES,
  mergeMessageVariables,
} from "@/lib/message-variable-options";

export const Route = createFileRoute("/configuracoes/variaveis")({
  beforeLoad: () => {
    throw settingsRedirect({ ...settingsDestination("general", "variables"), replace: true });
  },
  component: () => <CompanySettingsTabs tab="variables" />,
});

export function VariablesSettingsPage() {
  const user = useSession((state) => state.user);
  const { data: customFields = [], isLoading: loadingCustomFields } = useQuery({
    queryKey: ["trixus", "message-variable-fields", "ALL", user?.empresaId, user?.id],
    enabled: !!user?.empresaId,
    queryFn: () => crmApi.listContactCustomFields("ALL"),
  });
  const groups = React.useMemo(() => {
    const native = mergeMessageVariables(CONNECTION_MESSAGE_VARIABLES, []);
    const nativeTokens = new Set(native.map((variable) => variable.token));
    return [
      { title: "Variáveis nativas", variables: native },
      {
        title: "Variáveis de campos adicionais",
        variables: mergeMessageVariables([], customFields).filter(
          (variable) => !nativeTokens.has(variable.token),
        ),
      },
    ];
  }, [customFields]);

  const copy = async (value: string) => {
    await navigator.clipboard?.writeText(value);
    toast.success("Variável copiada.");
  };

  return (
    <div>
      <h2 className="text-lg font-semibold">Variáveis</h2>
      <p className="mt-1 hidden text-sm text-muted-foreground sm:block">
        Use estas variáveis em mensagens rápidas, saudações e mensagens de ausência.
      </p>
      {groups.map((group) => (
        <section key={group.title} className="mt-4">
          <h3 className="text-sm font-semibold">{group.title}</h3>
          <Card padding={false} className="mt-3 grid grid-cols-1 overflow-hidden md:grid-cols-2">
            {group.variables.map(({ token, description }) => (
              <div
                key={token}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 border-b border-border px-3 py-2 md:odd:border-r sm:px-4"
              >
                <div className="min-w-0">
                  <code className="inline-block max-w-full break-all rounded bg-surface-2 px-2 py-0.5 font-mono text-sm text-foreground">
                    {token}
                  </code>
                  <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => void copy(token)}
                  title="Copiar variável"
                  className="shrink-0 self-center"
                >
                  <Copy className="h-3.5 w-3.5" /> Copiar
                </Button>
              </div>
            ))}
            {group.variables.length === 0 && (
              <p className="px-4 py-3 text-xs text-muted-foreground">
                Nenhuma variável disponível.
              </p>
            )}
          </Card>
        </section>
      ))}
      {loadingCustomFields && (
        <p className="mt-3 text-xs text-muted-foreground">Atualizando campos adicionais...</p>
      )}
    </div>
  );
}
