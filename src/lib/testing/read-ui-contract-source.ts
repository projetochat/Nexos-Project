import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
/** Structural contracts follow extracted routes and still examine their host registration. */
export function readUiContractSource(path: URL | string, encoding: "utf8"): string {
  let url = typeof path === "string" ? pathToFileURL(resolve(path)) : path;
  // Historical structural tests retain their original locator; inspect the current pure TS route adapter.
  if (url.pathname.endsWith("/routes/contatos.tsx")) url = new URL("./contatos.ts", url);
  if (url.pathname.endsWith("/routes/clientes.tsx"))
    url = new URL("./cadastros_.clientes.tsx", url);
  const redirectedRoutes: Record<string, string> = {
    "agendamentos.tsx": "chat.agendamentos.tsx",
    "automacoes.tsx": "chat.automacoes.tsx",
  };
  const redirectedName = url.pathname.split("/").at(-1)!;
  if (url.pathname.includes("/routes/") && redirectedRoutes[redirectedName]) {
    return (
      readFileSync(url, encoding) +
      "\n" +
      readFileSync(new URL(`./${redirectedRoutes[redirectedName]}`, url), encoding)
    );
  }
  if (url.pathname.endsWith("/routes/inbox.index.tsx")) url = new URL("./chat.index.tsx", url);
  if (url.pathname.endsWith("/routes/inbox.$conversationId.tsx"))
    url = new URL("./chat.$conversationId.tsx", url);
  const map: Record<string, string> = {
    "chat.index.tsx": "chat/inbox",
    "chat.$conversationId.tsx": "chat/conversation",
    "inbox.index.tsx": "chat/inbox",
    "inbox.$conversationId.tsx": "chat/conversation",
    "grupos.tsx": "chat/groups",
    "instancias.tsx": "chat/connections",
    "mensagens-rapidas.tsx": "chat/quick-replies",
    "filas.tsx": "chat/queues",
    "campanhas.tsx": "campaigns/page",
    "-historico-page.tsx": "chat/history",
    "contatos.tsx": "directory/contacts",
    "contatos.ts": "directory/contacts",
    "clientes.tsx": "directory/customers",
    "cadastros_.clientes.tsx": "directory/customers",
    "etiquetas.tsx": "directory/tags",
    "departamentos.tsx": "directory/departments",
  };
  if (url.pathname.endsWith("/routes/chamados.tsx"))
    return readFileSync(new URL("../../modules/tickets/page.tsx", import.meta.url), encoding);
  const name = url.pathname.split("/").at(-1)!;
  return url.pathname.includes("/routes/") && map[name]
    ? readFileSync(url, encoding) +
        "\n" +
        readFileSync(new URL(`../../modules/${map[name]}.tsx`, import.meta.url), encoding) +
        (map[name] === "directory/contacts"
          ? "\n" + readFileSync(new URL("../contact-payload.ts", import.meta.url), encoding)
          : "")
    : readFileSync(path, encoding);
}
