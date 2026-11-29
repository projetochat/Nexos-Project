export const SHARED_REGISTRATION_PATHS = {
  "/chat/instancias": "/cadastros/instancias",
  "/chat/etiquetas": "/cadastros/etiquetas",
  "/chat/mensagens-rapidas": "/cadastros/mensagens-rapidas",
  "/chat/grupos": "/cadastros/gerenciar-grupos",
  "/chat/fluxo-bot": "/cadastros/fluxo-bot",
  "/chat/automacoes": "/cadastros/automacoes",

  "/assinaturas": "/cadastros/assinaturas",
  "/clientes": "/cadastros/clientes",
  "/contatos": "/cadastros/contatos",
  "/atendentes": "/cadastros/atendentes",
  "/perfis": "/cadastros/perfis-acesso",
  "/departamentos": "/cadastros/departamentos",
  "/configuracoes/campos-contato": "/configuracoes/campos-adicionais",
  "/configuracoes/padrao-cadastros": "/configuracoes/padrao-cadastros",
  "/configuracoes/empresa": "/configuracoes/empresas",
  "/agente-ia": "/cadastros/agentes-ia",
} as const;
export function sharedRegistrationSourcePath(path: string) {
  if (path === "/cadastros/perfis") return "/perfis";
  return (
    Object.entries(SHARED_REGISTRATION_PATHS).find(([, canonical]) => canonical === path)?.[0] ??
    path
  );
}
