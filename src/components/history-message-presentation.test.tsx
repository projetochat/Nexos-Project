// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { messageApi, type ApiMessage } from "@/lib/trixus-api";
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => () => ({}),
  lazyRouteComponent: () => () => null,
  useNavigate: () => vi.fn(),
}));
vi.mock("../routes/contatos", () => ({ ContactFormModal: () => null, contactPayload: vi.fn() }));
vi.mock("@/components/app-shell", () => ({ AppShell: () => null, AppShellFull: () => null }));
vi.mock("@/lib/session", () => ({
  CUSTOMER_PORTAL_DASHBOARD_PATH: "/portal-cliente/dashboard",
  CUSTOMER_PORTAL_TICKETS_PATH: "/portal-cliente/chamados",
  useSession: (selector: (state: unknown) => unknown) =>
    selector({ user: { id: "viewer", chatBubbleColor: null, chatBubbleTextColor: null } }),
}));
vi.mock("@/lib/trixus-api", () => ({
  messageApi: { downloadMedia: vi.fn(async () => new Blob(["media"])), recoverMedia: vi.fn() },
}));
import { MessageBubble } from "../routes/chat.$conversationId";
it("preserves formatting, renders media, positions reactions outside and keeps history read-only", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  URL.createObjectURL = vi.fn(() => "blob:isolated-media");
  URL.revokeObjectURL = vi.fn();
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const base = {
    id: "one",
    conversation_id: "history",
    sender: "contact",
    direction: "inbound",
    type: "text",
    content: "*Nome:*\n\nLinha 1\n_Linha 2_",
    created_at: "2026-09-22T12:00:00Z",
    reactions: [{ id: "r", emoji: "👍" }],
  } as ApiMessage;
  const render = async (message: ApiMessage) => {
    await React.act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <MessageBubble
            mediaAccessAllowed
            m={message}
            agents={[]}
            contactName="Contato"
            connectionName="WhatsApp VOCICAL"
            connectionAvatarUrl="https://example.test/whatsapp-instance.png"
            galleryImages={[]}
            readOnly
          />
        </QueryClientProvider>,
      );
    });
  };
  const renderSystemLog = async (content: string, conversationOriginatedAsLead = false) => {
    await React.act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <MessageBubble
            mediaAccessAllowed
            m={
              {
                ...base,
                id: `system-${content}`,
                type: "system",
                content,
                author_name: "Natã Rabelo",
                created_at: new Date(2026, 8, 27, 14, 30).toISOString(),
              } as ApiMessage
            }
            agents={[]}
            contactName="Contato"
            conversationOriginatedAsLead={conversationOriginatedAsLead}
            galleryImages={[]}
            readOnly
          />
        </QueryClientProvider>,
      );
    });
  };
  try {
    await render(base);
    const bubble = host.querySelector('[data-message-id="one"] [tabindex="0"]')!;
    expect(bubble.className).toContain("md:max-w-[50%]");
    const timestamp = bubble.querySelector(".font-mono")!;
    expect(timestamp.className).toContain("whitespace-nowrap");
    expect(timestamp.querySelector(".block")).toBeNull();
    expect(host.querySelector("strong")?.textContent).toBe("Nome:");
    expect(host.querySelector("em")?.textContent).toBe("Linha 2");
    expect(host.textContent).toContain("\n\nLinha 1\n");
    expect(host.querySelector('[aria-label="Reações da mensagem"]')?.className).toContain(
      "absolute -bottom-3",
    );
    expect(host.querySelector('[aria-label="Ações da mensagem"]')).toBeNull();

    await render({
      ...base,
      content: "CBA",
      original_content: "ABC",
      edited_at: "2026-09-22T12:05:00Z",
      reactions: [],
    } as ApiMessage);
    const originalEditedContent = host.querySelector("[data-original-edited-content]")!;
    const currentEditedContent = host.querySelector("[data-current-edited-content]")!;
    expect(originalEditedContent.textContent).toBe("(editada)ABC");
    expect(originalEditedContent.className).toContain("text-muted-foreground");
    expect(currentEditedContent.textContent).toBe("CBA");
    expect(
      originalEditedContent.compareDocumentPosition(currentEditedContent) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    await render({
      ...base,
      id: "outbound-text",
      sender: "agent",
      direction: "outbound",
      status: "read",
      reactions: [],
    } as ApiMessage);
    const outboundBubble = host.querySelector('[data-message-id="outbound-text"] [tabindex="0"]')!;
    expect(outboundBubble.getAttribute("data-outbound-message")).toBe("true");
    expect((outboundBubble as HTMLElement).style.backgroundColor).toBe("rgb(208, 235, 254)");
    expect((outboundBubble as HTMLElement).style.color).toBe("rgb(15, 23, 42)");
    expect(outboundBubble.className).not.toContain("bg-gradient-brand");

    await render({
      ...base,
      id: "outbound-contact",
      sender: "agent",
      direction: "outbound",
      type: "document",
      content: "[contato]",
      reactions: [],
      media_data: {
        file_name: "contato.vcf",
        mime_type: "text/vcard",
        state: "ready",
        size: 42,
        caption: null,
        width: null,
        height: null,
        checksum: null,
      },
    } as ApiMessage);
    await React.act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const outboundContact = host.querySelector(
      '[data-message-id="outbound-contact"] [aria-label^="Conversar com"]',
    )?.parentElement;
    expect(outboundContact?.className).toContain("bg-primary");
    expect(outboundContact?.className).not.toContain("bg-[#D0EBFE]");

    await render({
      ...base,
      id: "inbound-contact",
      type: "document",
      content: "[contato]",
      reactions: [],
      media_data: {
        file_name: "contato.vcf",
        mime_type: "text/vcard",
        state: "ready",
        size: 42,
        caption: null,
        width: null,
        height: null,
        checksum: null,
      },
    } as ApiMessage);
    await React.act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const inboundContact = host.querySelector(
      '[data-message-id="inbound-contact"] [aria-label^="Conversar com"]',
    )?.parentElement;
    expect(inboundContact?.className).toContain("border-2");
    expect(inboundContact?.className).toContain("border-primary");
    expect(inboundContact?.className).toContain("bg-white");

    await render({
      ...base,
      reactions: ["👍", "👍", "❤️", "😂", "😮", "🙏", "🔥"].map((emoji, index) => ({
        id: String(index),
        emoji,
      })),
    } as ApiMessage);
    const badge = host.querySelector('[aria-label="Reações da mensagem"]')!;
    expect(badge.querySelectorAll("span")).toHaveLength(4);
    expect(
      [...badge.querySelectorAll("span")].map((item) => item.getAttribute("aria-label")),
    ).toContain("👍: 2");
    expect(badge.querySelector('[aria-label="7 reações no total"]')?.textContent).toBe("7");
    expect(badge.className).toContain("max-w-32");
    expect(badge.className).toContain("overflow-hidden");
    expect(badge.getAttribute("title")).toContain("🔥 1");
    for (const [type, tag] of [
      ["image", "img"],
      ["video", "video"],
      ["audio", "audio"],
    ] as const) {
      await render({
        ...base,
        type,
        media_data: { file_name: "arquivo", state: "ready" },
      } as ApiMessage);
      expect(host.querySelector(`${tag}[src="blob:isolated-media"]`)).not.toBeNull();
    }
    await render({
      ...base,
      type: "audio",
      content: "[áudio]",
      media_data: { file_name: "audio.ogg", state: "ready" },
    } as ApiMessage);
    expect(host.querySelector('[data-avatar-slot="spacer"]')?.className).toContain("w-[30px]");

    await render({
      ...base,
      type: "image",
      content: "[figurinha]",
      sticker: true,
      media_data: { file_name: "sticker.webp", mime_type: "image/webp", state: "ready" },
    } as ApiMessage);
    await React.act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const stickerMedia = host.querySelector('[data-sticker-media="true"]');
    expect(host.querySelector('img[alt="Figurinha"]')).not.toBeNull();
    expect(host.textContent).not.toContain("[figurinha]");
    expect(stickerMedia?.className).not.toContain("border");
    expect(stickerMedia?.closest('[tabindex="0"]')?.className).toContain("bg-transparent");

    await render({
      ...base,
      content: "https://www.instagram.com/reel/example",
      link_preview: {
        url: "https://www.instagram.com/reel/example",
        title: "7 dias só carne",
        description: "Conteúdo compartilhado no Instagram",
        thumbnail_data_url: "data:image/jpeg;base64,/9j/2Q==",
      },
    } as ApiMessage);
    const previewLink = host.querySelector('[aria-label="Abrir preview de instagram.com"]');
    expect(previewLink?.getAttribute("rel")).toBe("noopener noreferrer");
    expect(previewLink?.getAttribute("target")).toBe("_blank");
    expect(host.textContent).toContain("7 dias só carne");
    expect(host.textContent).toContain("instagram.com");
    expect(host.querySelector('img[alt="Imagem de prévia do link"]')).not.toBeNull();
    expect(host.querySelector('a[href="https://www.instagram.com/reel/example"]')).not.toBeNull();

    await render({
      ...base,
      type: "document",
      media_data: {
        file_name: "relatorio.pdf",
        mime_type: "application/pdf",
        size: 2048,
        state: "ready",
      },
    } as ApiMessage);
    expect(host.textContent).toContain("relatorio.pdf");
    expect(host.textContent).toContain("2 KB");
    expect(host.querySelector('[aria-label="Visualizar relatorio.pdf"]')).not.toBeNull();
    expect(host.querySelector('[aria-label="Baixar relatorio.pdf"]')).not.toBeNull();

    await render({
      ...base,
      type: "document",
      media_data: {
        file_name: "documentos.zip",
        mime_type: "application/zip",
        state: "ready",
      },
    } as ApiMessage);
    expect(host.querySelector('[aria-label="Visualizar documentos.zip"]')).toBeNull();
    expect(host.querySelector('[aria-label="Baixar documentos.zip"]')).not.toBeNull();

    await render({
      ...base,
      type: "document",
      media_data: {
        file_name: "arquivo-antigo.zip",
        mime_type: "application/zip",
        state: "failed",
      },
    } as ApiMessage);
    expect(host.textContent).toContain("arquivo-antigo.zip");
    expect(host.textContent).toContain("Arquivo não armazenado");
    expect(
      (host.querySelector('[aria-label="Baixar arquivo-antigo.zip"]') as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    await render({ ...base, deleted_for_everyone: true });
    const inboundDeleted = host.querySelector('[data-message-id="one"] [data-deleted-message]')!;
    const inboundDeletedContent = inboundDeleted.previousElementSibling!;
    expect(inboundDeleted.textContent).toBe("Mensagem apagada");
    expect(inboundDeleted.className).toContain("text-red-500");
    expect(inboundDeleted.querySelector("svg")?.getAttribute("class")).toContain("text-red-500");
    expect(inboundDeletedContent.className).toContain("opacity-50");
    expect(inboundDeletedContent.textContent).toContain("Linha 1");
    expect(
      inboundDeletedContent.compareDocumentPosition(inboundDeleted) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(host.textContent).not.toContain("Esta mensagem foi apagada");

    await render({
      ...base,
      id: "outbound-deleted",
      sender: "agent",
      direction: "outbound",
      deleted_for_everyone: true,
    } as ApiMessage);
    const outboundDeleted = host.querySelector(
      '[data-message-id="outbound-deleted"] [data-deleted-message]',
    )!;
    const outboundDeletedContent = outboundDeleted.previousElementSibling!;
    expect(outboundDeleted.textContent).toBe("Mensagem apagada");
    expect(outboundDeleted.className).toContain("text-red-500");
    expect(outboundDeleted.querySelector("svg")?.getAttribute("class")).toContain("text-red-500");
    expect(outboundDeletedContent.className).toContain("opacity-50");
    expect(outboundDeletedContent.textContent).toContain("Linha 1");

    await render({ ...base, type: "video", forwarded: true });
    expect(host.querySelector('[aria-label="Mensagem encaminhada"]')?.textContent).toContain(
      "Encaminhada",
    );

    await render({ ...base, forwarded: false });
    expect(host.querySelector('[aria-label="Mensagem encaminhada"]')).toBeNull();

    await render({
      ...base,
      sender: "agent",
      direction: "outbound",
      author_id: "agent-real",
      author_name: "Atendente real",
      author_avatar_url: "https://example.test/agent.png",
      outbound_origin: "trixus",
    } as ApiMessage);
    expect(host.querySelector('img[alt="Atendente real"]')?.getAttribute("src")).toBe(
      "https://example.test/agent.png",
    );

    await render({
      ...base,
      sender: "agent",
      direction: "outbound",
      author_name: null,
      author_avatar_url: null,
      outbound_origin: "external",
    } as ApiMessage);
    expect(host.querySelector('img[alt="WhatsApp VOCICAL"]')?.getAttribute("src")).toBe(
      "https://example.test/whatsapp-instance.png",
    );

    await render({
      ...base,
      sender: "agent",
      direction: "outbound",
      type: "audio",
      content: "[áudio]",
      media_data: { file_name: "audio.ogg", state: "ready" },
      author_id: "agent-real",
      author_name: "Atendente real",
      author_avatar_url: "https://example.test/agent.png",
      outbound_origin: "trixus",
    } as ApiMessage);
    expect(host.querySelector('img[alt="Atendente real"]')?.getAttribute("src")).toBe(
      "https://example.test/agent.png",
    );

    await render({
      ...base,
      sender: "agent",
      direction: "outbound",
      type: "image",
      content: "[imagem]",
      media_data: { file_name: "imagem.png", state: "failed" },
      author_id: "agent-real",
      author_name: "Atendente real",
      author_avatar_url: "https://example.test/agent.png",
      outbound_origin: "trixus",
    } as ApiMessage);
    expect(host.querySelector('img[alt="Atendente real"]')?.getAttribute("src")).toBe(
      "https://example.test/agent.png",
    );

    await render({
      ...base,
      sender: "agent",
      direction: "outbound",
      type: "audio",
      content: "[áudio]",
      media_data: { file_name: "audio.ogg", state: "ready" },
      outbound_origin: "external",
    } as ApiMessage);
    expect(host.querySelector('img[alt="WhatsApp VOCICAL"]')?.getAttribute("src")).toBe(
      "https://example.test/whatsapp-instance.png",
    );

    await render({
      ...base,
      content: "Ok",
      quoted: {
        message_id: null,
        provider_message_id: "quoted-text",
        content_preview: "oi sm",
        type: "text",
        author_name: "Douglas Rezende",
        media_data: null,
      },
    } as ApiMessage);
    expect(host.textContent).toContain("Douglas Rezende");
    expect(host.textContent).toContain("oi sm");

    await render({
      ...base,
      content: "Blz",
      quoted: {
        message_id: "quoted-audio",
        provider_message_id: "quoted-audio-provider",
        content_preview: "[audio]",
        type: "voice",
        author_name: "Douglas Rezende",
        media_data: { duration_ms: 6_000, state: "ready" },
      },
    } as ApiMessage);
    expect(host.textContent).toContain("Douglas Rezende");
    expect(host.textContent).toContain("Mensagem de voz (0:06)");

    await render({
      ...base,
      content: "Respondendo link",
      quoted: {
        message_id: "quoted-link",
        provider_message_id: "quoted-link-provider",
        content_preview: "https://www.youtube.com/shorts/example",
        type: "text",
        author_name: "Douglas Rezende",
        link_preview: {
          url: "https://www.youtube.com/shorts/example",
          title: "Um Muay Thai",
          description: "Vídeo compartilhado",
          thumbnail_data_url: "data:image/jpeg;base64,/9j/2Q==",
        },
        media_data: null,
      },
    } as ApiMessage);
    expect(host.textContent).toContain("Douglas Rezende");
    expect(host.textContent).toContain("Um Muay Thai");
    expect(host.textContent).toContain("youtube.com");
    expect(host.querySelector('img[alt="Imagem de prévia do link citado"]')).not.toBeNull();

    await render({
      ...base,
      content: "Legal",
      quoted: {
        message_id: "quoted-sticker",
        provider_message_id: "quoted-sticker-provider",
        content_preview: "[figurinha]",
        type: "image",
        author_name: "Douglas Rezende",
        media_data: { mime_type: "image/webp", state: "ready" },
      },
    } as ApiMessage);
    await React.act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(host.querySelector('img[alt="Figurinha citada"]')).not.toBeNull();
    expect(host.textContent).not.toContain("Figurinha");
    expect(host.textContent).toContain("Douglas Rezende");

    await renderSystemLog("Nova conversa (passiva)");
    expect(host.textContent).toContain("NOVA CONVERSA");
    expect(host.textContent).toContain("27.SET.2026 14:30");
    expect(host.textContent).toContain("— 27.SET.2026 14:30");
    const lifecyclePill = [...host.querySelectorAll("span")].find(
      (item) => item.textContent === "NOVA CONVERSA — 27.SET.2026 14:30",
    );
    expect(lifecyclePill).not.toBeNull();
    expect(lifecyclePill?.querySelector("span")).toBeNull();
    expect(host.textContent).not.toContain("PASSIVA");

    await renderSystemLog("Nova lead (passiva)");
    expect(host.textContent).toContain("NOVO LEAD");
    expect(host.textContent).toContain("27.SET.2026 14:30");
    expect(host.textContent).not.toContain("PASSIVA");

    await renderSystemLog("Nova conversa (passiva)", true);
    expect(host.textContent).toContain("NOVO LEAD");
    expect(host.textContent).not.toContain("NOVA CONVERSA");

    await renderSystemLog("Atendimento iniciado (passivo) - protocolo: 000166");
    const passiveStartLog = host.querySelector("[data-service-start-log]")!;
    const passiveLines = [...passiveStartLog.querySelectorAll("p")].map((line) => line.textContent);
    expect(passiveLines).toEqual([
      "ATENDIMENTO INICIADO — 27.SET.2026 14:30",
      "TIPO: PASSIVO — PROTOCOLO: 000166",
      "ATENDENTE: Natã Rabelo",
    ]);
    expect(passiveStartLog.className).toContain("flex-col");
    expect(passiveStartLog.className).toContain("items-center");
    expect(passiveStartLog.className).toContain("justify-center");
    expect(passiveStartLog.className).toContain("text-center");
    expect(passiveStartLog.className).toContain("rounded-full");

    await renderSystemLog("Atendimento iniciado (ativa) - protocolo: 000167");
    const activeLines = [...host.querySelectorAll("[data-service-start-log] p")].map(
      (line) => line.textContent,
    );
    expect(activeLines[1]).toBe("TIPO: ATIVO — PROTOCOLO: 000167");

    await renderSystemLog("Conversa encerrada");
    const closedLog = host.querySelector("[data-service-closed-log]")!;
    const closedLines = [...closedLog.querySelectorAll("p")].map((line) => line.textContent);
    expect(closedLines).toEqual([
      "ATENDIMENTO ENCERRADO — 27.SET.2026 14:30",
      "ATENDENTE: Natã Rabelo",
    ]);
    expect(closedLog.className).toContain("flex-col");
    expect(closedLog.className).toContain("items-center");
    expect(closedLog.className).toContain("justify-center");
    expect(closedLog.className).toContain("text-center");
    expect(closedLog.className).toContain("rounded-full");

    await renderSystemLog("Conversa encerrada - protocolo 000168.");
    expect(
      [...host.querySelectorAll("[data-service-closed-log] p")].map((line) => line.textContent),
    ).toEqual(["ATENDIMENTO ENCERRADO — 27.SET.2026 14:30", "ATENDENTE: Natã Rabelo"]);

    await renderSystemLog("Conversa encerrada via remoção da instância");
    expect(host.querySelector("[data-service-closed-log]")).toBeNull();
    expect(host.textContent).toContain("CONVERSA ENCERRADA VIA REMOÇÃO DA INSTÂNCIA");
  } finally {
    await React.act(async () => root.unmount());
    client.clear();
    host.remove();
  }
});

it("recovers a failed received document only on an explicit click and displays failure", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = vi.spyOn(client, "invalidateQueries");
  const recover = vi.mocked(messageApi.recoverMedia);
  recover.mockReset();
  let finish!: (value: { messageId: string; state: "ready"; recovered: boolean }) => void;
  recover.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const m: ApiMessage = {
    id: "recover-one",
    tenantId: "synthetic-tenant",
    conversation_id: "history",
    author_id: null,
    author_membership_id: null,
    author_name: null,
    type: "document",
    direction: "inbound",
    sender: "contact",
    content: "",
    created_at: "2026-10-27T12:00:00Z",
    updated_at: "2026-10-27T12:00:00Z",
    read_at: null,
    status: "delivered",
    duration_ms: null,
    reactions: [],
    media_data: {
      state: "failed",
      file_name: "recover.pdf",
      mime_type: "application/pdf",
      size: null,
      caption: null,
      width: null,
      height: null,
      checksum: null,
    },
  };
  try {
    await React.act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <MessageBubble
            mediaAccessAllowed
            m={m}
            agents={[]}
            galleryImages={[]}
            contactName="Contato sintético"
            readOnly
          />
        </QueryClientProvider>,
      );
    });
    expect(recover).not.toHaveBeenCalled();
    const button = host.querySelector('[aria-label="Recuperar recover.pdf"]') as HTMLButtonElement;
    expect(button).not.toBeNull();
    await React.act(async () => {
      button.click();
    });
    expect(recover).toHaveBeenCalledWith("history", "recover-one");
    expect(button.disabled).toBe(true);
    await React.act(async () => {
      finish({ messageId: "recover-one", state: "ready", recovered: true });
    });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["trixus", "messages", "history"] });
    expect(button.disabled).toBe(false);
    recover.mockRejectedValueOnce(new Error("Arquivo indisponível na origem."));
    await React.act(async () => {
      button.click();
    });
    expect(host.querySelector('[role="status"]')?.textContent).toBe(
      "Arquivo indisponível na origem.",
    );
  } finally {
    await React.act(async () => root.unmount());
    client.clear();
    host.remove();
  }
});

it("previews only safe document MIME types and keeps other formats downloadable", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const createUrl = vi.fn(() => "blob:isolated-document");
  URL.createObjectURL = createUrl;
  URL.revokeObjectURL = vi.fn();
  const popup = { opener: window, closed: false, close: vi.fn(), location: { replace: vi.fn() } };
  const open = vi.spyOn(window, "open").mockImplementation(() => popup as unknown as Window);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const render = async (mimeType: string, fileName: string) => {
    await React.act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <MessageBubble
            mediaAccessAllowed
            m={
              {
                id: "isolated-xml",
                conversation_id: "isolated-conversation",
                sender: "contact",
                direction: "inbound",
                type: "document",
                content: "",
                created_at: "2026-10-27T12:00:00Z",
                media_data: { mime_type: mimeType, file_name: fileName, state: "ready" },
              } as ApiMessage
            }
            agents={[]}
            contactName="Synthetic contact"
            galleryImages={[]}
            readOnly
          />
        </QueryClientProvider>,
      );
    });
  };
  try {
    for (const mime of [
      "text/xml",
      "application/xml",
      "Application/XML; charset=utf-8",
      "text/html",
      "Text/HTML; charset=utf-8",
      "image/svg+xml",
      "application/javascript",
    ]) {
      for (const extension of ["pdf", "txt", "csv"]) {
        const name = `document.${extension}`;
        await render(mime, name);
        expect(host.querySelector(`[aria-label="Visualizar ${name}"]`)).toBeNull();
        const download = host.querySelector(`[aria-label="Baixar ${name}"]`) as HTMLButtonElement;
        expect(download).not.toBeNull();
        expect(download.disabled).toBe(false);
      }
    }
    for (const mime of ["", "application/octet-stream"]) {
      await render(mime, "document.pdf");
      expect(host.querySelector('[aria-label="Visualizar document.pdf"]')).not.toBeNull();
    }
    await render("application/pdf", "document.pdf");
    const preview = host.querySelector(
      '[aria-label="Visualizar document.pdf"]',
    ) as HTMLButtonElement;
    expect(preview).not.toBeNull();
    for (const type of [
      "text/xml; charset=utf-8",
      "text/html",
      "image/svg+xml",
      "application/octet-stream",
      "",
    ]) {
      vi.mocked(messageApi.downloadMedia).mockResolvedValueOnce(
        new Blob(["<synthetic/>"], { type }),
      );
      await React.act(async () => preview.click());
      expect(messageApi.downloadMedia).toHaveBeenLastCalledWith(
        "isolated-conversation",
        "isolated-xml",
        true,
      );
      expect(open).toHaveBeenLastCalledWith("", "_blank");
      expect(popup.opener).toBeNull();
      expect(popup.close).toHaveBeenCalled();
      expect(popup.location.replace).not.toHaveBeenCalled();
      expect(createUrl).not.toHaveBeenCalled();
      expect(host.textContent).toContain("Este documento está disponível somente para download.");
    }
    open.mockClear();
    vi.mocked(messageApi.downloadMedia).mockClear();
    open.mockReturnValueOnce(null);
    await React.act(async () => preview.click());
    expect(messageApi.downloadMedia).not.toHaveBeenCalled();
    expect(host.textContent).toContain("Permita a abertura de uma nova janela");
    expect(createUrl).not.toHaveBeenCalled();

    let resolveDownload!: (value: Blob) => void;
    vi.mocked(messageApi.downloadMedia).mockImplementationOnce(
      () =>
        new Promise<Blob>((resolve) => {
          resolveDownload = resolve;
        }),
    );
    open.mockClear();
    await React.act(async () => preview.click());
    expect(open).toHaveBeenCalledWith("", "_blank");
    expect(createUrl).not.toHaveBeenCalled();
    const timer = vi.spyOn(window, "setTimeout");
    await React.act(async () =>
      resolveDownload(new Blob(["%PDF-synthetic"], { type: "application/pdf" })),
    );
    expect(popup.location.replace).toHaveBeenLastCalledWith("blob:isolated-document");
    const cleanup = timer.mock.calls.find((call) => call[1] === 30_000)?.[0];
    expect(cleanup).toBeTypeOf("function");
    (cleanup as () => void)();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:isolated-document");
    timer.mockRestore();

    for (const type of ["text/plain", "text/csv"]) {
      vi.mocked(messageApi.downloadMedia).mockResolvedValueOnce(new Blob(["synthetic"], { type }));
      await React.act(async () => preview.click());
      expect(popup.location.replace).toHaveBeenLastCalledWith("blob:isolated-document");
    }
    popup.close.mockClear();
    vi.mocked(messageApi.downloadMedia).mockRejectedValueOnce(
      new Error("Falha de download sintética"),
    );
    await React.act(async () => preview.click());
    expect(popup.close).toHaveBeenCalledOnce();
    expect(host.textContent).toContain("Falha de download sintética");

    popup.close.mockClear();
    vi.mocked(messageApi.downloadMedia).mockResolvedValueOnce(
      new Blob(["%PDF-synthetic"], { type: "application/pdf" }),
    );
    popup.location.replace.mockImplementationOnce(() => {
      throw new Error("Falha de navegação sintética");
    });
    vi.mocked(URL.revokeObjectURL).mockClear();
    await React.act(async () => preview.click());
    expect(popup.close).toHaveBeenCalledOnce();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:isolated-document");
  } finally {
    await React.act(async () => root.unmount());
    client.clear();
    host.remove();
    open.mockRestore();
  }
});

it.each([
  ["image", "image/png", "image.png"],
  ["video", "video/mp4", "video.mp4"],
  ["audio", "audio/mpeg", "audio.mp3"],
  ["voice", "audio/ogg", "voice.ogg"],
  ["document", "application/pdf", "protected.pdf"],
  ["document", "text/vcard", "contact.vcf"],
])(
  "does not acquire %s bytes or quoted media until attendance has a real protocol",
  async (type, mime, name) => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    const download = vi
      .mocked(messageApi.downloadMedia)
      .mockReset()
      .mockResolvedValue(new Blob(["synthetic"]));
    const recover = vi.mocked(messageApi.recoverMedia).mockReset();
    URL.createObjectURL = vi.fn(() => "blob:isolated-started-media");
    URL.revokeObjectURL = vi.fn();
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const message = {
      id: "guarded-media",
      conversation_id: "isolated",
      sender: "contact",
      direction: "inbound",
      type,
      content: "Metadata remains visible",
      created_at: "2026-10-28T12:00:00Z",
      media_data: { file_name: name, mime_type: mime, state: "ready" },
      quoted: {
        message_id: "quoted-image",
        type: "image",
        author_name: "Synthetic contact",
        media_data: { state: "ready" },
      },
    } as ApiMessage;
    const render = async (allowed?: boolean) => {
      await React.act(async () =>
        root.render(
          <QueryClientProvider client={client}>
            <MessageBubble
              m={message}
              mediaAccessAllowed={allowed}
              agents={[]}
              contactName="Synthetic contact"
              galleryImages={[message]}
              readOnly
            />
          </QueryClientProvider>,
        ),
      );
    };
    try {
      // Omitted access fails closed, independent of storage ready state.
      await render();
      expect(host.textContent).toContain("Você não possui acesso a este arquivo");
      // Contact cards keep their existing dedicated presentation instead of rendering raw content.
      if (mime !== "text/vcard") expect(host.textContent).toContain("Metadata remains visible");
      expect(host.textContent).not.toContain("Arquivo não armazenado");
      expect(download).not.toHaveBeenCalled();
      expect(recover).not.toHaveBeenCalled();
      expect(host.querySelector('[aria-label="Ampliar imagem"]')).toBeNull();
      expect(host.querySelector('[aria-label^="Visualizar "]')).toBeNull();
      expect(host.querySelector('[aria-label^="Recuperar "]')).toBeNull();
      const blocked = host.querySelector(
        `[aria-label="Baixar ${name}"]`,
      ) as HTMLButtonElement | null;
      if (type === "document" && mime !== "text/vcard") {
        expect(blocked?.disabled).toBe(true);
        await React.act(async () => blocked!.click());
        expect(download).not.toHaveBeenCalled();
      }
      await render(true);
      expect(download).toHaveBeenCalledWith("isolated", "quoted-image", true);
      if (type !== "document" || mime === "text/vcard") {
        expect(download).toHaveBeenCalledWith("isolated", "guarded-media", true);
      } else {
        expect(
          (host.querySelector(`[aria-label="Baixar ${name}"]`) as HTMLButtonElement).disabled,
        ).toBe(false);
        expect(host.querySelector('[aria-label="Visualizar protected.pdf"]')).not.toBeNull();
      }
    } finally {
      await React.act(async () => root.unmount());
      client.clear();
      host.remove();
    }
  },
);

it("offers failed-document recovery only after the persisted protocol permits media access", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const download = vi.mocked(messageApi.downloadMedia).mockClear();
  const recover = vi
    .mocked(messageApi.recoverMedia)
    .mockReset()
    .mockResolvedValue({ messageId: "failed-guarded", state: "ready", recovered: true });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const message = {
    id: "failed-guarded",
    conversation_id: "isolated",
    sender: "contact",
    direction: "inbound",
    type: "document",
    content: "",
    created_at: "2026-10-28T12:00:00Z",
    media_data: { file_name: "failed.pdf", mime_type: "application/pdf", state: "failed" },
  } as ApiMessage;
  const render = async (allowed: boolean) => {
    await React.act(async () =>
      root.render(
        <QueryClientProvider client={client}>
          <MessageBubble
            m={message}
            mediaAccessAllowed={allowed}
            agents={[]}
            contactName="Synthetic contact"
            galleryImages={[]}
            readOnly
          />
        </QueryClientProvider>,
      ),
    );
  };
  try {
    await render(false);
    expect(host.textContent).toContain("Você não possui acesso a este arquivo");
    expect(host.textContent).not.toContain("Arquivo não armazenado");
    expect(host.querySelector('[aria-label="Recuperar failed.pdf"]')).toBeNull();
    expect(
      (host.querySelector('[aria-label="Baixar failed.pdf"]') as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(download).not.toHaveBeenCalled();
    expect(recover).not.toHaveBeenCalled();
    await render(true);
    expect(host.textContent).toContain("Arquivo não armazenado");
    const button = host.querySelector('[aria-label="Recuperar failed.pdf"]') as HTMLButtonElement;
    expect(button).not.toBeNull();
    await React.act(async () => button.click());
    expect(recover).toHaveBeenCalledWith("isolated", "failed-guarded");
  } finally {
    await React.act(async () => root.unmount());
    client.clear();
    host.remove();
  }
});

it("gives sent and received images the same responsive thumbnail width with or without captions, preserving stickers", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  URL.createObjectURL = vi.fn(() => "blob:isolated-thumbnail");
  URL.revokeObjectURL = vi.fn();
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host),
    client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const widths: string[] = [];
  try {
    for (const direction of ["inbound", "outbound"] as const) {
      for (const caption of ["[imagem]", "Legenda da imagem"]) {
        const message = {
          id: `${direction}-${caption}`,
          conversation_id: "isolated",
          sender: direction === "outbound" ? "agent" : "contact",
          direction,
          type: "image",
          content: caption,
          created_at: "2026-11-17T12:00:00Z",
          media_data: { file_name: "sample.png", mime_type: "image/png", state: "ready" },
        } as ApiMessage;
        await React.act(async () => {
          root.render(
            <QueryClientProvider client={client}>
              <MessageBubble
                m={message}
                agents={[]}
                contactName="Contato"
                galleryImages={[]}
                mediaAccessAllowed
                readOnly
              />
            </QueryClientProvider>,
          );
          await new Promise((r) => setTimeout(r, 5));
        });
        const bubble = host.querySelector<HTMLElement>("[data-image-message]")!;
        expect(bubble).not.toBeNull();
        expect(bubble.className).toContain("w-[30rem]");
        expect(bubble.className).toContain("md:max-w-[50%]");
        widths.push(bubble.className.match(/w-\[30rem\]/)![0]);
        expect(host.querySelector('button[aria-label="Ampliar imagem"]')?.className).toContain(
          "w-full",
        );
        expect(host.querySelector('img[alt="sample.png"]')?.className).toContain("h-auto w-full");
      }
    }
    expect(new Set(widths).size).toBe(1);
    const sticker = {
      id: "sticker",
      conversation_id: "isolated",
      sender: "contact",
      direction: "inbound",
      type: "image",
      content: "[figurinha]",
      sticker: true,
      created_at: "2026-11-17T12:00:00Z",
      media_data: { file_name: "sticker.webp", mime_type: "image/webp", state: "ready" },
    } as ApiMessage;
    await React.act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <MessageBubble
            m={sticker}
            agents={[]}
            contactName="Contato"
            galleryImages={[]}
            mediaAccessAllowed
            readOnly
          />
        </QueryClientProvider>,
      );
      await new Promise((r) => setTimeout(r, 5));
    });
    expect(host.querySelector("[data-image-message]")).toBeNull();
    expect(host.querySelector('img[alt="Figurinha"]')?.className).toContain("max-h-72");
  } finally {
    await React.act(async () => root.unmount());
    client.clear();
    host.remove();
  }
});

it("keeps the document download URL alive after clicking an attached anchor and cleans up failures", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const createUrl = vi.fn(() => "blob:isolated-download");
  const revokeUrl = vi.fn();
  URL.createObjectURL = createUrl;
  URL.revokeObjectURL = revokeUrl;
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const message = {
    id: "download-message",
    conversation_id: "download-conversation",
    sender: "contact",
    direction: "inbound",
    type: "document",
    content: "",
    created_at: "2026-10-27T12:00:00Z",
    media_data: {
      mime_type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      file_name: "synthetic.xlsx",
      state: "ready",
    },
  } as ApiMessage;
  const clicked = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    expect(this.isConnected).toBe(true);
    expect(this.hidden).toBe(true);
    expect(this.download).toBe("synthetic.xlsx");
    expect(this.href).toBe("blob:isolated-download");
    expect(revokeUrl).not.toHaveBeenCalled();
  });
  const timer = vi.spyOn(window, "setTimeout");
  try {
    await React.act(async () =>
      root.render(
        <QueryClientProvider client={client}>
          <MessageBubble
            mediaAccessAllowed
            m={message}
            agents={[]}
            contactName="Synthetic contact"
            galleryImages={[]}
            readOnly
          />
        </QueryClientProvider>,
      ),
    );
    vi.mocked(messageApi.downloadMedia)
      .mockClear()
      .mockResolvedValueOnce(new Blob(["synthetic spreadsheet"]));
    const download = host.querySelector(
      '[aria-label="Baixar synthetic.xlsx"]',
    ) as HTMLButtonElement;
    await React.act(async () => download.click());
    expect(messageApi.downloadMedia).toHaveBeenLastCalledWith(
      "download-conversation",
      "download-message",
    );
    expect(clicked).toHaveBeenCalledOnce();
    expect(document.querySelector('a[download="synthetic.xlsx"]')).toBeNull();
    expect(revokeUrl).not.toHaveBeenCalled();
    const cleanup = timer.mock.calls.find((call) => call[1] === 30_000)?.[0];
    expect(cleanup).toBeTypeOf("function");
    (cleanup as () => void)();
    expect(revokeUrl).toHaveBeenCalledWith("blob:isolated-download");

    revokeUrl.mockClear();
    clicked.mockImplementationOnce(() => {
      throw new Error("Falha sintética ao iniciar download");
    });
    vi.mocked(messageApi.downloadMedia).mockResolvedValueOnce(new Blob(["synthetic spreadsheet"]));
    await React.act(async () => download.click());
    expect(revokeUrl).toHaveBeenCalledWith("blob:isolated-download");
    expect(document.querySelector('a[download="synthetic.xlsx"]')).toBeNull();
    expect(host.textContent).toContain("Falha sintética ao iniciar download");
  } finally {
    clicked.mockRestore();
    timer.mockRestore();
    await React.act(async () => root.unmount());
    client.clear();
    host.remove();
  }
});
