import { useQuery } from "@tanstack/react-query";
import { BadgeCheck, Package, Users, Plug, Building2, Contact } from "lucide-react";
import { Button } from "@/components/ui-kit";
import { organizationApi } from "@/lib/trixus-api";
import { usePresentedSession as useSession } from "@/lib/unified-session-runtime";
const statusLabel: Record<string, string> = {
  ACTIVE: "Ativa",
  TRIALING: "Em teste",
  PAST_DUE: "Em atraso",
  SUSPENDED: "Suspensa",
  CANCELLED: "Cancelada",
};
const date = (value: string) =>
  new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo" }).format(new Date(value));
const limit = (value: number | undefined) =>
  value === undefined ? "—" : value < 0 ? "Sem limite" : value.toLocaleString("pt-BR");
export function CompanyPlan() {
  const user = useSession((s) => s.user);
  const query = useQuery({
    queryKey: ["trixus", "company-plan", user?.empresaId, user?.id],
    queryFn: organizationApi.plan,
    staleTime: 0,
  });
  if (query.isLoading)
    return <p className="p-4 text-sm text-muted-foreground">Carregando meu plano...</p>;
  if (query.isError || !query.data)
    return (
      <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-4">
        <p>Não foi possível carregar os dados do plano.</p>
        <Button variant="secondary" className="mt-3" onClick={() => void query.refetch()}>
          Tentar novamente
        </Button>
      </div>
    );
  const data = query.data;
  const metrics = [
    { key: "maxUsers", label: "Usuários ativos", value: data.usage.users, Icon: Users },
    { key: "maxConnections", label: "Instâncias", value: data.usage.connections, Icon: Plug },
    {
      key: "maxDepartments",
      label: "Departamentos ativos",
      value: data.usage.departments,
      Icon: Building2,
    },
    { key: "maxContacts", label: "Contatos", value: data.usage.contacts, Icon: Contact },
  ];
  return (
    <section className="min-w-0 space-y-4" aria-label="Meu Plano">
      <div className="rounded-2xl border border-border p-4">
        <h2 className="flex items-center gap-2 text-base font-semibold">
          <BadgeCheck className="h-5 w-5 text-primary" />
          Meu Plano
        </h2>
        {data.subscription ? (
          <dl className="mt-4 grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs text-muted-foreground">Plano</dt>
              <dd className="mt-1 font-medium">{data.subscription.planName}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Situação da assinatura</dt>
              <dd className="mt-1">
                {statusLabel[data.subscription.status] ?? data.subscription.status}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Início</dt>
              <dd className="mt-1">{date(data.subscription.startsAt)}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Fim do período atual</dt>
              <dd className="mt-1">
                {data.subscription.indefinite
                  ? "Prazo indeterminado"
                  : data.subscription.currentPeriodEnd
                    ? date(data.subscription.currentPeriodEnd)
                    : "—"}
              </dd>
            </div>
          </dl>
        ) : (
          <p className="mt-3 text-sm text-muted-foreground">Sem plano vinculado.</p>
        )}
        {data.rootAvailability && (
          <p className="mt-4 rounded-lg bg-blue-50 p-3 text-xs text-blue-600 dark:bg-blue-950/30 dark:text-blue-300">
            A tenant raiz possui disponibilidade administrativa dos módulos. Os limites contratados
            e os limites efetivos são apresentados separadamente abaixo.
          </p>
        )}
      </div>
      <div className="rounded-2xl border border-border p-4">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <Users className="h-4 w-4 text-primary" />
          Limites e utilização
        </h3>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-surface-1 text-xs text-muted-foreground">
              <tr>
                <th className="p-3">Recurso</th>
                <th className="p-3">Contratado</th>
                <th className="p-3">Disponível</th>
                <th className="p-3">Em uso</th>
              </tr>
            </thead>
            <tbody>
              {metrics.map(({ key, label, value, Icon }) => (
                <tr key={key} className="border-t border-border">
                  <td className="p-3">
                    <span className="flex items-center gap-2">
                      <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
                      {label}
                    </span>
                  </td>
                  <td className="p-3">{limit(data.contractedLimits[key])}</td>
                  <td className="p-3">{limit(data.effectiveLimits?.[key])}</td>
                  <td className="p-3 font-medium">{value.toLocaleString("pt-BR")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div className="rounded-2xl border border-border p-4">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <Package className="h-4 w-4 text-primary" />
          Licenças por produto
        </h3>
        {data.licensing.legacy ? (
          <p className="mt-3 text-sm text-muted-foreground">
            Licenciamento legado: consulte os limites disponíveis acima.
          </p>
        ) : data.licensing.products.length ? (
          <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {data.licensing.products.map((product) => (
              <div
                key={product.module ?? product.name}
                className="rounded-xl border border-border bg-surface-1 p-3"
              >
                <h4 className="font-medium">{product.name}</h4>
                <dl className="mt-2 space-y-1 text-sm">
                  <div className="flex justify-between gap-3">
                    <dt>Licenças da tenant</dt>
                    <dd>{product.licenses}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt>Usuários contratados</dt>
                    <dd>{product.users}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt>Instâncias contratadas</dt>
                    <dd>{product.connections}</dd>
                  </div>
                </dl>
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-3 text-sm text-muted-foreground">
            Nenhuma licença de produto vinculada.
          </p>
        )}
      </div>
    </section>
  );
}
