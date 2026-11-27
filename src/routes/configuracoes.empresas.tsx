import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/configuracoes/empresas")({
  beforeLoad: () => {
    throw redirect({ href: "/perfil?aba=empresa", replace: true });
  },
});
