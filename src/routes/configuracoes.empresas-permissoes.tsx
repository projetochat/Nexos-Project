import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/configuracoes/empresas-permissoes")({
  beforeLoad: () => {
    throw redirect({ href: "/configuracoes/empresas", replace: true });
  },
});
