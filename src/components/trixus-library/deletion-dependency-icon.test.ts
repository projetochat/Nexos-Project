import { describe, it, expect } from "vitest";
import {
  Users,
  History,
  MessagesSquare,
  Tag,
  Ticket,
  Network,
  Paperclip,
  MessageSquare,
  ClipboardCheck,
  Braces,
  ListFilter,
} from "lucide-react";
import { deletionDependencyIcon } from "./deletion-dependency-icon";
describe("dependency icons", () => {
  it.each([
    ["contacts", "Contatos vinculados", Users],
    ["conversation-history", "Históricos de conversas", History],
    ["active-conversations", "Conversa ativa", MessagesSquare],
    ["tags", "Etiquetas", Tag],
    ["tickets", "Chamados", Ticket],
    ["department", "Departamento vinculado", Network],
    ["values", "Valores preenchidos", ListFilter],
    ["templates", "Conteúdos que usam a variável", Braces],
    ["attachment", "Anexo incorporado", Paperclip],
    ["attachments", "Anexos", Paperclip],
    ["comments", "Comentários", MessageSquare],
    ["approvals", "Aprovações", ClipboardCheck],
    ["messages", "Mensagens existentes no histórico", MessagesSquare],
  ])("matches %s to its affected screen", (id, label, icon) => {
    expect(deletionDependencyIcon(id as string, label as string)).toBe(icon);
  });
});
