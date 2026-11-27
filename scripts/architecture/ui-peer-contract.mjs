/** Versioned exports between independent modules. React/router/query/session remain host singletons. */
export const uiPeerContracts = Object.freeze(
  [
    {
      specifier: "@/routes/contatos",
      domain: "directory",
      source: "contacts.tsx",
      exports: ["ContactFormModal", "CountryCodeSelect", "contactPayload"],
    },
    {
      specifier: "@/routes/departamentos",
      domain: "directory",
      source: "departments.tsx",
      exports: ["DepartamentoForm", "DepartmentInstanceMultiSelect"],
    },
    {
      specifier: "@/routes/etiquetas",
      domain: "directory",
      source: "tags.tsx",
      exports: ["EtiquetaForm", "TagSoundStatus"],
    },
    {
      specifier: "@/routes/mensagens-rapidas",
      domain: "chat",
      source: "quick-replies.tsx",
      exports: ["QuickReplyEditor"],
    },
    {
      specifier: "@/modules/tickets/page",
      domain: "tickets",
      source: "page.tsx",
      exports: ["TicketEditor"],
    },
  ].map((contract) => Object.freeze({ ...contract, exports: Object.freeze(contract.exports) })),
);
export const uiPeerOwners = Object.freeze(
  Object.fromEntries(uiPeerContracts.map(({ specifier, domain }) => [specifier, domain])),
);
