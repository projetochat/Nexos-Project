import { readUiContractSource as readFileSync } from "@/lib/testing/read-ui-contract-source";
import { describe, expect, it } from "vitest";

const source = readFileSync(new URL("./inbox.$conversationId.tsx", import.meta.url), "utf8");

describe("cabeçalho da conversa", () => {
  it("mantém telefone/protocolo em linha no desktop e protocolo compacto no mobile", () => {
    expect(source).toContain("maskBrazilPhone(formatPhoneVariable(conv.contact.telefone))");
    expect(source).toContain("conv.contact?.telefone && conv.protocolo");
    expect(source).toContain('<span aria-hidden="true" className="hidden md:inline">');
    expect(source).not.toContain('<span aria-hidden="true" className="hidden sm:inline">');
    expect(source).toContain('<span className="hidden md:inline">Protocolo: </span>');
    expect(source).toContain('<span className="font-mono">#{conv.protocolo}</span>');
    expect(source).toContain("flex-col items-start");
    expect(source).toContain("md:flex-row md:items-center");
  });

  it("navega pelos resultados da busca com Enter e Shift+Enter", () => {
    expect(source).toContain('event.key !== "Enter" || !messageSearchMatches.length');
    expect(source).toContain("event.preventDefault()");
    expect(source).toContain("navigateMessageSearch(event.shiftKey ? -1 : 1)");
  });
});
