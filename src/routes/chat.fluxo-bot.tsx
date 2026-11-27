import { BotFlowsPage } from "@/components/bot-flows/bot-flows-page";
import { recordCountLabel } from "@/lib/record-count-label";
import { IndicatorCard } from "@/components/trixus-library";
import { redirect, createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Bot, MessageSquareText, Sparkles } from "lucide-react";
import { AppShell, PageContainer } from "@/components/app-shell";
import { Badge, Button, Card, SectionHeader } from "@/components/trixus-library";
import { num } from "@/lib/format";
import { automationApi } from "@/lib/trixus-api";
import { ComingSoonPage } from "@/components/coming-soon-page";

export const Route = createFileRoute("/chat/fluxo-bot")({
  beforeLoad: ({ location }) => {
    throw redirect({ href: "/cadastros/fluxo-bot" + location.searchStr, replace: true });
  },
  head: () => ({ meta: [{ title: "Trixus | App" }] }),
  component: Page,
});

const MODULE_AVAILABLE = true;

export function Page() {
  if (!MODULE_AVAILABLE) {
    return (
      <ComingSoonPage
        title="Fluxo de Bot"
        description="O módulo de Fluxo de Bot está sendo preparado e estará disponível em breve."
        icon={<Bot className="h-6 w-6" />}
      />
    );
  }

  return <BotFlowsPage />;
}

function ChatbotPage() {
  const { data, isLoading } = useQuery({
    queryKey: ["trixus", "chatbot-rules"],
    queryFn: () => automationApi.list({ pageSize: 100 }),
  });
  const botRules = (data?.items ?? []).filter((rule) => rule.actionType === "bot_reply");
  const active = botRules.filter((rule) => rule.status === "active").length;

  return (
    <AppShell>
      <PageContainer>
        <SectionHeader
          title="Chatbot"
          subtitle={recordCountLabel(active)}
          actions={
            <Link to="/chat/automacoes">
              <Button variant="primary" size="sm">
                <Bot className="h-3.5 w-3.5" /> Configurar regra
              </Button>
            </Link>
          }
        />

        <div className="mb-6 grid gap-3 md:grid-cols-3">
          <IndicatorCard label="Regras ativas" value={num(active)} />
          <IndicatorCard label="Regras pausadas" value={botRules.length - active} />
          <IndicatorCard label="Fonte" value="Trixus API" valueClassName="text-success" />
        </div>

        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
          {botRules.map((rule) => (
            <Card key={rule.id}>
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/15 text-primary">
                    <Sparkles className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="truncate text-sm font-semibold">{rule.name}</h3>
                    <p className="truncate text-xs text-muted-foreground">
                      Disparo: {rule.matchText}
                    </p>
                  </div>
                </div>
                <Badge tone={rule.status === "active" ? "success" : "default"}>{rule.status}</Badge>
              </div>
              <div className="mt-3 rounded-md border border-border bg-surface-1 p-3 text-sm">
                <MessageSquareText className="mb-2 h-4 w-4 text-muted-foreground" />
                <p className="line-clamp-3">{rule.responseText}</p>
              </div>
            </Card>
          ))}
          {isLoading && <Card className="p-6 text-sm text-muted-foreground">Carregando...</Card>}
          {!isLoading && botRules.length === 0 && (
            <Card className="p-6 text-sm text-muted-foreground">
              Nenhuma regra de chatbot cadastrada.
            </Card>
          )}
        </div>
      </PageContainer>
    </AppShell>
  );
}
