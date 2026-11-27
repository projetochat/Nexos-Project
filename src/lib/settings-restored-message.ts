import { createElement, type ReactElement } from "react";

/** Shared restoration feedback, with only the quoted tab name emphasized. */
export function settingsRestoredMessage(tab: string): ReactElement {
  return createElement(
    "span",
    null,
    'Configuração "',
    createElement("strong", { className: "font-bold" }, tab),
    '" restaurados para o padrão do sistema.',
  );
}
