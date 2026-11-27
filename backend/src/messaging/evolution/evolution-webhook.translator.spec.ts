import { describe, expect, it } from "vitest";
import { MessageStatus, MessagingConnectionStatus } from "../../generated/prisma";
import { EvolutionWebhookTranslator, evolutionStoredText } from "./evolution-webhook.translator";

describe("EvolutionWebhookTranslator", () => {
  const translator = new EvolutionWebhookTranslator();
  const connection = { tenantId: "tenant-a", id: "connection-a" };

  it("normalizes messages.upsert into canonical inbound events", () => {
    const result = translator.translate(
      {
        event: "messages.upsert",
        instance: "tenant-support",
        data: {
          key: { remoteJid: "5511999990000@s.whatsapp.net", fromMe: false, id: "MSG1" },
          message: { conversation: "Ola Trixus" },
          messageTimestamp: 1_709_550_600,
          pushName: "Cliente",
        },
      },
      connection,
    );

    expect(result).toMatchObject({
      kind: "inbound",
      event: {
        tenantId: "tenant-a",
        connectionId: "connection-a",
        externalMessageId: "MSG1",
        content: "Ola Trixus",
      },
    });
  });

  it("translates WhatsApp contact cards into stored vCard media", () => {
    const vcard = "BEGIN:VCARD\nVERSION:3.0\nFN:Ana Silva\nTEL;TYPE=CELL:+5562999991234\nEND:VCARD";
    const result = translator.translate(
      {
        event: "messages.upsert",
        instance: "tenant-support",
        data: {
          key: { remoteJid: "5511999990000@s.whatsapp.net", fromMe: false, id: "CONTACT1" },
          message: { contactMessage: { displayName: "Ana Silva", vcard } },
          pushName: "Cliente",
        },
      },
      connection,
    );

    expect(result).toMatchObject({
      kind: "inbound",
      event: {
        type: "DOCUMENT",
        content: "[contato] Ana Silva",
        media: { mimetype: "text/vcard", fileName: "contato.vcf", sizeBytes: vcard.length },
      },
    });
    if (result.kind === "inbound") {
      expect(result.event.media?.inlineBody?.toString("utf8")).toBe(vcard);
    }
  });

  it("preserves contact profile picture URLs from inbound webhook payloads", () => {
    const result = translator.translate(
      {
        event: "messages.upsert",
        instance: "tenant-support",
        data: {
          key: { remoteJid: "5511999990000@s.whatsapp.net", fromMe: false, id: "MSG-PHOTO" },
          message: { conversation: "Ola" },
          pushName: "Cliente",
          profilePicUrl: "https://pps.whatsapp.net/v/profile.jpg",
        },
      },
      connection,
    );

    expect(result).toMatchObject({
      kind: "inbound",
      event: {
        metadata: {
          profilePictureUrl: "https://pps.whatsapp.net/v/profile.jpg",
        },
      },
    });
  });

  it("normalizes realistic Evolution v2.3.1 uppercase webhook payloads", () => {
    const result = translator.translate(
      {
        event: "MESSAGES_UPSERT",
        instance: "tenant-support",
        destination: "http://host.docker.internal:3001/api/webhooks/evolution",
        date_time: "2026-03-04T12:34:56.789Z",
        sender: "5511999987654@s.whatsapp.net",
        data: {
          key: {
            remoteJid: "5511999987654@s.whatsapp.net",
            fromMe: false,
            id: "3EB0C7B4E7A2B8E6D4F1",
          },
          pushName: "John Doe",
          message: {
            extendedTextMessage: { text: "Hello, I need help with my order" },
          },
          messageType: "extendedTextMessage",
          messageTimestamp: 1_709_553_296,
        },
      },
      connection,
    );

    expect(result).toMatchObject({
      kind: "inbound",
      event: {
        externalMessageId: "3EB0C7B4E7A2B8E6D4F1",
        sender: { phone: "5511999987654", normalizedPhone: "+5511999987654" },
        metadata: {
          remoteJid: "5511999987654@s.whatsapp.net",
          normalizedPhoneCandidates: ["+5511999987654", "+551199987654"],
        },
        content: "Hello, I need help with my order",
      },
    });
  });

  it("normalizes c.us and device-suffixed remote identities", () => {
    const result = translator.translate(
      {
        event: "MESSAGES_UPSERT",
        instance: "tenant-support",
        data: {
          key: { remoteJid: "551199998765:7@c.us", fromMe: false, id: "MSG-CUS" },
          message: { conversation: "Oi" },
        },
      },
      connection,
    );

    expect(result).toMatchObject({
      kind: "inbound",
      event: {
        sender: { phone: "551199998765", normalizedPhone: "+5511999998765" },
        metadata: {
          normalizedPhoneCandidates: ["+5511999998765", "+551199998765"],
        },
      },
    });
  });

  it("uses the alternate phone when a direct message arrives with a LID identity", () => {
    const result = translator.translate(
      {
        event: "messages.upsert",
        instance: "tenant-support",
        sender: "5511999987654@s.whatsapp.net",
        data: {
          key: { remoteJid: "12345678901234567890@lid", fromMe: false, id: "LID-1" },
          message: { conversation: "Olá" },
        },
      },
      connection,
    );

    expect(result).toMatchObject({
      kind: "inbound",
      event: {
        sender: { phone: "5511999987654", normalizedPhone: "+5511999987654" },
        metadata: { identitySource: "s.whatsapp.net" },
      },
    });
  });

  it("ignores a LID-only message instead of throwing a phone validation error", () => {
    expect(
      translator.translate(
        {
          event: "messages.upsert",
          instance: "tenant-support",
          data: {
            key: { remoteJid: "12345678901234567890@lid", fromMe: false, id: "LID-ONLY" },
            message: { conversation: "Olá" },
          },
        },
        connection,
      ),
    ).toMatchObject({ kind: "ignored", reason: "MISSING_REMOTE_IDENTITY" });
  });

  it("normalizes group messages with group chat and participant identity", () => {
    const result = translator.translate(
      {
        event: "MESSAGES_UPSERT",
        instance: "tenant-support",
        data: {
          key: {
            remoteJid: "120363123456789@g.us",
            participant: "551188887777@s.whatsapp.net",
            fromMe: false,
            id: "GROUP-1",
          },
          pushName: "Cliente Grupo",
          groupSubject: "Grupo Suporte",
          message: { conversation: "Grupo" },
        },
      },
      connection,
    );

    expect(result).toMatchObject({
      kind: "inbound",
      event: {
        externalChatId: "120363123456789@g.us",
        conversationType: "GROUP",
        participantExternalId: "551188887777@s.whatsapp.net",
        participantPhone: "551188887777",
        participantName: "Cliente Grupo",
        metadata: { displayName: "Grupo Suporte" },
      },
    });
  });

  it("does not use group participant pushName as the group display name", () => {
    expect(
      translator.translate(
        {
          event: "MESSAGES_UPSERT",
          instance: "tenant-support",
          data: {
            key: {
              remoteJid: "120363123456789@g.us",
              participant: "551188887777@s.whatsapp.net",
              fromMe: false,
              id: "GROUP-1",
            },
            pushName: "Cliente Grupo",
            message: { conversation: "Grupo" },
          },
        },
        connection,
      ),
    ).toMatchObject({
      kind: "inbound",
      event: {
        externalChatId: "120363123456789@g.us",
        conversationType: "GROUP",
        participantExternalId: "551188887777@s.whatsapp.net",
        participantPhone: "551188887777",
        participantName: "Cliente Grupo",
        metadata: { displayName: null },
      },
    });
  });

  it("normalizes wrapped inbound replies with quoted provider ids and previews", () => {
    const result = translator.translate(
      {
        event: "MESSAGES_UPSERT",
        instance: "tenant-support",
        data: {
          key: { remoteJid: "5511999990000@s.whatsapp.net", fromMe: false, id: "REPLY-1" },
          pushName: "Cliente",
          message: {
            ephemeralMessage: {
              message: {
                extendedTextMessage: {
                  text: "Respondendo agora",
                  contextInfo: {
                    stanzaId: "ORIGINAL-1",
                    quotedMessage: { imageMessage: { caption: "Foto anterior" } },
                  },
                },
              },
            },
          },
        },
      },
      connection,
    );

    expect(result).toMatchObject({
      kind: "inbound",
      event: {
        externalMessageId: "REPLY-1",
        content: "Respondendo agora",
        quotedProviderMessageId: "ORIGINAL-1",
        quotedContentPreview: "Foto anterior",
        quotedMessageType: "IMAGE",
      },
    });
  });

  it("normalizes direct inbound replies when Evolution puts contextInfo at data root", () => {
    const result = translator.translate(
      {
        event: "MESSAGES_UPSERT",
        instance: "tenant-support",
        data: {
          key: { remoteJid: "5511999990000@s.whatsapp.net", fromMe: false, id: "REPLY-ROOT" },
          pushName: "Cliente",
          message: {
            messageContextInfo: { messageSecret: [] },
            conversation: "Teste",
          },
          contextInfo: {
            stanzaId: "ORIGINAL-ROOT",
            quotedMessage: { imageMessage: { caption: "Foto citada" } },
          },
        },
      },
      connection,
    );

    expect(result).toMatchObject({
      kind: "inbound",
      event: {
        externalMessageId: "REPLY-ROOT",
        content: "Teste",
        quotedProviderMessageId: "ORIGINAL-ROOT",
        quotedContentPreview: "Foto citada",
        quotedMessageType: "IMAGE",
      },
    });
  });

  it("preserves WhatsApp forwarded metadata from media contextInfo", () => {
    const result = translator.translate(
      {
        event: "MESSAGES_UPSERT",
        instance: "tenant-support",
        data: {
          key: { remoteJid: "5511999990000@s.whatsapp.net", fromMe: false, id: "FORWARDED-1" },
          pushName: "Cliente",
          message: {
            videoMessage: {
              url: "https://mmg.whatsapp.net/video.enc",
              mimetype: "video/mp4",
              caption: "Bora comer uma carne assada 😊",
              contextInfo: { isForwarded: true, forwardingScore: 1 },
            },
          },
        },
      },
      connection,
    );

    expect(result).toMatchObject({
      kind: "inbound",
      event: {
        externalMessageId: "FORWARDED-1",
        type: "VIDEO",
        forwarded: true,
      },
    });
  });

  it("does not mark ordinary WhatsApp messages as forwarded", () => {
    const result = translator.translate(
      {
        event: "MESSAGES_UPSERT",
        instance: "tenant-support",
        data: {
          key: { remoteJid: "5511999990000@s.whatsapp.net", fromMe: false, id: "REGULAR-1" },
          pushName: "Cliente",
          message: { extendedTextMessage: { text: "Mensagem normal" } },
        },
      },
      connection,
    );

    expect(result).toMatchObject({ kind: "inbound", event: { forwarded: false } });
  });

  it("preserves the WhatsApp link preview without fetching the target page", () => {
    const result = translator.translate(
      {
        event: "MESSAGES_UPSERT",
        instance: "tenant-support",
        data: {
          key: { remoteJid: "5511999990000@s.whatsapp.net", fromMe: false, id: "LINK-1" },
          pushName: "Cliente",
          message: {
            extendedTextMessage: {
              text: "Veja https://www.instagram.com/reel/example",
              matchedText: "https://www.instagram.com/reel/example",
              canonicalUrl: "https://www.instagram.com/reel/example/",
              title: "7 dias só carne",
              description: "Conteúdo compartilhado no Instagram",
              jpegThumbnail: [255, 216, 255, 217],
            },
          },
        },
      },
      connection,
    );

    expect(result).toMatchObject({
      kind: "inbound",
      event: {
        content: "Veja https://www.instagram.com/reel/example",
        linkPreview: {
          url: "https://www.instagram.com/reel/example",
          title: "7 dias só carne",
          description: "Conteúdo compartilhado no Instagram",
          thumbnailDataUrl: "data:image/jpeg;base64,/9j/2Q==",
        },
      },
    });
  });

  it("rejects unsafe link preview URLs with embedded credentials", () => {
    const result = translator.translate(
      {
        event: "MESSAGES_UPSERT",
        instance: "tenant-support",
        data: {
          key: { remoteJid: "5511999990000@s.whatsapp.net", fromMe: false, id: "LINK-UNSAFE" },
          pushName: "Cliente",
          message: {
            extendedTextMessage: {
              text: "https://usuario:senha@example.com/privado",
              matchedText: "https://usuario:senha@example.com/privado",
              title: "Não renderizar",
            },
          },
        },
      },
      connection,
    );

    expect(result).toMatchObject({ kind: "inbound", event: { linkPreview: null } });
  });

  it("normalizes stickers as inbound image media", () => {
    const result = translator.translate(
      {
        event: "MESSAGES_UPSERT",
        instance: "tenant-support",
        data: {
          key: { remoteJid: "5511999990000@s.whatsapp.net", fromMe: false, id: "STICKER-1" },
          pushName: "Cliente",
          message: {
            stickerMessage: {
              url: "https://mmg.whatsapp.net/sticker.enc",
              mimetype: "image/webp",
              fileSha256: "sha-sticker",
            },
          },
        },
      },
      connection,
    );

    expect(result).toMatchObject({
      kind: "inbound",
      event: {
        externalMessageId: "STICKER-1",
        type: "IMAGE",
        sticker: true,
        media: {
          url: "https://mmg.whatsapp.net/sticker.enc",
          mimetype: "image/webp",
          sha256: "sha-sticker",
        },
      },
    });
    if (result.kind === "inbound") expect(result.event.content).not.toBe("[figurinha]");
  });

  it("normalizes wrapped inbound media and preserves raw message for Evolution download", () => {
    const result = translator.translate(
      {
        event: "MESSAGES_UPSERT",
        instance: "tenant-support",
        data: {
          key: { remoteJid: "5511999990000@s.whatsapp.net", fromMe: false, id: "IMG-1" },
          pushName: "Cliente",
          message: {
            viewOnceMessageV2: {
              message: {
                imageMessage: {
                  mimetype: "image/jpeg",
                  caption: "Imagem inbound",
                  directPath: "/v/t62.7118/media-path",
                  fileSha256: "sha256-a",
                },
              },
            },
          },
        },
      },
      connection,
    );

    expect(result).toMatchObject({
      kind: "inbound",
      event: {
        externalMessageId: "IMG-1",
        type: "IMAGE",
        content: "Imagem inbound",
        media: {
          url: "/v/t62.7118/media-path",
          mimetype: "image/jpeg",
          sha256: "sha256-a",
        },
      },
    });
    expect(result.kind === "inbound" ? result.event.media?.rawMessage : null).toBeTruthy();
  });

  it("normalizes status updates into canonical status events", () => {
    const result = translator.translate(
      {
        event: "messages.update",
        instance: "tenant-support",
        data: {
          key: { id: "MSG1" },
          status: "read",
        },
      },
      connection,
    );

    expect(result).toMatchObject({
      kind: "status",
      event: {
        providerMessageId: "MSG1",
        status: MessageStatus.READ,
      },
    });
  });

  it("normalizes the dedicated Evolution edited-message event", () => {
    const result = translator.translate(
      {
        event: "MESSAGES_EDITED",
        instance: "tenant-support",
        data: {
          key: { id: "MSG-ORIGINAL" },
          message: { conversation: "CBA" },
        },
      },
      connection,
    );

    expect(result).toMatchObject({
      kind: "edit",
      event: {
        providerMessageId: "MSG-ORIGINAL",
        content: "CBA",
      },
    });
  });

  it("normalizes an edited protocol message delivered through messages.upsert", () => {
    const result = translator.translate(
      {
        event: "MESSAGES_UPSERT",
        instance: "tenant-support",
        data: {
          key: {
            remoteJid: "5511999999999@s.whatsapp.net",
            fromMe: false,
            id: "EDIT-EVENT",
          },
          message: {
            protocolMessage: {
              key: { id: "MSG-ORIGINAL" },
              type: "MESSAGE_EDIT",
              editedMessage: { conversation: "CBA" },
            },
          },
        },
      },
      connection,
    );

    expect(result).toMatchObject({
      kind: "edit",
      event: {
        providerMessageId: "MSG-ORIGINAL",
        content: "CBA",
      },
    });
  });

  it("keeps a v2.3.7 secret edit as a recoverable edit signal", () => {
    const result = translator.translate(
      {
        event: "MESSAGES_UPSERT",
        instance: "tenant-support",
        data: {
          ID: "EDIT-EVENT",
          Edit: "1",
          key: { remoteJid: "5511999999999@s.whatsapp.net", fromMe: false },
          secretEncryptedMessage: {
            targetMessageKey: { ID: "MSG-ORIGINAL" },
          },
        },
      },
      connection,
    );

    expect(result).toMatchObject({
      kind: "edit",
      event: {
        providerMessageId: "MSG-ORIGINAL",
        content: null,
        providerInstanceName: "tenant-support",
        remoteJid: "5511999999999@s.whatsapp.net",
      },
    });
  });

  it("normalizes reaction messages into canonical reaction events", () => {
    const result = translator.translate(
      {
        event: "MESSAGES_UPSERT",
        instance: "tenant-support",
        data: {
          key: {
            remoteJid: "5511999999999@s.whatsapp.net",
            fromMe: false,
            id: "REACTION-1",
          },
          pushName: "Cliente",
          message: {
            reactionMessage: {
              key: {
                remoteJid: "5511999999999@s.whatsapp.net",
                fromMe: true,
                id: "MSG-TARGET",
              },
              text: "\u{1f44d}",
            },
          },
        },
      },
      connection,
    );

    expect(result).toMatchObject({
      kind: "reaction",
      event: {
        providerMessageId: "MSG-TARGET",
        providerReactionId: "REACTION-1",
        emoji: "\u{1f44d}",
        actorExternalId: "5511999999999@s.whatsapp.net",
        actorName: "Cliente",
      },
    });
  });

  it("extracts owner identity from connection updates", () => {
    expect(
      translator.translate(
        {
          event: "connection.update",
          instance: "tenant-support",
          data: { state: "open", ownerJid: "551199990000@s.whatsapp.net" },
        },
        connection,
      ),
    ).toMatchObject({
      kind: "connection",
      status: MessagingConnectionStatus.CONNECTED,
      ownerExternalId: "551199990000@s.whatsapp.net",
      ownerPhoneNormalized: "+5511999990000",
    });
  });

  it("ignores unknown events safely", () => {
    expect(
      translator.translate({ event: "labels.edit", instance: "x", data: {} }, connection),
    ).toMatchObject({ kind: "ignored", reason: "UNSUPPORTED_EVENT" });
  });

  it("normalizes messages sent from the connected WhatsApp account", () => {
    expect(
      translator.translate(
        {
          event: "MESSAGES_UPSERT",
          instance: "tenant-support",
          data: {
            key: { remoteJid: "5511999990000@s.whatsapp.net", fromMe: true, id: "FROM-ME-1" },
            message: { conversation: "Outbound echo" },
          },
        },
        connection,
      ),
    ).toMatchObject({
      kind: "inbound",
      event: { externalMessageId: "FROM-ME-1", fromMe: true, content: "Outbound echo" },
    });

    expect(
      translator.translate(
        {
          event: "MESSAGES_UPSERT",
          instance: "tenant-support",
          data: {
            key: { remoteJid: "5511999999999@s.whatsapp.net", fromMe: false },
            message: { conversation: "Sem id" },
          },
        },
        connection,
      ),
    ).toMatchObject({ kind: "ignored", reason: "MISSING_MESSAGE_ID" });
  });

  it("preserves WhatsApp list messages sent by an external chatbot", () => {
    const result = translator.translate(
      {
        event: "messages.upsert",
        instance: "tenant-support",
        data: {
          key: { remoteJid: "5511999990000@s.whatsapp.net", fromMe: true, id: "LIST-1" },
          message: {
            listMessage: {
              title: "Olá **Flow iD - Douglas**, Tudo bem?",
              description: "Como deseja o atendimento?",
              buttonText: "Clique para ver",
              sections: [{ title: "Atendimento", rows: [{ rowId: "support", title: "Suporte" }] }],
            },
          },
          messageTimestamp: 1_709_550_600,
        },
      },
      connection,
    );

    expect(result).toMatchObject({
      kind: "inbound",
      event: {
        externalMessageId: "LIST-1",
        fromMe: true,
        content: "Olá **Flow iD - Douglas**, Tudo bem?\n\nComo deseja o atendimento?",
        interactive: {
          kind: "list",
          buttonText: "Clique para ver",
          sections: [{ title: "Atendimento", options: [{ title: "Suporte" }] }],
        },
      },
    });
  });

  it("normalizes native-flow WhatsApp lists for the chat list button", () => {
    const result = translator.translate(
      {
        event: "messages.upsert",
        instance: "tenant-support",
        data: {
          key: { remoteJid: "5511999990000@s.whatsapp.net", fromMe: true, id: "NATIVE-LIST-1" },
          message: {
            interactiveMessage: {
              body: { text: "Como deseja o atendimento?" },
              nativeFlowMessage: {
                buttons: [
                  {
                    name: "single_select",
                    buttonParamsJson: JSON.stringify({
                      title: "Atendimento",
                      sections: [
                        {
                          title: "Escolha uma opção",
                          rows: [
                            { id: "support", title: "Falar com Atendente" },
                            {
                              id: "meeting",
                              title: "Agendar Reunião",
                              description: "Escolha um horário",
                            },
                          ],
                        },
                      ],
                    }),
                  },
                ],
              },
            },
          },
          messageTimestamp: 1_790_000_000,
        },
      },
      connection,
    );

    expect(result).toMatchObject({
      kind: "inbound",
      event: {
        externalMessageId: "NATIVE-LIST-1",
        fromMe: true,
        content: "Como deseja o atendimento?",
        interactive: {
          kind: "list",
          buttonText: "Clique para ver",
          sections: [
            {
              title: "Escolha uma opção",
              options: [
                { title: "Falar com Atendente" },
                { title: "Agendar Reunião", description: "Escolha um horário" },
              ],
            },
          ],
        },
      },
    });
  });

  it.each([
    [
      "list response",
      {
        listResponseMessage: { title: "Suporte", singleSelectReply: { selectedRowId: "support" } },
      },
      "Suporte",
    ],
    [
      "button response",
      { buttonsResponseMessage: { selectedButtonId: "support", selectedDisplayText: "Suporte" } },
      "Suporte",
    ],
    [
      "native flow response",
      {
        interactiveResponseMessage: {
          nativeFlowResponseMessage: {
            paramsJson: JSON.stringify({ id: "support", title: "Suporte" }),
          },
        },
      },
      "Suporte",
    ],
  ])("preserves the selected option from a WhatsApp %s", (_label, message, expected) => {
    expect(
      translator.translate(
        {
          event: "messages.upsert",
          instance: "tenant-support",
          data: {
            key: { remoteJid: "5511999990000@s.whatsapp.net", fromMe: false, id: "REPLY-1" },
            pushName: "Cliente",
            message,
          },
        },
        connection,
      ),
    ).toMatchObject({
      kind: "inbound",
      event: { externalMessageId: "REPLY-1", fromMe: false, content: expected },
    });
  });

  it("returns canonical ignored reasons for invalid inbound payloads", () => {
    expect(
      translator.translate(
        {
          event: "MESSAGES_UPSERT",
          instance: "tenant-support",
          data: {
            key: { remoteJid: "5511999999999@s.whatsapp.net", fromMe: false },
            message: { conversation: "Sem id" },
          },
        },
        connection,
      ),
    ).toMatchObject({ kind: "ignored", reason: "MISSING_MESSAGE_ID" });
  });
});

describe("WhatsApp choice templates", () => {
  const translator = new EvolutionWebhookTranslator();
  const connection = { tenantId: "tenant-a", id: "connection-a" };
  const translate = (message: Record<string, unknown>) =>
    translator.translate(
      {
        event: "messages.upsert",
        instance: "tenant-support",
        data: {
          key: { remoteJid: "5511999990000@s.whatsapp.net", fromMe: false, id: "TEMPLATE-1" },
          message,
        },
      },
      connection,
    );
  const choices = {
    hydratedTitleText: "Atendimento",
    hydratedContentText: "Você está disponível?",
    hydratedFooterText: "Selecione uma opção",
    hydratedButtons: [
      { quickReplyButton: { displayText: "Sim", id: "yes" } },
      { quickReplyButton: { displayText: "Não", id: "no" } },
    ],
  };
  it.each(["hydratedTemplate", "hydratedFourRowTemplate"])(
    "preserves body and options for %s",
    (format) => {
      expect(translate({ templateMessage: { [format]: choices } })).toMatchObject({
        kind: "inbound",
        event: {
          tenantId: "tenant-a",
          connectionId: "connection-a",
          externalMessageId: "TEMPLATE-1",
          content:
            "Atendimento\n\nVocê está disponível?\n\nSelecione uma opção\n\nOpções:\n• Sim\n• Não",
          interactive: {
            kind: "quick-reply",
            options: [{ text: "Sim" }, { text: "Não" }],
          },
        },
      });
    },
  );
  it("reads legacy structured templates only from their hydrated text", () => {
    const hsm = (text: string) => ({
      hydratedHsm: { hydratedTemplate: { hydratedContentText: text } },
    });
    expect(
      translate({
        templateMessage: {
          fourRowTemplate: {
            content: hsm("Disponível?"),
            buttons: [
              { quickReplyButton: { displayText: hsm("Sim"), id: "yes" } },
              { quickReplyButton: { displayText: hsm("Não"), id: "no" } },
            ],
          },
        },
      }),
    ).toMatchObject({
      kind: "inbound",
      event: {
        content: "Disponível?\n\nOpções:\n• Sim\n• Não",
        interactive: { kind: "quick-reply", options: [{ text: "Sim" }, { text: "Não" }] },
      },
    });
  });
  it("does not reconstruct opaque legacy localization parameters", () => {
    expect(
      translate({
        templateMessage: {
          fourRowTemplate: {
            content: { namespace: "business", elementName: "support", params: ["private-value"] },
          },
        },
      }),
    ).toMatchObject({ kind: "ignored", reason: "INVALID_PAYLOAD" });
  });
  it("reads native interactive templates using the provider field name", () => {
    expect(
      translate({
        templateMessage: {
          interactiveMessageTemplate: {
            body: { text: "Escolha" },
            nativeFlowMessage: {
              buttons: [{ name: "quick_reply", buttonParamsJson: '{"display_text":"Sim"}' }],
            },
          },
        },
      }),
    ).toMatchObject({
      kind: "inbound",
      event: {
        content: "Escolha\n\nOpções:\n• Sim",
        interactive: { kind: "quick-reply", options: [{ text: "Sim" }] },
      },
    });
  });
  it("bounds nested hydrated legacy templates", () => {
    let template: Record<string, unknown> = {
      hydratedTemplate: { hydratedContentText: "Hidden after limit" },
    };
    for (let n = 0; n < 8; n++)
      template = { fourRowTemplate: { content: { hydratedHsm: template } } };
    expect(translate({ templateMessage: template })).toMatchObject({
      kind: "ignored",
      reason: "INVALID_PAYLOAD",
    });
  });
  it("preserves URL and call button labels", () => {
    expect(
      translate({
        templateMessage: {
          hydratedTemplate: {
            hydratedContentText: "Contato",
            hydratedButtons: [
              { urlButton: { displayText: "Abrir site", url: "https://example.invalid" } },
              { callButton: { displayText: "Ligar", phoneNumber: "000" } },
            ],
          },
        },
      }),
    ).toMatchObject({
      kind: "inbound",
      event: { content: "Contato\n\nOpções:\n• Abrir site\n• Ligar", media: null },
    });
  });
  it.each([{}, { hydratedButtons: [null, {}, { quickReplyButton: { id: "only-id" } }] }])(
    "keeps empty/malformed templates ignored",
    (hydratedTemplate) => {
      expect(translate({ templateMessage: { hydratedTemplate } })).toMatchObject({
        kind: "ignored",
        reason: "INVALID_PAYLOAD",
      });
    },
  );
  it.each(["ephemeralMessage", "viewOnceMessage"])(
    "handles templates in %s envelopes",
    (wrapper) => {
      expect(
        translate({ [wrapper]: { message: { templateMessage: { hydratedTemplate: choices } } } }),
      ).toMatchObject({
        kind: "inbound",
        event: { content: expect.stringContaining("• Sim\n• Não") },
      });
    },
  );
  it("uses the same extraction for persisted provider messages", () => {
    expect(
      evolutionStoredText({ message: { templateMessage: { hydratedTemplate: choices } } }),
    ).toContain("Opções:\n• Sim\n• Não");
  });
  it("preserves choice-only templates without inventing a body", () => {
    expect(
      translate({
        templateMessage: { hydratedTemplate: { hydratedButtons: choices.hydratedButtons } },
      }),
    ).toMatchObject({ kind: "inbound", event: { content: "Opções:\n• Sim\n• Não" } });
  });
  it("preserves quoted templates as readable text", () => {
    expect(
      translate({
        extendedTextMessage: {
          text: "Sim",
          contextInfo: {
            stanzaId: "ORIGINAL",
            quotedMessage: { templateMessage: { hydratedTemplate: choices } },
          },
        },
      }),
    ).toMatchObject({
      kind: "inbound",
      event: {
        quotedProviderMessageId: "ORIGINAL",
        quotedContentPreview: expect.stringContaining("Você está disponível?"),
      },
    });
  });
  it("keeps existing button messages readable", () => {
    expect(
      translate({
        buttonsMessage: {
          contentText: "Escolha",
          buttons: [{ buttonText: { displayText: "Sim" } }, { buttonText: { displayText: "Não" } }],
        },
      }),
    ).toMatchObject({ kind: "inbound", event: { content: "Escolha\n\nOpções:\n• Sim\n• Não" } });
  });
  it("keeps native flow choices readable", () => {
    expect(
      translate({
        interactiveMessage: {
          body: { text: "Escolha" },
          nativeFlowMessage: {
            buttons: [
              {
                name: "quick_reply",
                buttonParamsJson: JSON.stringify({ display_text: "Sim", id: "yes" }),
              },
            ],
          },
        },
      }),
    ).toMatchObject({ kind: "inbound", event: { content: "Escolha\n\nOpções:\n• Sim" } });
  });
});

it("preserves a hydrated template image with both visible quick-reply choices", () => {
  const result = new EvolutionWebhookTranslator().translate(
    {
      event: "messages.upsert",
      instance: "synthetic-instance",
      data: {
        key: { id: "template-image-1", fromMe: false, remoteJid: "5562984997198@s.whatsapp.net" },
        message: {
          templateMessage: {
            hydratedTemplate: {
              hydratedContentText: "Sobre sua solicitação. Escolha uma opção.",
              imageMessage: {
                url: "https://example.invalid/template.enc",
                mimetype: "image/jpeg",
                mediaKey: "synthetic",
              },
              hydratedButtons: [
                { index: 0, quickReplyButton: { id: "choice-one", displayText: "Quero simular" } },
                { index: 1, quickReplyButton: { id: "choice-two", displayText: "Agora não" } },
              ],
            },
          },
        },
      },
    },
    { id: "connection-a", tenantId: "tenant-a" },
  );
  expect(result).toMatchObject({
    kind: "inbound",
    event: {
      type: "IMAGE",
      content: expect.stringContaining("Sobre sua solicitação"),
      interactive: {
        kind: "quick-reply",
        options: [{ text: "Quero simular" }, { text: "Agora não" }],
      },
      media: { mimetype: "image/jpeg" },
    },
  });
});

it.each(["https://example.com/termo?ref=abc", "http://example.com/termo"])(
  "preserves native CTA link %s",
  (url) => {
    const result = new EvolutionWebhookTranslator().translate(
      {
        event: "messages.upsert",
        instance: "synthetic",
        data: {
          key: { id: "cta-1", fromMe: false, remoteJid: "5562984997198@s.whatsapp.net" },
          message: {
            interactiveMessage: {
              body: { text: "Leia o termo" },
              nativeFlowMessage: {
                buttons: [
                  {
                    name: "cta_url",
                    buttonParamsJson: JSON.stringify({ display_text: "Ler Termo", url }),
                  },
                  {
                    name: "quick_reply",
                    buttonParamsJson: JSON.stringify({ display_text: "Continuar", id: "next" }),
                  },
                ],
              },
            },
          },
        },
      },
      { id: "connection-a", tenantId: "tenant-a" },
    );
    expect(result).toMatchObject({
      kind: "inbound",
      event: {
        interactive: {
          kind: "quick-reply",
          options: [{ text: "Ler Termo", url }, { text: "Continuar" }],
        },
      },
    });
  },
);
it.each([
  "javascript:alert(1)",
  "data:text/html,test",
  "//example.com",
  "https://user:pass@example.com",
  "https://example.com/\nterm",
])("rejects unsafe CTA URL %s without suppressing body", (url) => {
  const result = new EvolutionWebhookTranslator().translate(
    {
      event: "messages.upsert",
      instance: "synthetic",
      data: {
        key: { id: "cta-bad", fromMe: false, remoteJid: "5562984997198@s.whatsapp.net" },
        message: {
          interactiveMessage: {
            body: { text: "Leia o termo" },
            nativeFlowMessage: {
              buttons: [
                {
                  name: "cta_url",
                  buttonParamsJson: JSON.stringify({ display_text: "Ler Termo", url }),
                },
              ],
            },
          },
        },
      },
    },
    { id: "connection-a", tenantId: "tenant-a" },
  );
  expect(result).toMatchObject({
    kind: "inbound",
    event: { interactive: null, content: expect.stringContaining("Leia o termo") },
  });
});
