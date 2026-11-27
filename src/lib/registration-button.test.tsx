// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { it, expect } from "vitest";
import { isRegistrationButton } from "./registration-button";
it("classifies save suffixes, dashboard/menu commands and pending states as textual actions", () => {
  for (const text of [
    "Salvar",
    "Salvar alterações",
    "Salvar nome",
    "Salvar senha",
    "Salvar configuração",
    "Novo Contato",
    "Cancelar",
    "Excluir",
    "Importar / Exportar",
    "Atualizar",
    "Atualizando...",
    "Config. Dashboard",
    "Configuração de Menu",
    "Validando conexão...",
  ])
    expect(isRegistrationButton(text), text).toBe(true);
});
it("classifies icon plus visible action text without treating the icon as a label", () => {
  expect(
    isRegistrationButton(
      <>
        <svg aria-hidden="true" />
        <span>Salvar alterações</span>
      </>,
    ),
  ).toBe(true);
  expect(isRegistrationButton(<svg />)).toBe(false);
});
it("keeps icon controls with screen-reader-only labels outside contextual sizing", () => {
  expect(
    isRegistrationButton(
      <>
        <svg />
        <span className="sr-only">Fechar</span>
      </>,
    ),
  ).toBe(false);
  expect(isRegistrationButton(<span aria-hidden="true">Salvar</span>)).toBe(false);
});
it("preserves input choices and explicit size demonstrations", () => {
  for (const text of ["Selecione...", "Todas", "Pequeno", "Médio", "Grande"])
    expect(isRegistrationButton(text), text).toBe(false);
});

import { Button } from "../components/ui-kit";
it("marks legacy record icons without sizing textual headers, photos or final confirmations", async () => {
  const icon = <svg />;
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  try {
    await React.act(() =>
      root.render(
        <>
          <Button title="Duplicar" size="sm">
            {icon}
          </Button>
          <Button title="Editar">{icon}</Button>
          <Button title="Nova conversa">{icon}Nova conversa</Button>
          <Button title="Visualizar foto" size="icon">
            {icon}
          </Button>
          <Button title="Excluir" data-confirm-action>
            {icon}
          </Button>
        </>,
      ),
    );
    const buttons = host.querySelectorAll("button");
    expect(buttons[0].getAttribute("data-record-control")).toBe("true");
    expect(buttons[1].getAttribute("data-icon-only")).toBe("true");
    expect(buttons[2].hasAttribute("data-record-control")).toBe(false);
    expect(buttons[3].hasAttribute("data-record-control")).toBe(false);
    expect(buttons[4].hasAttribute("data-record-control")).toBe(false);
  } finally {
    await React.act(() => root.unmount());
    host.remove();
  }
});
