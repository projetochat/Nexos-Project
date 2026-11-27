// @vitest-environment jsdom
import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ApiQuickReply } from "./trixus-api";

const api = vi.hoisted(() => ({ create: vi.fn(), update: vi.fn() }));
vi.mock("@/lib/trixus-api", () => ({
  quickReplyApi: api,
  crmApi: { listContactCustomFields: async () => [] },
}));
vi.mock("@/components/app-shell", () => ({ AppShell: () => null }));
// Editor tests exercise cursor insertion and callback wiring, independently of the
// vendor picker's lazy custom-element/layout lifecycle (not provided by jsdom).
vi.mock("@/components/emoji-library", () => ({
  EmojiLibrary: ({
    onSelect,
    disabled,
  }: {
    onSelect: (emoji: string) => void;
    disabled?: boolean;
  }) => (
    <button
      type="button"
      aria-label="Inserir emoji 😊"
      disabled={disabled}
      onClick={() => onSelect("😊")}
    >
      😊
    </button>
  ),
}));
vi.mock("@/lib/perms", () => ({ useChatPerms: () => ({}) }));
import { QuickReplyEditor } from "../routes/chat.mensagens-rapidas";

const initial = {
  id: "reply",
  atalho: "/teste",
  texto: "Primeira",
  departmentId: null,
  messages: [{ text: "Primeira" }, { text: "Segunda" }],
  close_on_send: true,
} as ApiQuickReply;
let root: Root;
const click = async (button: Element) =>
  act(async () => {
    (button as HTMLButtonElement).click();
  });
const button = (text: string) =>
  [...document.querySelectorAll("button")].find((element) => element.textContent?.trim() === text)!;
const texts = () => [...document.querySelectorAll("textarea")].map((element) => element.value);

describe("quick reply editor", () => {
  it("keeps letters and numbers in the shortcut and removes unsupported characters", async () => {
    await act(async () =>
      root.render(
        <QuickReplyEditor
          open
          initial={initial}
          existingReplies={[]}
          onClose={() => {}}
          onSaved={() => {}}
        />,
      ),
    );
    const shortcut = document.querySelector('input[maxlength="40"]') as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
        shortcut,
        "Status 2026!",
      );
      shortcut.dispatchEvent(new Event("input", { bubbles: true }));
    });

    expect(shortcut.value).toBe("status2026");
    expect(document.body.textContent).toContain("Somente letras, números e hífen");
    await click(button("Salvar alterações"));
    expect(api.update).toHaveBeenCalledWith(
      "reply",
      expect.objectContaining({ shortcut: "status2026" }),
    );
  });

  it("caps the sequence at ten and re-enables adding after removal", async () => {
    await act(async () =>
      root.render(
        <QuickReplyEditor
          open
          initial={initial}
          existingReplies={[]}
          onClose={() => {}}
          onSaved={() => {}}
        />,
      ),
    );
    for (let i = 0; i < 8; i++) await click(button("Adicionar mensagem"));
    expect(texts()).toHaveLength(10);
    expect((button("Adicionar mensagem") as HTMLButtonElement).disabled).toBe(true);
    expect(document.body.textContent).toContain("Número máximo de mensagens atingido");
    await click(document.querySelectorAll('[aria-label="Remover mensagem"]')[9]);
    expect((button("Adicionar mensagem") as HTMLButtonElement).disabled).toBe(false);
    expect(document.body.textContent).not.toContain("Número máximo de mensagens atingido");
  });

  it("inserts a variable at the cursor of the active message and defaults to keeping the conversation open", async () => {
    await act(async () =>
      root.render(
        <QuickReplyEditor
          open
          initial={null}
          existingReplies={[]}
          onClose={() => {}}
          onSaved={() => {}}
        />,
      ),
    );
    expect(
      document
        .querySelector('[role="switch"][aria-label="Encerrar conversa"]')
        ?.getAttribute("aria-checked"),
    ).toBe("false");
    const activeSwitch = document.querySelector('[role="switch"][aria-label="Ativo"]');
    const closeSwitch = document.querySelector('[role="switch"][aria-label="Encerrar conversa"]');
    expect(closeSwitch?.className).toBe(activeSwitch?.className);
    expect(document.querySelector('[aria-label="Tipo de mídia"]')).not.toBeNull();
    expect(document.querySelector('[aria-label="Abrir opções de anexo"]')).toBeNull();
    await click(button("Adicionar mensagem"));
    const second = document.querySelectorAll("textarea")[1];
    await act(async () => second.focus());
    await click(document.querySelectorAll('[aria-label="Inserir variável"]')[1]);
    expect(document.querySelector('[aria-label="Variáveis disponíveis"]')).not.toBeNull();
    expect(
      document.querySelector('[aria-label*="Nome do contato"]')?.getAttribute("aria-label"),
    ).toContain("Nome do contato");
    await click(button("{{contato.nome}}"));
    expect(texts()).toEqual(["", "{{contato.nome}}"]);
  });

  it("inserts an emoji at the cursor of the selected message before the variables button", async () => {
    await act(async () =>
      root.render(
        <QuickReplyEditor
          open
          initial={initial}
          existingReplies={[]}
          onClose={() => {}}
          onSaved={() => {}}
        />,
      ),
    );
    const second = document.querySelectorAll("textarea")[1];
    await act(async () => {
      second.focus();
      second.setSelectionRange(3, 3);
    });
    const emojiButton = document.querySelectorAll('[aria-label="Inserir emoji"]')[1];
    const variablesButton = document.querySelectorAll('[aria-label="Inserir variável"]')[1];
    expect(
      emojiButton.compareDocumentPosition(variablesButton) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    await click(emojiButton);
    expect(document.querySelector('[aria-label="Biblioteca de emojis"]')).not.toBeNull();
    const smilingEmoji = Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find(
      (item) => item.getAttribute("aria-label") === "Inserir emoji 😊",
    )!;
    await click(smilingEmoji);
    expect(texts()).toEqual(["Primeira", "Seg😊unda"]);
  });
  it("shows and removes recorded audio with the same segmented footer", async () => {
    const withAudio = {
      ...initial,
      messages: [
        {
          text: "Mensagem com áudio",
          attachment: {
            fileName: "audio-123.webm",
            mimeType: "audio/webm",
            size: 123,
            dataUrl: "data:audio/webm;base64,AA==",
          },
        },
      ],
    } as ApiQuickReply;
    await act(async () =>
      root.render(
        <QuickReplyEditor
          open
          initial={withAudio}
          existingReplies={[]}
          onClose={() => {}}
          onSaved={() => {}}
        />,
      ),
    );

    expect(document.body.textContent).toContain("Áudio gravado.");
    await click(document.querySelector('[aria-label="Remover áudio"]')!);
    expect(document.body.textContent).not.toContain("Áudio gravado.");
    expect(document.querySelector('[aria-label="Gravar áudio"]')).not.toBeNull();
  });
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.clearAllMocks();
    api.create.mockImplementation(async (data) => ({ ...initial, ...data }));
    api.update.mockImplementation(async (_id, data) => ({ ...initial, ...data }));
    const host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    document.body.innerHTML = "";
  });

  it("adds and removes messages while preserving sequence order", async () => {
    await act(async () =>
      root.render(
        <QuickReplyEditor
          open
          initial={initial}
          existingReplies={[]}
          onClose={() => {}}
          onSaved={() => {}}
        />,
      ),
    );
    expect(texts()).toEqual(["Primeira", "Segunda"]);
    await click(button("Adicionar mensagem"));
    expect(texts()).toEqual(["Primeira", "Segunda", ""]);
    await click(document.querySelectorAll('[aria-label="Remover mensagem"]')[2]);
    expect(document.querySelector('[aria-label="Mover para cima"]')).toBeNull();
    expect(document.querySelector('[aria-label="Mover para baixo"]')).toBeNull();
    expect(texts()).toEqual(["Primeira", "Segunda"]);
    expect(document.querySelector("details")).toBeNull();
    expect(document.querySelectorAll('[aria-label="Tipo de mídia"]')).toHaveLength(2);
    expect(document.querySelector('[aria-label="Anexar arquivo à mensagem 1"]')).not.toBeNull();
    await click(document.querySelectorAll('[aria-label="Selecionar gravação de áudio"]')[0]);
    expect(document.querySelector('[aria-label="Gravar áudio"]')).not.toBeNull();
    await click(button("Salvar alterações"));
    expect(api.update).toHaveBeenCalledWith(
      "reply",
      expect.objectContaining({
        messages: [{ text: "Primeira" }, { text: "Segunda" }],
        closeOnSend: true,
      }),
    );
  });

  it("duplicates the complete sequence and keeps the original untouched", async () => {
    await act(async () =>
      root.render(
        <QuickReplyEditor
          open
          clone
          initial={initial}
          existingReplies={[initial]}
          onClose={() => {}}
          onSaved={() => {}}
        />,
      ),
    );
    await click(button("Salvar"));
    expect(api.create).toHaveBeenCalledWith(
      expect.objectContaining({
        shortcut: "teste-copia",
        messages: initial.messages,
      }),
    );
    expect(api.update).not.toHaveBeenCalled();
    expect(initial.messages?.map((item) => item.text)).toEqual(["Primeira", "Segunda"]);
  });
});
