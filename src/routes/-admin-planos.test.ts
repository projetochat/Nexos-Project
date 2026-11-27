import { expectSourceContains } from "@/lib/testing/source-code-contract";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync(new URL("./admin.planos.tsx", import.meta.url), "utf8");

describe("regras administrativas dos planos", () => {
  it("remove o filtro Tipo e mostra somente Busca e Status", () => {
    expectSourceContains(source, "const [typeFilter", false);
    expectSourceContains(source, '<Field label="Tipo">', false);
    expectSourceContains(source, "TYPE_LABELS", false);
    expectSourceContains(source, "grid-cols-[minmax(0,1fr)_minmax(7rem,0.65fr)]");
    expectSourceContains(source, "sm:grid-cols-[minmax(0,1fr)_220px]");
    expectSourceContains(source, "sm:grid-cols-[minmax(0,1fr)_220px_auto]");
    expectSourceContains(source, "data-platform-filter-grid");
    expectSourceContains(
      source,
      'className="col-span-2 flex justify-end sm:col-span-1 sm:items-end"',
    );
  });

  it("mantém os filtros lado a lado e padroniza as ações dos cards à direita", () => {
    expectSourceContains(
      source,
      'className="flex justify-end gap-1.5 border-t border-border pt-2"',
    );
    expectSourceContains(source, "aria-label={`Ações do plano ${plan.name}`}");
    expect(source.match(/<RecordAction\s/g)).toHaveLength(7);
    expectSourceContains(source, "max-sm:!w-full max-sm:!px-0", false);
    expectSourceContains(source, '<span className="hidden sm:inline">Visualizar</span>', false);
  });

  it("mantém todos os status disponíveis no filtro mesmo sem registros", () => {
    expectSourceContains(
      source,
      'const PLAN_STATUS_OPTIONS = ["ACTIVE", "SUSPENDED", "INACTIVE", "ARCHIVED", "DRAFT"]',
    );
    expectSourceContains(source, "PLAN_STATUS_OPTIONS.map");
    expectSourceContains(source, "new Set(plans.map((plan) => plan.status))", false);
  });

  it("permite ativar novamente um plano inativo", () => {
    expectSourceContains(source, 'plan.status === "INACTIVE"');
    expectSourceContains(source, 'kind: "activate"');
    expectSourceContains(source, "platformApi.activatePlan(planAction.plan.id)");
    expectSourceContains(source, "Plano ativado.");
  });

  it("mantém ordem de limites legados e edita os limites pela composição", () => {
    const legacy = source.slice(source.indexOf("<Limit icon={Layers3}"));
    expect(legacy.indexOf('label="Instâncias"')).toBeLessThan(legacy.indexOf('label="Usuários"'));
    const form = source.slice(source.indexOf("export function PlanForm"));
    expectSourceContains(form, "<PlanCompositionEditor");
    expectSourceContains(form, 'label="Instâncias"', false);
    expectSourceContains(
      form,
      'const connections = chat?.items.find((item) => item.kind === "CONNECTIONS")',
    );
    expectSourceContains(form, 'setLimit("maxConnections", String(connections.quantity))');
  });

  it("permite excluir somente planos sem assinaturas", () => {
    expectSourceContains(source, "(plan._count?.subscriptions ?? 0) === 0 &&");
    expectSourceContains(source, "platformApi.deletePlan(planAction.plan.id)");
    expectSourceContains(source, 'if (planAction.kind !== "delete") toast.success(');
  });

  it("oferece um único botão de desabilitação para planos usados sem alterar os vínculos", () => {
    expectSourceContains(source, "(plan._count?.subscriptions ?? 0) > 0 &&");
    expectSourceContains(source, 'kind: "deactivate"');
    expectSourceContains(source, "platformApi.deactivatePlan(planAction.plan.id)");
    expectSourceContains(source, "Assinaturas e Tenants existentes não serão alterados.");
    expectSourceContains(source, "Desabilitar");
  });

  it("não permite que o usuário informe o identificador interno na criação", () => {
    expectSourceContains(source, 'placeholder="ID gerado automaticamente"', false);
    expectSourceContains(source, '<Field label="Código', false);
    expectSourceContains(source, "createPlanCode", false);
    expectSourceContains(source, "code: normalizedCode", false);
  });

  it("troca a ação de planos arquivados por desarquivar", () => {
    expectSourceContains(source, 'plan.status === "ARCHIVED"');
    expectSourceContains(source, 'kind: "unarchive"');
    expectSourceContains(source, "Desarquivar");
  });

  it("duplica como novo cadastro e permite configurar antes de salvar", () => {
    expectSourceContains(source, "setDuplicating(plan)");
    expectSourceContains(source, "forceCreate={Boolean(duplicating)}");
    expectSourceContains(source, "`${initial.name} - Cópia`");
    expectSourceContains(source, "if (initial && !forceCreate)");
    expectSourceContains(
      source,
      "<RecordAction icon={<Copy />} label={`Duplicar plano ${plan.name}`}",
    );
  });

  it("oferece ação de visualizar e modal somente leitura", () => {
    expectSourceContains(
      source,
      "const [viewing, setViewing] = React.useState<PlatformPlan | null>",
    );
    expectSourceContains(source, "label={`Visualizar plano ${plan.name}`}");
    expectSourceContains(source, "<RecordAction icon={<Eye />}");
    expectSourceContains(source, "onClick={() => setViewing(plan)}");
    expectSourceContains(source, 'title="Visualizar Plano"');
    expectSourceContains(source, "<PlanView plan={viewing} onClose={() => setViewing(null)} />");
  });
});
