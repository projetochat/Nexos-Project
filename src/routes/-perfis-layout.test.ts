import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("./perfis.tsx", import.meta.url), "utf8");

describe("organização do editor de Perfil de Acesso", () => {
  it("mantém Jornada de Trabalho em uma aba exclusiva", () => {
    expect(source).toContain('{ id: "jornada", label: "Jornada de Trabalho" }');
    expect(source).toContain('activeTab === "jornada"');

    const generalPanel = source.slice(
      source.indexOf('activeTab === "geral"'),
      source.indexOf('activeTab === "acessos"'),
    );
    expect(generalPanel).not.toContain("WorkScheduleEditor");
  });

  it("oculta idioma e timezone da aba Geral sem remover os metadados", () => {
    const generalTab = source.slice(
      source.indexOf("function GeneralTab"),
      source.indexOf("function ScopeSettings"),
    );
    expect(generalTab).not.toContain('label="Idioma"');
    expect(generalTab).not.toContain('label="Timezone"');
    expect(source).toContain("language: data.language");
    expect(source).toContain("timezone: data.timezone");
  });

  it("apresenta instâncias e departamentos sem favoritos compartilhados", () => {
    const scopes = source.slice(
      source.indexOf("function ScopeSettings"),
      source.indexOf("function PermissionSettings"),
    );
    expect(scopes).toContain("Acesso à instância");
    expect(scopes).toContain("form.controlDepartmentsByInstance && (");
    expect(scopes).not.toContain("Favoritos são individuais em Meu Perfil");
    expect(scopes).not.toContain("aria-pressed={favorite}");
  });

  it("exige departamento somente quando o controle está ligado", () => {
    const scopes = source.slice(
      source.indexOf("function ScopeSettings"),
      source.indexOf("function PermissionSettings"),
    );
    expect(scopes).toContain("Selecione pelo menos um departamento para esta instância.");
    expect(source).toMatch(/form.controlDepartmentsByInstance &&\s+chatScopes.some/);
  });

  it("faz o último acesso de agrupadores ímpares ocupar as duas colunas", () => {
    const permissions = source.slice(source.indexOf("function PermissionGroupBlock"));

    expect(permissions).toContain("group.items.length % 2 === 1");
    expect(permissions).toContain("index === group.items.length - 1");
    expect(permissions).toContain('"sm:col-span-2"');
  });

  it("mantém a grade compacta dos departamentos autorizados", () => {
    const scopes = source.slice(
      source.indexOf("function ScopeSettings"),
      source.indexOf("function PermissionSettings"),
    );
    expect(scopes).toContain("grid gap-2 p-3 sm:grid-cols-2");
    expect(scopes).toContain("rounded-lg border p-2");
  });

  it("não oferece seleção de favorito no perfil compartilhado", () => {
    const scopes = source.slice(
      source.indexOf("function ScopeSettings"),
      source.indexOf("function PermissionSettings"),
    );
    expect(scopes).not.toContain("Number(right.id === favoriteDepartmentId)");
    expect(scopes).not.toContain("aria-pressed={favorite}");
    expect(scopes).not.toContain("Favoritos são individuais em Meu Perfil");
  });

  it("alinha os controles de instância e departamento no mobile", () => {
    const scopes = source.slice(
      source.indexOf("function ScopeSettings"),
      source.indexOf("function PermissionSettings"),
    );
    expect(scopes).toContain("flex items-center justify-between gap-3");
    expect(scopes).toContain("flex items-center justify-between gap-2");
    expect(scopes).toContain("disabled={!scope}");
  });

  it("restaura os resumos e mantém as ações abaixo da divisória dos cards", () => {
    expect(source).toContain("function roleScopeCounts");
    expect(source).toContain("function permissionCatalogSize");
    expect(source).toContain('label="permissões"');
    expect(source).toContain("icon={Wifi}");
    expect(source).toContain("icon={Network}");
    expect(source).toContain("border-y border-border");
    expect(source).toContain("!isAdministrator &&");
  });

  it("explica o escopo de instâncias departamentos e conversas", () => {
    const scopes = source.slice(
      source.indexOf("function ScopeSettings"),
      source.indexOf("function PermissionSettings"),
    );
    expect(scopes).toContain("as instâncias, departamentos e conversas disponíveis ao perfil");
    expect(scopes).toContain("Controlar departamentos por instância");
  });

  it("mantém Geral e Acessos, com visualização dentro de Acessos e Jornada condicional", () => {
    const tabs = source.slice(
      source.indexOf("const tabs:"),
      source.indexOf("return (", source.indexOf("const tabs:")),
    );
    expect(tabs.indexOf('id: "geral"')).toBeLessThan(tabs.indexOf('id: "acessos"'));
    expect(tabs).not.toContain('id: "visualizacao"');
    expect(source).toContain('aria-label="Visualização do atendimento"');
    expect(source).toContain('tab.id !== "jornada" || showWorkday');
    expect(tabs.indexOf('id: "acessos"')).toBeLessThan(tabs.indexOf('id: "jornada"'));
  });

  it("mantém Salvar e Cancelar com as mesmas dimensões no editor", () => {
    const footerStart = source.indexOf("<EntityFormLog");
    const footer = source.slice(
      footerStart,
      source.indexOf('<div className="space-y-5">', footerStart),
    );

    expect(footer).toContain('className="h-8 w-20 rounded-lg"');
    expect(footer).toContain('className="save-action-button"');
    expect(footer).toContain('variant="ghost"');
    expect(footer).toContain('variant="primary"');
  });

  it("carrega opções de escopo sem depender dos catálogos CRUD", () => {
    expect(source).toContain("organizationApi.roleScopeOptions");
    expect(source).toContain('["trixus", "role-scope-options"]');
    expect(source).not.toContain("queryFn: connectionsApi.list");
  });
});
