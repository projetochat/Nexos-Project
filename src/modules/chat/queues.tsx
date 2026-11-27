import { EmptyState } from "@/components/trixus-library";
import { recordCountLabel } from "@/lib/record-count-label";
import { RefreshLoading, RefreshContent, useManualRefresh } from "@/components/trixus-library";
import { IndicatorCard } from "@/components/trixus-library";
import { Link } from "@tanstack/react-router";
import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Clock, MessageSquareText, RefreshCw, Users } from "lucide-react";
import { AppShell, PageContainer } from "@/components/app-shell";
import { Badge, Button, Card, SectionHeader } from "@/components/trixus-library";
import { num } from "@/lib/format";
import { operationsApi } from "@/lib/trixus-api";
import { onRealtimeEvent } from "@/lib/realtime/client";

const queueQueryKey = ["operations", "queues"] as const;

export function Page() {
  const queryClient = useQueryClient();
  const manualRefresh = useManualRefresh();
  const { data, isLoading } = useQuery({
    queryKey: queueQueryKey,
    queryFn: () => operationsApi.queues({ period: "today" }),
    refetchInterval: 30_000,
  });
  const queues = data?.items ?? [];
  const totalItems = queues.reduce((sum, queue) => sum + queue.quantidade, 0);

  React.useEffect(
    () =>
      onRealtimeEvent((event) => {
        if (event.event.startsWith("lead.") || event.event.startsWith("conversation.")) {
          queryClient.invalidateQueries({ queryKey: queueQueryKey });
        }
      }),
    [queryClient],
  );

  return (
    <AppShell>
      <PageContainer>
        <SectionHeader
          title="Filas de atendimento"
          subtitle={recordCountLabel(totalItems)}
          actions={
            <div className="flex gap-2">
              <Link to="/chat" search={{ tab: "leads" }}>
                <Button variant="secondary" size="sm">
                  <MessageSquareText className="h-3.5 w-3.5" /> Abrir inbox
                </Button>
              </Link>
            </div>
          }
        />

        <RefreshContent refreshing={manualRefresh.refreshing}>
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
            {queues.map((queue) => (
              <Card key={queue.id}>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="h-8 w-1 rounded-full" style={{ backgroundColor: queue.cor }} />
                    <div className="min-w-0">
                      <h3 className="truncate text-sm font-semibold">{queue.nome}</h3>
                      <p className="truncate text-xs text-muted-foreground">
                        Capacidade atual: {num(queue.capacidade)} atendimentos
                      </p>
                    </div>
                  </div>
                  <Badge tone={queue.prioridade === "alta" ? "warning" : "success"}>
                    {queue.prioridade === "alta" ? "Atenção" : "Saudavel"}
                  </Badge>
                </div>

                <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                  <Metric
                    icon={<Clock className="h-3.5 w-3.5" />}
                    label="Leads"
                    value={queue.leads}
                  />
                  <Metric
                    icon={<MessageSquareText className="h-3.5 w-3.5" />}
                    label="Ativas"
                    value={queue.conversasAtivas}
                  />
                  <Metric
                    icon={<Users className="h-3.5 w-3.5" />}
                    label="Agentes"
                    value={queue.atendentes}
                  />
                </div>

                <div className="mt-3 space-y-2 text-xs text-muted-foreground">
                  <Row label="SLA da fila" value={`${num(queue.sla)}%`} />
                  <Row label="Encerradas hoje" value={num(queue.conversasEncerradas)} />
                  <Row label="Transferencias" value={num(queue.transferencias)} />
                  <Row
                    label="Tempo medio"
                    value={
                      queue.tempoMedioMinutos == null
                        ? "sem amostra"
                        : `${num(queue.tempoMedioMinutos)} min`
                    }
                  />
                </div>
              </Card>
            ))}
            {isLoading && (
              <Card className="p-6 text-sm text-muted-foreground">Carregando filas...</Card>
            )}
            {!isLoading && queues.length === 0 && (
              <div className="col-span-full">
                <EmptyState
                  icon={<MessageSquareText className="h-5 w-5" />}
                  title="Nenhuma fila ativa cadastrada"
                  description="As filas disponíveis serão apresentadas aqui."
                />
              </div>
            )}
          </div>
        </RefreshContent>
      </PageContainer>
    </AppShell>
  );
}

function Metric({ icon, label, value }: { icon: React.ReactNode; label: string; value: number }) {
  return (
    <IndicatorCard
      label={label}
      value={num(value)}
      icon={icon}
      iconClassName="bg-surface-2 text-muted-foreground"
    />
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between rounded-md border border-border bg-surface-1 px-3 py-2">
      <span>{label}</span>
      <span className="font-mono text-foreground">{value}</span>
    </div>
  );
}
