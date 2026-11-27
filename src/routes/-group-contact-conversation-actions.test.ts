import { readUiContractSource as readFileSync } from "@/lib/testing/read-ui-contract-source";
import { describe, expect, it } from "vitest";

const groupsSource = readFileSync(new URL("./grupos.tsx", import.meta.url), "utf8");
const contactsSource = readFileSync(new URL("./contatos.tsx", import.meta.url), "utf8");
const historySource = readFileSync(new URL("./-historico-page.tsx", import.meta.url), "utf8");

const conversationHover =
  "hover:!border-primary hover:!bg-primary hover:!text-primary-foreground focus-visible:!border-primary focus-visible:!bg-primary focus-visible:!text-primary-foreground";

describe("ações de conversa em grupos e contatos", () => {
  it("reutiliza o hover azul sólido do Histórico", () => {
    expect(historySource).toContain(conversationHover);
    expect(groupsSource.match(new RegExp(conversationHover, "g"))).toHaveLength(2);
    expect(contactsSource.match(new RegExp(conversationHover, "g"))).toHaveLength(1);
  });

  it("usa nos grupos o mesmo ícone de iniciar conversa usado em contatos", () => {
    expect(contactsSource).toContain('<RecordAction data-new-conversation icon={<MessageSquarePlus />}');
    expect(groupsSource).toContain('<RecordAction icon={<MessageSquarePlus/>} label="Abrir conversa"');
    expect(groupsSource).toContain('<MessageSquarePlus className=');
    expect(groupsSource).not.toContain("MessageSquareMore");
  });

  it("aplica o hover destrutivo completo ao botão Sair do grupo", () => {
    expect(groupsSource).toContain('<RecordAction icon={<LogOut/>} label="Sair do grupo" danger');
    const sharedAction = readFileSync(new URL("../components/trixus-library/record-action.tsx", import.meta.url), "utf8");
    expect(sharedAction).toContain("danger");
    expect(sharedAction).toContain("hover:border-destructive/40 hover:bg-destructive/10 hover:text-destructive");
  });
});
