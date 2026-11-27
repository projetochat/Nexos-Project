import { expectSourceContains } from "@/lib/testing/source-code-contract";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const source = readFileSync(resolve(process.cwd(), "src/modules/chat/inbox.tsx"), "utf8");

describe("Inbox visual requirements", () => {
  it("keeps the new-conversation modal and its result area at stable sizes", () => {
    expectSourceContains(source, "h-[calc(100dvh-1rem)]");
    expectSourceContains(source, "flex h-full min-h-0 flex-col gap-3");
    expectSourceContains(source, "min-h-0 flex-1 overflow-y-auto rounded-lg");
  });

  it("shows the three approved bulk actions under the shared permission", () => {
    expectSourceContains(source, "Iniciar em Massa");
    expectSourceContains(source, "Transferência em Massa");
    expectSourceContains(source, "Encerrar Conversas em Massa");
    expectSourceContains(source, 'permissions.includes("chat.bulk_actions.execute")');
    expectSourceContains(source, "selectedConversationIds", false);
    expectSourceContains(source, "Selecionar conversa de", false);
    expectSourceContains(source, "selection={bulkSelection}");
    expect(source).toMatch(/queues=\{activeTabs\s*\.filter/);
    expectSourceContains(source, 'id === "fila" || id === "leads"');
    expectSourceContains(source, 'id !== "leads"');
    expectSourceContains(source, "data-[highlighted]:bg-surface-2");
  });

  it("renders every queue counter as a blue badge with contrasting text", () => {
    expectSourceContains(
      source,
      "flex h-10 min-w-max grow shrink-0 items-center justify-center gap-1 whitespace-nowrap",
    );
    expectSourceContains(source, '<span className="whitespace-nowrap">{t.label}</span>');
    expectSourceContains(source, "inline-flex h-4 min-w-4 shrink-0");
    expectSourceContains(source, "rounded-full bg-primary");
    expectSourceContains(source, "font-sans text-[9px] font-semibold leading-none tabular-nums");
    expectSourceContains(source, "px-1 font-mono text-[9px]", false);
    expectSourceContains(source, "text-primary-foreground");
    expectSourceContains(source, '{listError?"—":counts[t.id]}');
  });

  it("associates Nova Conversa only with the Chat send permission", () => {
    expect(
      source.match(/const canStartConversation = canStartActiveConversation\(permissions\);/g),
    ).toHaveLength(2);
    expectSourceContains(
      source,
      'canStartActiveConversation(permissions) && permissions.includes("contacts.read")',
      false,
    );
    expectSourceContains(source, "crmApi.listContactsForMessagePicker");
  });

  it("separa o horário da coluna de conteúdo dos cards de conversa", () => {
    expectSourceContains(
      source,
      "grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-start gap-x-2",
    );
    expectSourceContains(source, 'className="flex items-center justify-between gap-2"', false);
    expectSourceContains(source, 'className="mx-auto mt-0.5 h-3.5 w-3.5 text-primary"');
  });
});
