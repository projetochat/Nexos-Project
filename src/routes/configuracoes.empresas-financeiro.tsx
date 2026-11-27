import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/configuracoes/empresas-financeiro")({
  beforeLoad: () => {
    throw redirect({ href: "/perfil?aba=financeiro", replace: true });
  },
});
