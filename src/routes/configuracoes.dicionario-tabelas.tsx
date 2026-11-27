import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/configuracoes/dicionario-tabelas")({
  beforeLoad: () => {
    throw redirect({ href: "/configuracoes/empresas-dicionario-tabelas", replace: true });
  },
});
