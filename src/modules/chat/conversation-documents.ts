import * as React from "react";
import { toast as systemToast } from "sonner";
import { useChatFilterConfiguration } from "@/hooks/use-chat-filter-configuration";
import { captureUnifiedSessionRequestGuard } from "@/lib/unified-session-runtime";
import { conversationApi, messageApi, type ApiMessage as Message } from "@/lib/trixus-api";
import { orderConversationMessages } from "@/lib/conversation-message-order";
import { displayDateTime, fmtLogStamp } from "@/lib/format";
import { createStoredZip } from "@/lib/stored-zip";
import { formatPrintedMessage } from "./print-message-format";

function formatExportDate(value: string) {
  return displayDateTime(value, { dateStyle: "short", timeStyle: "short" }, "Não informado");
}

function fallbackMediaName(message: Message) {
  const mime = message.media_data?.mime_type?.split(";", 1)[0].toLowerCase() ?? "";
  const extension =
    mime === "image/jpeg"
      ? ".jpg"
      : mime === "image/png"
        ? ".png"
        : mime === "image/webp"
          ? ".webp"
          : mime === "image/gif"
            ? ".gif"
            : mime === "application/pdf"
              ? ".pdf"
              : mime.startsWith("video/")
                ? `.${mime.slice(6)}`
                : mime.startsWith("audio/")
                  ? `.${mime.slice(6)}`
                  : "";
  return `${message.type}-${message.id.slice(0, 8)}${extension}`;
}

function safeArchiveFileName(value: string) {
  const safe = Array.from(value, (character) =>
    character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127 ? "_" : character,
  )
    .join("")
    .replace(/[<>:"|?*\\/]/g, "_")
    .replace(/\s+/g, " ")
    .replace(/^\.+|[. ]+$/g, "")
    .trim();
  const encoder = new TextEncoder();
  let normalized = "";
  for (const character of safe || "anexo") {
    if (encoder.encode(normalized + character).length > 200) break;
    normalized += character;
  }
  normalized ||= "anexo";
  return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(normalized)
    ? `_${normalized}`
    : normalized;
}

export function normalizeSystemLogLabel(content: string) {
  return content.trim().replace(/[.\s]+$/g, "");
}

export function useConversationDocuments(
  conv: Awaited<ReturnType<typeof conversationApi.get>> | null | undefined,
  orderedMessages: Message[],
  canPrintExportConversations: boolean,
) {
  const chatPrintSettings = useChatFilterConfiguration();
  const conversationId = conv?.id ?? "";
  const printConversation = React.useCallback(async () => {
    if (typeof window === "undefined" || !conv || !canPrintExportConversations) return;
    const popup = window.open("", "_blank");
    if (!popup) {
      systemToast.error("Permita a abertura de uma nova janela para imprimir a conversa.");
      return;
    }
    popup.opener = null;
    let printConfiguration = chatPrintSettings.data?.configuration;
    let includeSystemLogs = printConfiguration?.printLogs === true;
    if (!chatPrintSettings.data) {
      try {
        printConfiguration = (await chatPrintSettings.refetch()).data?.configuration;
        includeSystemLogs = printConfiguration?.printLogs === true;
      } catch {
        // A missing/unavailable preference preserves the agreed safe default: logs stay hidden.
      }
    }
    const assertCurrent = captureUnifiedSessionRequestGuard();
    const completeMessages: Message[] = [];
    const cursors = new Set<string>();
    try {
      let cursor: string | undefined;
      for (let page = 0; page < 1000; page++) {
        const result = await messageApi.list(conv.id, {
          limit: 100,
          ...(cursor ? { cursor } : {}),
        });
        assertCurrent();
        completeMessages.push(...result.items);
        if (completeMessages.length > 100000)
          throw new Error("A conversa excede o limite seguro de impressão.");
        const next = result.nextCursor ?? undefined;
        if (!next) break;
        if (cursors.has(next) || page === 999)
          throw new Error("Não foi possível concluir a leitura do histórico para impressão.");
        cursors.add(next);
        cursor = next;
      }
    } catch (error) {
      popup.close();
      try {
        assertCurrent();
        systemToast.error(
          error instanceof Error ? error.message : "Não foi possível imprimir a conversa.",
        );
      } catch {
        // A stale session must not publish printing feedback.
      }
      return;
    }
    const printableMessages = orderConversationMessages(completeMessages).filter(
      (message) =>
        includeSystemLogs || (message.type !== "system" && message.direction !== "system"),
    );
    const escapeHtml = (value: unknown) =>
      String(value ?? "").replace(
        /[&<>"']/g,
        (character) =>
          ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;",
          })[character]!,
      );
    const fmt = (value?: string | null) =>
      value
        ? displayDateTime(value, { dateStyle: "short", timeStyle: "short" }, "Não informado")
        : "Não informado";
    const imageDataByMessageId = new Map<string, string>();
    await Promise.all(
      printableMessages
        .filter(
          (message) =>
            message.type === "image" &&
            (!message.media_data?.state || message.media_data.state === "ready"),
        )
        .map(async (message) => {
          try {
            const blob = await messageApi.downloadMedia(message.conversation_id, message.id, true);
            if (!blob.type.startsWith("image/")) return;
            const dataUrl = await new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () =>
                typeof reader.result === "string"
                  ? resolve(reader.result)
                  : reject(new Error("Imagem inválida"));
              reader.onerror = () =>
                reject(reader.error ?? new Error("Não foi possível ler a imagem"));
              reader.readAsDataURL(blob);
            });
            imageDataByMessageId.set(message.id, dataUrl);
          } catch {
            // Se a mídia não puder ser lida, o relatório mantém o nome do anexo como alternativa.
          }
        }),
    );
    const entries = printableMessages
      .map((message) => {
        const isSystem = message.direction === "system" || message.type === "system";
        const isContact = !isSystem && message.direction === "inbound";
        const isExternalSender =
          message.direction === "outbound" && message.outbound_origin === "external";
        const kind = isSystem
          ? "Registro do sistema"
          : isContact
            ? conv.is_group
              ? message.participant?.name?.trim() ||
                conv.contact?.nome?.trim() ||
                conv.group_name?.trim() ||
                "Contato"
              : conv.contact?.nome?.trim() || message.participant?.name?.trim() || "Contato"
            : isExternalSender
              ? conv.connection?.name || "Sistema externo"
              : message.author_name?.trim() || conv.connection?.name?.trim() || "Atendente Trixus";
        // External channel origin still represents a non-contact, outbound message in the
        // Trixus transcript. Keep the sender marker blue; reserve green for inbound contacts.
        const messageClass = isSystem ? "system" : isContact ? "contact" : "trixus";
        if (isSystem) {
          const timestamp = new Date(message.created_at).getTime();
          const normalizedContent = normalizeSystemLogLabel(message.content);
          const legacyPassiveOpening = /nova conversa.*passiva/i.test(normalizedContent);
          const displayContent = legacyPassiveOpening
            ? (conv.originated_as_lead ?? conv.is_lead)
              ? "Novo Lead"
              : "Nova conversa"
            : normalizedContent.replace(/\s*\(passiva\)\s*/i, "");
          const isClosing = /encerra/i.test(normalizedContent);
          const isAttendantClosing = /^Conversa encerrada(?:\s*-\s*protocolo\s+[^.]+)?\.?$/i.test(
            normalizedContent,
          );
          const isLead = /nov[ao] lead/i.test(displayContent);
          const isConversationOpening = /nova conversa/i.test(displayContent);
          const isStarted = /atendimento iniciado|conversa iniciada/i.test(normalizedContent);
          const eventAuthorName =
            message.author_name?.trim() ||
            conv.agent?.nome ||
            conv.assigned_membership_name_snapshot ||
            "Não informado";
          const startedParts = normalizedContent.match(
            /^Atendimento iniciado \((passivo|passiva|ativo|ativa)\)(?:\s*-\s*protocolo:\s*(.+?))?\.?$/i,
          );
          const tone = isClosing
            ? "closed"
            : isLead || isConversationOpening
              ? "opening"
              : isStarted
                ? "started"
                : "other";
          const logLines = isAttendantClosing
            ? [`ATENDIMENTO ENCERRADO — ${fmtLogStamp(timestamp)}`, `ATENDENTE: ${eventAuthorName}`]
            : startedParts
              ? [
                  `ATENDIMENTO INICIADO — ${fmtLogStamp(timestamp)}`,
                  `TIPO: ${/^passiv[oa]$/i.test(startedParts[1]) ? "PASSIVO" : "ATIVO"} — PROTOCOLO: ${startedParts[2]?.trim() || "NÃO INFORMADO"}`,
                  `ATENDENTE: ${eventAuthorName}`,
                ]
              : [`${displayContent.toLocaleUpperCase("pt-BR")} — ${fmtLogStamp(timestamp)}`];
          const linesVisible = isClosing || isLead || isConversationOpening || isStarted;
          return `<div class="system-log ${tone}${linesVisible ? " with-lines" : ""}"><span class="system-log-line"></span><div class="system-log-pill">${logLines.map((line) => `<span>${escapeHtml(line)}</span>`).join("")}</div><span class="system-log-line"></span></div>`;
        }
        const identityIcon = isContact
          ? '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="3.2"/><path d="M5.5 20c.5-3.4 2.8-5.2 6.5-5.2s6 1.8 6.5 5.2"/></svg>'
          : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 13v-1a8 8 0 0 1 16 0v1"/><rect x="3.5" y="12" width="4" height="6" rx="1.5"/><rect x="16.5" y="12" width="4" height="6" rx="1.5"/><path d="M18.5 18c-.5 1.5-1.8 2.3-4 2.3H13"/></svg>';
        const identityAvatarUrl = isContact
          ? conv.contact?.avatar_url
          : isExternalSender
            ? conv.connection?.logo_url
            : message.author_avatar_url;
        const attachment = message.media_data?.file_name
          ? `<p class="attachment">Anexo: ${escapeHtml(message.media_data.file_name)}${message.media_data.mime_type ? ` · ${escapeHtml(message.media_data.mime_type)}` : ""}</p>`
          : "";
        const quote = message.quoted?.content_preview
          ? `<blockquote>${formatPrintedMessage(message.quoted.content_preview)}</blockquote>`
          : "";
        const choices =
          message.interactive_data?.kind === "list"
            ? message.interactive_data.sections
                .flatMap((section) => section.options.map((option) => option.title))
                .join(" · ")
            : message.interactive_data?.kind === "quick-reply"
              ? message.interactive_data.options.map((option) => option.text).join(" · ")
              : "";
        const identity = isSystem
          ? `<strong>${escapeHtml(kind)}</strong>`
          : `<span class="identity"><span class="identity-icon">${identityIcon}${identityAvatarUrl ? `<img src="${escapeHtml(identityAvatarUrl)}" alt="" onerror="this.remove()">` : ""}</span><strong>${escapeHtml(kind)}</strong></span>`;
        return `<article class="message ${messageClass}"><div class="message-card"><div class="message-head">${identity}<time>${escapeHtml(fmt(message.created_at))}</time></div>${quote}<div class="message-body">${formatPrintedMessage(message.content)}</div>${choices ? `<p class="attachment">Opções: ${escapeHtml(choices)}</p>` : ""}${attachment}</div></article>`;
      })
      .join("");
    const imageMessages = printableMessages.filter((message) => message.type === "image");
    const imageGallery = imageMessages.length
      ? `<section class="image-section"><h2 class="body-title">Imagens</h2><div class="image-gallery">${imageMessages
          .map((message) => {
            const name = message.media_data?.file_name || "Imagem sem nome";
            const dataUrl = imageDataByMessageId.get(message.id);
            return `<figure class="image-item"><figcaption><strong>${escapeHtml(name)}</strong><time>${escapeHtml(fmt(message.created_at))}</time></figcaption>${dataUrl ? `<img src="${escapeHtml(dataUrl)}" alt="${escapeHtml(name)}">` : `<div class="image-unavailable">Imagem indisponível para inclusão no relatório</div>`}</figure>`;
          })
          .join("")}</div></section>`
      : "";
    const corporateContact = conv.contact;
    const corporateEntries =
      printConfiguration?.printCorporateData === true
        ? [
            ["Cliente do Contato", corporateContact?.customer?.nome],
            ["Filial do Contato", corporateContact?.customerBranch?.name],
            [
              "Departamento do Contato",
              corporateContact?.effectiveDepartment?.name ??
                corporateContact?.customerDepartment?.name ??
                corporateContact?.departamento ??
                corporateContact?.contactDepartment?.nome,
            ],
            [
              "Perfil do Contato",
              corporateContact?.contactProfile?.nome ?? corporateContact?.nivel_gerencia,
            ],
          ].filter(([, value]) => typeof value === "string" && value.trim())
        : [];
    const corporateHeader = corporateEntries.length
      ? `<dl class="metadata corporate-metadata">${corporateEntries.map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`).join("")}</dl>`
      : "";
    const logo = `${window.location.origin}/trixus-logo-wordmark.png`;
    const contactName = conv.contact?.nome?.trim() || conv.group_name?.trim() || "Contato";
    const start = conv.created_at;
    const end = conv.closed_at ?? null;
    const generatedAt = displayDateTime(new Date(), { dateStyle: "short", timeStyle: "short" });
    const footerIdSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="12" viewBox="0 0 1000 12"><text x="0" y="10" font-family="Arial, sans-serif" font-size="10.6667" fill="#334155"><tspan font-weight="700">ID da Conversa:</tspan><tspan dx="4" font-weight="400">${escapeHtml(conv.id)}</tspan></text></svg>`;
    const footerIdSvgUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(footerIdSvg)}`;
    try {
      assertCurrent();
    } catch {
      popup.close();
      return;
    }
    popup.document
      .write(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Histórico de atendimento</title><style>
      @page { size: A4; margin: 18mm 15mm 20mm; @top-left { content:"${escapeHtml(generatedAt)}"; vertical-align:middle; color:#64748b; font:8pt Arial,sans-serif; } @top-center { content:""; } @top-right { content:""; } @bottom-left { content:url("${footerIdSvgUrl}"); width:75%; height:8mm; vertical-align:middle; padding-top:0; border-top:1px solid #cbd5e1; } @bottom-right { content:"Página " counter(page) " de " counter(pages); width:25%; height:8mm; vertical-align:middle; padding-top:0; text-align:right; color:#334155; font:8pt Arial,sans-serif; border-top:1px solid #cbd5e1; } }
      * { box-sizing:border-box; } body { margin:0; color:#172033; font:10pt Arial,sans-serif; line-height:1.45; }
      header { display:flex; align-items:center; justify-content:space-between; gap:18px; border-bottom:2px solid #dbe3ee; padding:0 0 14px; margin-bottom:16px; }
      header img { width:132px; height:auto; object-fit:contain; } h1 { margin:0; font-size:17pt; } .eyebrow { color:#64748b; font-size:8pt; letter-spacing:.08em; text-transform:uppercase; } .protocol-line { margin-top:2px; color:#475569; font-size:8.5pt; }
      .metadata { display:grid; grid-template-columns:1fr 1fr; gap:8px 18px; margin:0 0 16px; } .metadata div { min-width:0; } .metadata dt { color:#64748b; font-size:8pt; margin-bottom:2px; } .metadata dd { margin:0; overflow-wrap:anywhere; font-weight:600; }
      .body-title { border-top:1px solid #cbd5e1; padding-top:12px; margin:0 0 10px; font-size:11pt; } .message { display:flex; break-inside:avoid; margin:0 0 8px; } .message-card { width:100%; border:1px solid #b8c4d4; border-radius:10px; padding:9px 11px; background:#fff; }
      .message.contact, .message.trixus, .message.external, .message.system { justify-content:flex-start; } .message.contact .message-card { border-left:4px solid #16a34a !important; -webkit-print-color-adjust:exact; print-color-adjust:exact; } .message.trixus .message-card { border-right:4px solid #1d4ed8 !important; background:#f8fbff; -webkit-print-color-adjust:exact; print-color-adjust:exact; } .message.external .message-card { border-right:3px solid #94a3b8; }
      .message.system .message-card { background:#f8fafc; border-left:3px solid #94a3b8; } .message-head { display:flex; align-items:center; justify-content:space-between; gap:10px; color:#334155; margin-bottom:5px; font-size:8.5pt; } .identity { display:inline-flex; align-items:center; gap:6px; } .message.contact .identity { color:#15803d; } .message.trixus .identity { color:#1d4ed8; } .identity-icon { position:relative; display:inline-flex; width:20px; height:20px; align-items:center; justify-content:center; flex:none; border:1px solid currentColor; border-radius:50%; background:#fff; color:inherit; overflow:hidden; -webkit-print-color-adjust:exact; print-color-adjust:exact; } .message.external .identity-icon { color:#64748b; } .identity-icon svg { width:13px; height:13px; fill:none; stroke:currentColor; stroke-width:1.8; stroke-linecap:round; stroke-linejoin:round; } .identity-icon img { position:absolute; inset:0; width:100%; height:100%; border-radius:50%; object-fit:cover; background:#fff; } .message.contact .message-body, .message.trixus .message-body, .message.external .message-body, .message.contact blockquote, .message.trixus blockquote, .message.external blockquote, .message.contact .attachment, .message.trixus .attachment, .message.external .attachment { margin-left:26px; } time { white-space:nowrap; color:#64748b; }
      .system-log { display:flex; align-items:center; gap:8px; margin:0 0 8px; width:100%; break-inside:avoid; text-align:center; } .system-log-line { height:1px; flex:1 1 auto; background:transparent; } .system-log.with-lines .system-log-line { background:#a7f3d0; -webkit-print-color-adjust:exact; print-color-adjust:exact; } .system-log-pill { display:flex; flex:0 1 auto; max-width:88%; flex-direction:column; align-items:center; justify-content:center; border:1px solid transparent; border-radius:999px; padding:5px 12px; color:#475569; background:transparent; font-size:7.5pt; font-weight:600; line-height:1.4; letter-spacing:.08em; overflow-wrap:anywhere; -webkit-print-color-adjust:exact; print-color-adjust:exact; } .system-log.started .system-log-pill { border-color:#6ee7b7; color:#059669; background:#ecfdf5; } .system-log.closed .system-log-pill { border-color:#fca5a5; color:#dc2626; background:#fef2f2; } .system-log.opening .system-log-pill { border-color:#93c5fd; color:#2563eb; background:#eff6ff; } .system-log.other .system-log-pill { border-color:#fcd34d; color:#b45309; background:#fffbeb; }
      .message-body pre { white-space:pre-wrap; overflow-wrap:anywhere; margin:4px 0; } .message-body { overflow-wrap:anywhere; white-space:normal; } .attachment { margin:6px 0 0; color:#475569; font-size:8.5pt; } .image-section { break-before:page; } .image-gallery { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:10px; } .image-item { min-width:0; margin:0; padding:8px; border:1px solid #b8c4d4; border-radius:8px; break-inside:avoid; } .image-item figcaption { display:flex; justify-content:space-between; align-items:flex-start; gap:8px; margin-bottom:6px; color:#334155; font-size:8pt; overflow-wrap:anywhere; } .image-item time { font-size:7pt; } .image-item img { display:block; width:100%; height:auto; max-height:105mm; object-fit:contain; } .image-unavailable { padding:20px 8px; border:1px dashed #cbd5e1; color:#64748b; text-align:center; font-size:8pt; } blockquote { border-left:2px solid #94a3b8; color:#64748b; margin:0 0 6px; padding-left:8px; font-size:8.5pt; }
      @media screen { body { max-width:210mm; margin:14mm auto; padding:0 15mm; } }
    </style></head><body><header><div><div class="eyebrow">Histórico de atendimento</div><h1>Conversa</h1><div class="protocol-line"><strong>Nº do protocolo:</strong> ${conv.protocolo ? `#${escapeHtml(conv.protocolo)}` : "Não informado"}</div></div><img src="${escapeHtml(logo)}" alt="Trixus"></header>${corporateHeader}
      <dl class="metadata"><div><dt>Contato</dt><dd>${escapeHtml(contactName)}</dd></div><div><dt>Atendente</dt><dd>${escapeHtml(conv.agent?.nome ?? conv.assigned_membership_name_snapshot ?? "Não atribuído")}</dd></div><div><dt>Início</dt><dd>${escapeHtml(fmt(start))}</dd></div><div><dt>Fim</dt><dd>${escapeHtml(end ? fmt(end) : conv.status === "fechada" ? "Não informado" : "Em andamento")}</dd></div><div><dt>Instância</dt><dd>${escapeHtml(conv.connection?.name ?? "Não informada")}</dd></div><div><dt>Situação</dt><dd>${escapeHtml(conv.status)}</dd></div></dl>
      <h2 class="body-title">Mensagens e registros</h2>${entries || "<p>Nenhuma mensagem registrada.</p>"}${imageGallery}
      <script>window.onafterprint=()=>window.close();const ready=Promise.all(Array.from(document.images,image=>image.complete?Promise.resolve():new Promise(resolve=>{image.onload=resolve;image.onerror=resolve;})));Promise.race([ready,new Promise(resolve=>setTimeout(resolve,1500))]).then(()=>setTimeout(()=>window.print(),100));</script></body></html>`);
    popup.document.close();
  }, [canPrintExportConversations, chatPrintSettings, conv]);

  const exportConversation = React.useCallback(async () => {
    if (!conv || typeof window === "undefined" || !canPrintExportConversations) return;
    const assertCurrent = captureUnifiedSessionRequestGuard();
    try {
      const allMessages: Message[] = [];
      const seenCursors = new Set<string>();
      let cursor: string | undefined;
      for (let page = 0; page < 1000; page += 1) {
        const result = await messageApi.list(conversationId, {
          limit: 100,
          ...(cursor ? { cursor } : {}),
        });
        assertCurrent();
        allMessages.push(...result.items);
        if (allMessages.length > 100_000)
          throw new Error(
            "A conversa excede o limite seguro de mensagens para uma única exportação.",
          );
        const next = result.nextCursor ?? undefined;
        if (!next) break;
        if (seenCursors.has(next))
          throw new Error("A paginação do histórico retornou um cursor repetido.");
        seenCursors.add(next);
        cursor = next;
        if (page === 999)
          throw new Error("A conversa excede o limite seguro de páginas para exportação.");
      }

      const chronological = orderConversationMessages(allMessages);
      const files: Array<{ name: string; data: Uint8Array<ArrayBuffer>; date: Date }> = [];
      const attachmentReferences = new Map<string, string>();
      const unavailable: string[] = [];
      let totalBytes = 0;
      const maxExportBytes = 256 * 1024 * 1024;
      for (const message of chronological) {
        const media = message.media_data;
        if (!media) continue;
        const originalName = media.file_name?.trim() || fallbackMediaName(message);
        if (media.state && media.state !== "ready") {
          const reason = media.state === "failed" ? "mídia indisponível" : "mídia ainda não pronta";
          attachmentReferences.set(message.id, `${originalName} (${reason})`);
          unavailable.push(originalName);
          continue;
        }
        try {
          const blob = await messageApi.downloadMedia(message.conversation_id, message.id);
          assertCurrent();
          if (totalBytes + blob.size > maxExportBytes) {
            throw new Error(
              "A exportação ultrapassou o limite local de 256 MB. Divida a conversa antes de exportar.",
            );
          }
          const data = new Uint8Array(await blob.arrayBuffer()) as Uint8Array<ArrayBuffer>;
          totalBytes += data.length;
          const index = String(files.length + 2).padStart(2, "0");
          const zipName = `${index}. ${safeArchiveFileName(originalName)}`;
          files.push({ name: zipName, data, date: new Date(message.created_at) });
          attachmentReferences.set(message.id, zipName);
        } catch (error) {
          if ((error as Error).message.includes("limite local")) throw error;
          attachmentReferences.set(message.id, `${originalName} (não foi possível baixar)`);
          unavailable.push(originalName);
        }
      }

      const lines = [
        `01. conversa id: ${conv.id}`,
        `Contato: ${conv.contact?.nome?.trim() || conv.group_name?.trim() || "Contato"}`,
        `Protocolo: ${conv.protocolo ? `#${conv.protocolo}` : "Não informado"}`,
        `Início: ${formatExportDate(conv.created_at)}`,
        `Fim: ${conv.closed_at ? formatExportDate(conv.closed_at) : conv.status === "fechada" ? "Não informado" : "Em andamento"}`,
        `Instância: ${conv.connection?.name || "Não informada"}`,
        "",
        "Mensagens e registros",
        "=====================",
      ];
      for (const message of chronological) {
        const system = message.type === "system" || message.direction === "system";
        const isContact = !system && message.direction === "inbound";
        const sender = system
          ? "Registro do sistema"
          : isContact
            ? conv.contact?.nome?.trim() || message.participant?.name?.trim() || "Contato"
            : message.author_name?.trim() || conv.connection?.name?.trim() || "Atendente Trixus";
        lines.push(
          "",
          `${formatExportDate(message.created_at)} · ${sender}`,
          message.content || (message.deleted_for_everyone ? "Mensagem apagada" : ""),
        );
        if (message.quoted?.content_preview)
          lines.push(`Em resposta a: ${message.quoted.content_preview}`);
        if (message.interactive_data?.kind === "list") {
          lines.push(
            "Opções:",
            ...message.interactive_data.sections.flatMap((section) =>
              section.options.map(
                (option) =>
                  `• ${option.title}${option.description ? ` — ${option.description}` : ""}`,
              ),
            ),
          );
        } else if (message.interactive_data?.kind === "quick-reply") {
          lines.push(
            "Opções:",
            ...message.interactive_data.options.map((option) => `• ${option.text}`),
          );
        }
        const reference = attachmentReferences.get(message.id);
        if (reference) lines.push(`Anexo: ${reference}`);
      }
      if (unavailable.length) {
        lines.push(
          "",
          "Anexos não incluídos",
          "===================",
          ...unavailable.map((name) => `• ${name}`),
        );
      }
      const textFile = new TextEncoder().encode(lines.join("\n")) as Uint8Array<ArrayBuffer>;
      const zip = createStoredZip([
        { name: `01. conversa id - ${conv.id}.txt`, data: textFile, date: new Date() },
        ...files,
      ]);
      assertCurrent();
      const url = URL.createObjectURL(zip);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `conversa-${conv.id}.zip`;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
      systemToast[unavailable.length ? "warning" : "success"]?.(
        unavailable.length
          ? `ZIP criado com ${files.length} anexo(s). ${unavailable.length} não puderam ser incluídos; a lista está no TXT.`
          : `Conversa exportada com ${files.length} anexo(s).`,
      );
    } catch (error) {
      try {
        assertCurrent();
        systemToast.error((error as Error).message || "Não foi possível exportar a conversa.");
      } catch {
        // The session changed while the export was running.
      }
    }
  }, [canPrintExportConversations, conv, conversationId]);
  return { printConversation, exportConversation };
}
