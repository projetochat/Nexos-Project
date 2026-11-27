import { readUiContractSource as readFileSync } from "@/lib/testing/read-ui-contract-source";
import { describe, expect, it } from "vitest";

const source = (relativePath: string) =>
  readFileSync(new URL(relativePath, import.meta.url), "utf8");

describe("placeholder mobile dos campos de data", () => {
  it("usa o padrão minúsculo nos filtros e nos inputs nativos compartilhados", () => {
    const filters = source("./trixus-library/date-input.tsx");
    const uiKit = source("./ui-kit.tsx");

    expect(filters).toContain('mobilePlaceholder = "dd/mm/aaaa"');
    expect(uiKit).toContain('type === "date" ? "dd/mm/aaaa"');
    expect(uiKit).toContain('type === "datetime-local" ? "dd/mm/aaaa hh:mm"');
  });

  it("usa o padrão minúsculo em campos adicionais e importação", () => {
    const contacts = source("../routes/contatos.tsx");
    const instances = source("../routes/instancias.tsx");

    // Both consumers delegate the mask/placeholder to Input's shared date control.
    expect(contacts).toContain('type={variant === "datetime" ? "datetime-local" : "date"}');
    expect(contacts).toContain("nativeDateInputValue(value,variant)");
    expect(instances).toContain('<Input type="date"');
    const uiKit = source("./ui-kit.tsx");
    expect(uiKit).toContain('const isNativeDate = type === "date" || type === "datetime-local"');
    expect(uiKit).toContain("if (isNativeDate) return <MaskedDateControl");
    const control = source("./masked-date-control.tsx");
    expect(control).toContain('placeholder={placeholder??(withTime?"dd/mm/aaaa hh:mm":"dd/mm/aaaa")}');
    expect(control).toContain('const withTime=type==="datetime-local"');
  });

  it("não mantém o padrão visual de data em maiúsculas no código da aplicação", () => {
    const applicationSources = [
      source("./dashboard-filters.tsx"),
      source("./ui-kit.tsx"),
      source("../routes/contatos.tsx"),
      source("../routes/instancias.tsx"),
    ].join("\n");

    expect(applicationSources).not.toMatch(/DD\/MM\/AAAA/);
  });
});
