import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => () => ({}),
  lazyRouteComponent: () => () => null,
}));
import { AtendenteForm } from "./atendentes";
import { EtiquetaForm } from "@/modules/directory/tags";
import { ReadonlyAttachment } from "@/components/trixus-library/readonly-attachment";
import { renderToStaticMarkup } from "react-dom/server";
async function checkView(
  element: (close: () => void, save: () => void) => React.ReactNode,
  values: string[],
) {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const close = vi.fn(),
    save = vi.fn();
  try {
    await React.act(async () =>
      root.render(
        <QueryClientProvider
          client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
        >
          {element(close, save)}
        </QueryClientProvider>,
      ),
    );
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog).not.toBeNull();
    for (const value of values) expect(dialog.textContent).toContain(value);
    expect(dialog.querySelector('input,select,textarea,[role="switch"]')).toBeNull();
    expect(dialog.textContent).not.toContain("Senha protegida");
    expect(dialog.textContent).not.toContain("Salvar alterações");
    const button = Array.from(dialog.querySelectorAll("button")).find(
      (button) => button.textContent === "Fechar",
    )!;
    await React.act(async () => button.click());
    expect(close).toHaveBeenCalledOnce();
    expect(save).not.toHaveBeenCalled();
  } finally {
    await React.act(async () => root.unmount());
    host.remove();
  }
}
it("presents attendant identity and status as values without password or editing controls", async () => {
  const initial = {
    id: "member",
    userId: "user",
    nome: "Pessoa teste",
    email: "pessoa@example.test",
    cargo: "Atendente",
    perfilId: "agent",
    perfilKey: "agent",
    status: "offline" as const,
    csat: 0,
    emAtendimento: 0,
    resolvidas: 0,
    ativo: false,
  };
  await checkView(
    (onClose, onSubmit) => (
      <AtendenteForm
        open
        readOnly
        initial={initial}
        atendentes={[initial]}
        perfis={[{ id: "agent", nome: "Atendente" }]}
        onClose={onClose}
        onSubmit={onSubmit}
      />
    ),
    ["Pessoa teste", "pessoa@example.test", "Inativo", "Atendente"],
  );
});
it("preserves tag note, colour and sound configuration as read-only values", async () => {
  const tag = {
    id: "tag",
    nome: "Urgente",
    descricao: "Retorno prioritário",
    cor: "#ef4444",
    active: true,
    notifyOnNewConversation: true,
  };
  await checkView(
    (onClose, onSubmit) => (
      <EtiquetaForm
        open
        readOnly
        initial={tag}
        tags={[tag]}
        onClose={onClose}
        onSubmit={async () => onSubmit()}
      />
    ),
    ["Urgente", "Retorno prioritário", "#ef4444", "Aviso sonoro", "Sim"],
  );
});
it("preserves attachment metadata without creating upload controls or unsafe previews", () => {
  const attachment = {
    fileName: "manual.svg",
    mimeType: "image/svg+xml",
    size: 20,
    dataUrl: "data:image/svg+xml;base64,PHN2Zz4=",
  };
  const html = renderToStaticMarkup(<ReadonlyAttachment attachment={attachment} />);
  expect(html).toContain("manual.svg");
  expect(html).toContain("image/svg+xml");
  expect(html).not.toContain("<img");
  expect(html).not.toContain("<input");
});
