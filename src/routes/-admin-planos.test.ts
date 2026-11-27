import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync(new URL("./admin.planos.tsx", import.meta.url), "utf8");

describe("regras administrativas dos planos", () => {
  it("remove o filtro Tipo e mostra somente Busca e Status", () => {
    expect(source).not.toContain("const [typeFilter");
    expect(source).not.toContain('<Field label="Tipo">');
    expect(source).not.toContain("TYPE_LABELS");
    expect(source).toContain("grid-cols-[minmax(0,1fr)_minmax(7rem,0.65fr)]");
    expect(source).toContain("sm:grid-cols-[minmax(0,1fr)_220px]");
    expect(source).toContain("sm:grid-cols-[minmax(0,1fr)_220px_auto]");
    expect(source).toContain("data-platform-filter-grid");
    expect(source).toContain('className="col-span-2 flex justify-end sm:col-span-1 sm:items-end"');
  });

  it("mantém os filtros lado a lado e padroniza as ações dos cards à direita", () => {
    expect(source).toContain(
      'className="flex justify-end gap-1.5 border-t border-border pt-2"',
    );
    expect(source).toContain("aria-label={`Ações do plano ${plan.name}`}");
    expect(source.match(/<RecordAction /g)).toHaveLength(7);
    expect(source).not.toContain("max-sm:!w-full max-sm:!px-0");
    expect(source).not.toContain('<span className="hidden sm:inline">Visualizar</span>');
  });

  it("mantém todos os status disponíveis no filtro mesmo sem registros", () => {
    expect(source).toContain(
      'const PLAN_STATUS_OPTIONS = ["ACTIVE", "SUSPENDED", "INACTIVE", "ARCHIVED", "DRAFT"]',
    );
    expect(source).toContain("PLAN_STATUS_OPTIONS.map");
    expect(source).not.toContain("new Set(plans.map((plan) => plan.status))");
  });

  it("permite ativar novamente um plano inativo", () => {
    expect(source).toContain('plan.status === "INACTIVE"');
    expect(source).toContain('kind: "activate"');
    expect(source).toContain("platformApi.activatePlan(planAction.plan.id)");
    expect(source).toContain("Plano ativado.");
  });

  it("mantém ordem de limites legados e edita os limites pela composição", () => {
    const legacy = source.slice(source.indexOf('<Limit icon={Layers3}'));
    expect(legacy.indexOf('label="Instâncias"')).toBeLessThan(legacy.indexOf('label="Usuários"'));
    const form = source.slice(source.indexOf('export function PlanForm'));
    expect(form).toContain('<PlanCompositionEditor');
    expect(form).not.toContain('label="Instâncias"');
    expect(form).toContain('const connections = chat?.items.find((item) => item.kind === "CONNECTIONS")');
    expect(form).toContain('setLimit("maxConnections", String(connections.quantity))');
  });

  it("permite excluir somente planos sem assinaturas", () => {
    expect(source).toContain("(plan._count?.subscriptions ?? 0) === 0 &&");
    expect(source).toContain("platformApi.deletePlan(planAction.plan.id)");
    expect(source).toContain('if (planAction.kind !== "delete") toast.success(');
  });

  it("oferece um único botão de desabilitação para planos usados sem alterar os vínculos", () => {
    expect(source).toContain("(plan._count?.subscriptions ?? 0) > 0 &&");
    expect(source).toContain('kind: "deactivate"');
    expect(source).toContain("platformApi.deactivatePlan(planAction.plan.id)");
    expect(source).toContain("Assinaturas e Tenants existentes não serão alterados.");
    expect(source).toContain("Desabilitar");
  });

  it("não permite que o usuário informe o identificador interno na criação", () => {
    expect(source).not.toContain('placeholder="ID gerado automaticamente"');
    expect(source).not.toContain('<Field label="Código');
    expect(source).not.toContain("createPlanCode");
    expect(source).not.toContain("code: normalizedCode");
  });

  it("troca a ação de planos arquivados por desarquivar", () => {
    expect(source).toContain('plan.status === "ARCHIVED"');
    expect(source).toContain('kind: "unarchive"');
    expect(source).toContain("Desarquivar");
  });

  it("duplica como novo cadastro e permite configurar antes de salvar", () => {
    expect(source).toContain("setDuplicating(plan)");
    expect(source).toContain("forceCreate={Boolean(duplicating)}");
    expect(source).toContain("`${initial.name} - Cópia`");
    expect(source).toContain("if (initial && !forceCreate)");
    expect(source).toContain('<RecordAction icon={<Copy />} label={`Duplicar plano ${plan.name}`}');
  });

  it("oferece ação de visualizar e modal somente leitura", () => {
    expect(source).toContain("const [viewing, setViewing] = React.useState<PlatformPlan | null>");
    expect(source).toContain("label={`Visualizar plano ${plan.name}`}");
    expect(source).toContain("<RecordAction icon={<Eye />}");
    expect(source).toContain("onClick={() => setViewing(plan)}");
    expect(source).toContain('title="Visualizar Plano"');
    expect(source).toContain("<PlanView plan={viewing} onClose={() => setViewing(null)} />");
  });
});
