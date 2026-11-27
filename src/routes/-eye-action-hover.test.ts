import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const stylesSource = readFileSync(new URL("../styles.css", import.meta.url), "utf8");

describe("hover global da ação de visualizar", () => {
  it("aplica o azul aprovado somente à visualização de registros habilitados, preservando fotos e senhas", () => {
    const rule = stylesSource.split("button:has(svg.lucide-eye):is(")[1]?.split("}")[0] ?? "";
    expect(rule).toContain('[data-record-view="true"]');
    expect(rule).toContain(':not([title*="foto" i])');
    expect(rule).toContain(':not([title*="senha" i])');
    expect(rule).toContain(':not(:disabled):not([aria-disabled="true"])');
    expect(rule).toContain("#2e80ea 45%");
    expect(rule).toContain("#2e80ea 12%");
    expect(rule).toContain("color: #2e80ea");
    expect(stylesSource).toMatch(/svg\.lucide-eye \{\s*color: currentColor;/);
  });

  it("não amplia o hover para EyeOff nem para botões sem o ícone Eye", () => {
    expect(stylesSource).not.toContain("button:has(svg.lucide-eye-off):hover");
    expect(stylesSource).not.toContain('button:hover:not(:disabled):not([aria-disabled="true"])');
  });
});
