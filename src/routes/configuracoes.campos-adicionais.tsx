import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/configuracoes/campos-adicionais")({
  beforeLoad: ({ location }) => {
    throw redirect({
      href: "/configuracoes/empresas-campos-adicionais" + location.searchStr,
      replace: true,
    });
  },
});
