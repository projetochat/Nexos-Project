import { settingsGroups } from "@/lib/settings-catalog";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const navigation = readFileSync(new URL("./configuracoes.tsx", import.meta.url), "utf8");
const queues = readFileSync(new URL("./configuracoes.geral.tsx", import.meta.url), "utf8");
const numbering = readFileSync(
  new URL("./configuracoes.controle-numeracao.tsx", import.meta.url),
  "utf8",
);

describe("Configurações · Controle de Numeração", () => {
  it("possui aba própria e não permanece dentro de Filas do Chat", () => {
    const entries = settingsGroups(
      { permissions: ["chat.configure", "tickets.configure"] },
      { chat: true, tickets: true },
    )
      .flatMap((group) => group.entries)
      .filter((entry) => ["chat-numbering", "ticket-numbering"].includes(entry.id));
    expect(entries.map((entry) => entry.to)).toEqual([
      "/configuracoes/chat",
      "/configuracoes/chamados",
    ]);
    expect(queues).not.toContain("ProtocolNumberingSettings");
    expect(queues).not.toContain("Numeração de protocolos");
  });

  it("mantém os cinco formatos e uma única ação final de salvamento", () => {
    for (const format of [
      "YEAR_SEQUENCE",
      "YEAR_MONTH_SEQUENCE",
      "SEQUENCE",
      "DATE_SEQUENCE",
      "CUSTOM",
    ]) {
      expect(numbering).toContain(`value: "${format}"`);
    }
    expect(numbering).toContain('isChat ? "do Chat" : "de Chamados"');
    expect(numbering.match(/registrationSaveLabel\(true\)/g)).toHaveLength(1);
  });

  it("reutiliza os serviços oficiais de protocolo", () => {
    expect(numbering).toContain("organizationApi.protocolSettings()");
    expect(numbering).toContain("organizationApi.updateProtocolSettings");
  });

  it("remove os avisos azuis e aplica os novos contratos de formato", () => {
    expect(numbering).not.toContain("border-blue-200 bg-blue-50");
    expect(numbering.indexOf('value: "CUSTOM"')).toBeGreaterThan(
      numbering.indexOf('value: "SEQUENCE"'),
    );
    expect(numbering).toContain("[2, 3, 4, 5, 6, 7, 8, 9, 10]");
    expect(numbering).toContain('disabled={item.format !== "CUSTOM"}');
  });

  it("identifica o protocolo do módulo sem o cabeçalho interno removido", () => {
    expect(numbering).toContain("Protocolo do Chat");
    expect(numbering).toContain("Protocolo de Chamados");
    expect(numbering).toContain("Defina o padrão dos protocolos do módulo");
    expect(numbering).toContain("showHeading={!selectedModule}");
  });
});

it("positions custom settings immediately before preview and exposes daily reset only for date format", () => {
  expect(numbering.indexOf('label="Padrão personalizado"')).toBeGreaterThan(
    numbering.indexOf('label="Resetar número sequencial"'),
  );
  expect(numbering.indexOf('label="Padrão personalizado"')).toBeLessThan(
    numbering.indexOf('label="Visualização do próximo protocolo"'),
  );
  expect(numbering).toContain('if (format === "DATE_SEQUENCE") return "DAILY"');
  expect(numbering).toContain('<option value="DAILY">Diariamente</option>');
});

it("orders formats with year first, sequence after date and custom last", () => {
  const positions = [
    "YEAR_SEQUENCE",
    "YEAR_MONTH_SEQUENCE",
    "DATE_SEQUENCE",
    "SEQUENCE",
    "CUSTOM",
  ].map((value) => numbering.indexOf(`value: "${value}"`));
  expect(positions).toEqual([...positions].sort((a, b) => a - b));
  expect(numbering).toContain('label: "Sequencial Único"');
});
