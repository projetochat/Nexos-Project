import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/configuracoes/financeiro")({
  beforeLoad: ({ location }) => {
    throw redirect({
      href: "/configuracoes/empresas-financeiro" + location.searchStr,
      replace: true,
    });
  },
});
