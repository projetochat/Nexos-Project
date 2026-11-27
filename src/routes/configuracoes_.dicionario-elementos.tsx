import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/configuracoes_/dicionario-elementos")({
  beforeLoad: ({ location }) => {
    throw redirect({
      href: "/configuracoes/empresas-dicionario-elementos" + location.searchStr,
      replace: true,
    });
  },
});
