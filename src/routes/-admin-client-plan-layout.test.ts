import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const plansSource = readFileSync(new URL("./admin.planos.tsx", import.meta.url), "utf8");

describe("contratos visuais de planos da plataforma", () => {
  it("organiza os campos principais sem o campo Código removido", () => {
    const formSource = plansSource.slice(plansSource.indexOf("function PlanForm"));
    const statusPosition = formSource.indexOf('label="Status *"');
    const namePosition = formSource.indexOf('label="Nome do plano *"');
    const codePosition = formSource.indexOf('label="Código"');
    const trialPosition = formSource.indexOf('label="Dias de trial"');

    expect(statusPosition).toBeGreaterThan(-1);
    expect(statusPosition).toBeLessThan(namePosition);
    expect(codePosition).toBe(-1);
    expect(namePosition).toBeLessThan(trialPosition);
    expect(plansSource).toContain(
      'title={initial && !forceCreate ? "Editar Plano" : "Novo Plano"}',
    );
    expect(plansSource).not.toContain('placeholder="ID gerado automaticamente"');
  });

  it("deriva os limites dos produtos vinculados em vez de campos soltos", () => {
    const formSource = plansSource.slice(plansSource.indexOf("function PlanForm"));
    expect(formSource).toContain("<PlanCompositionEditor");
    expect(formSource).toContain("products={products}");
    expect(formSource).toContain('item.kind === "CONNECTIONS"');
    expect(formSource).toContain('setLimit("maxConnections", String(connections.quantity))');
    const composition = readFileSync(
      new URL("../components/plan-composition-editor.tsx", import.meta.url),
      "utf8",
    );
    expect(composition).toContain('product.status === "ACTIVE"');
    expect(composition).toContain("Boolean(product.moduleKey)");
    for (const label of ["Usuários", "Instâncias", "Campanhas", "Departamentos"]) {
      expect(formSource).not.toContain(`label="${label}"`);
    }
  });
});
