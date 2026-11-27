import { expectSourceContains } from "@/lib/testing/source-code-contract";
import { readUiContractSource as readFileSync } from "@/lib/testing/read-ui-contract-source";
import { describe, expect, it } from "vitest";

const contacts = readFileSync(new URL("./contatos.tsx", import.meta.url), "utf8");
const campaigns = readFileSync(new URL("./campanhas.tsx", import.meta.url), "utf8");
const inbox = readFileSync(new URL("./inbox.$conversationId.tsx", import.meta.url), "utf8");
const orchestrator = readFileSync(
  new URL("../components/active-conversation-orchestrator.tsx", import.meta.url),
  "utf8",
);

describe("inactive contact operational UI", () => {
  it("blocks all centralized active-conversation entries", () => {
    expectSourceContains(orchestrator, "request?.contact.active !== false");
    expectSourceContains(orchestrator, "Reative o contato antes de iniciar uma conversa.");
    expectSourceContains(contacts, "Contato inativo — reative para abrir uma conversa");
    expectSourceContains(contacts, "disabled={contact.active===false}");
    expectSourceContains(contacts, "onCheckedChange={setActive}");
    expectSourceContains(contacts, "active,");
    expectSourceContains(contacts, "const saveLabel = registrationSaveLabel(Boolean(initial))");
    const labels = readFileSync(new URL("../lib/registration-button.ts", import.meta.url), "utf8");
    expectSourceContains(labels, "Salvar alterações");
    expectSourceContains(labels, "Salvar");
  });

  it("removes inactive contacts from the campaign selector", () => {
    expectSourceContains(campaigns, ".filter((contact) => contact.active !== false)");
  });

  it("shows the inactive warning and protects the composer", () => {
    expectSourceContains(inbox, "Contato inativo — as mensagens recebidas continuam registradas");
    expectSourceContains(
      inbox,
      'type DisabledReason = "closed" | "standby" | "lead" | "not-mine" | "inactive" | null',
    );
    expectSourceContains(inbox, 'disabledReason === "inactive"');
  });
});
