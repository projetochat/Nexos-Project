import { brandedEmail, emailDetailPanel } from "../email/branded-email";
export function taskTestEmailHtml(reference: string, sentAt: string) {
  return brandedEmail({
    category: "TESTE DE CONEXÃO SMTP",
    title: "Sua configuração de e-mail foi testada.",
    logoUrl: "cid:trixus-test-logo",
    bodyHtml: `<p>Olá! Este e-mail foi enviado pelo Trixus para testar a conexão com o servidor SMTP configurado.</p><p>Se você está lendo esta mensagem, o teste chegou a este endereço.</p>${emailDetailPanel(
      [
        ["Data e hora (UTC)", sentAt],
        ["Referência", reference],
      ],
    )}`,
    note: "Mensagem automática de teste. Não é necessário responder.",
  });
}
