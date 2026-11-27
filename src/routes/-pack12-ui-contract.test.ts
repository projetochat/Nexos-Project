import { expectSourceContains } from "@/lib/testing/source-code-contract";
import { readUiContractSource as readFileSync } from "@/lib/testing/read-ui-contract-source";
import { describe, expect, it } from "vitest";

const routeSource = (name: string) => readFileSync(new URL(`./${name}`, import.meta.url), "utf8");

describe("PACK 12 UI contracts", () => {
  it("keeps the HTML editor at 16px on mobile and exposes date pickers", () => {
    const source = routeSource("contatos.tsx");
    expectSourceContains(source, "text-base outline-none sm:text-sm");
    expectSourceContains(source, 'type={variant === "datetime" ? "datetime-local" : "date"}');
    expectSourceContains(source, "nativeDateInputValue(value,variant)");
    const input = readFileSync(new URL("../components/ui-kit.tsx", import.meta.url), "utf8");
    expectSourceContains(input, "if (isNativeDate) return (<MaskedDateControl");
    const control = readFileSync(
      new URL("../components/masked-date-control.tsx", import.meta.url),
      "utf8",
    );
    expectSourceContains(control, "showPicker");
  });

  it("does not expose history deletion in the conversation header", () => {
    const source = routeSource("-historico-page.tsx");
    expectSourceContains(source, 'aria-label="Excluir histórico"', false);
    expectSourceContains(source, "deletingConversationId", false);
  });

  it("offers cards/list switching and the revised mobile ticket presentation", () => {
    const source = routeSource("chamados.tsx");
    expectSourceContains(source, 'aria-label="Visualizar chamados em cards"');
    expectSourceContains(source, 'aria-label="Visualizar chamados em lista"');
    expectSourceContains(source, 'tone="validated"');
    expectSourceContains(source, 'label="Título" value={ticket.title} featured fullWidth');
    expectSourceContains(
      source,
      'truncate font-semibold ${featured ? "font-sans text-lg text-foreground"',
    );
    expectSourceContains(source, "font-sans font-semibold text-foreground");
    expectSourceContains(source, '<p className="text-xs text-muted-foreground">{label}</p>');
  });

  it("uses every tenant instance for the administrator metric", () => {
    const source = routeSource("perfis.tsx");
    expect(source).toMatch(
      /const connectionCount = isAdministrator\s*\?\s*connections\.length\s*:\s*scopeCounts\.connections/,
    );
  });

  it("allows clearing the protocol filter", () => {
    const source = routeSource("inbox.$conversationId.tsx");
    expectSourceContains(source, 'aria-label="Limpar filtro de protocolos"');
    expectSourceContains(source, 'onClick={() => setProtoFilter("")}');
    expectSourceContains(source, "inline-flex h-4 w-4");
    expectSourceContains(source, '<X className="h-2.5 w-2.5" />');
    expectSourceContains(
      source,
      "rounded-full border border-border bg-surface-2 text-muted-foreground transition hover:border-destructive/30 hover:bg-destructive/10 hover:text-destructive",
    );
  });

  it("uses the same typography for the lifecycle label and its date", () => {
    const source = routeSource("inbox.$conversationId.tsx");
    expectSourceContains(source, "{`${label} — ${fmtLogStamp(ts)}`}");
    expectSourceContains(
      source,
      '<span className="ml-1 opacity-80">— {fmtLogStamp(ts)}</span>',
      false,
    );
  });
});
