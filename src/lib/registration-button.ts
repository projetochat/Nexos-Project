import * as React from "react";
/** Textual form actions use the small size; icon-only record controls keep their own size. */
export function registrationButtonText(node: React.ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (
    React.isValidElement<{
      children?: React.ReactNode;
      className?: string;
      "aria-hidden"?: boolean | string;
    }>(node)
  ) {
    if (
      node.props["aria-hidden"] === true ||
      node.props["aria-hidden"] === "true" ||
      /(?:^|\s)sr-only(?:\s|$)/.test(node.props.className ?? "")
    )
      return "";
    return registrationButtonText(node.props.children);
  }
  if (Array.isArray(node)) return node.map(registrationButtonText).join(" ");
  return "";
}
export function isRegistrationButton(children: React.ReactNode): boolean {
  return /^(?:config\.|conf\.|configuração de menu|configurações de menu)|^(?:novo|nova)\b|^(?:importar|importando|exportar|exportando|atualizar|atualizando|validando|processando|carregando|gravando|enviar|enviando|agendar|agendando|criando|verificando|reativando|desativando|finalizar|próxima|próximo|anterior|testar|abrir|ver|editar|duplicar|visualizar|restaurar|aplicar|remover|avançar|voltar|tentar novamente|cancelar|salvar|salvando|excluir|excluindo|confirmar|fechar|registrar|reativar|desativar|continuar|criar|cadastrar|cadastrando|adicionar|concluir)(?:\b|…)/i.test(
    registrationButtonText(children).trim(),
  );
}

/** Pass the real edit mode; clones/drafts are new records, even if they carry source data. */
export function registrationSaveLabel(editing: boolean): "Salvar" | "Salvar alterações" {
  return editing ? "Salvar alterações" : "Salvar";
}
