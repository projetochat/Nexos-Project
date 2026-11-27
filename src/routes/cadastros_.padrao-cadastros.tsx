import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/cadastros_/padrao-cadastros")({
  beforeLoad: ({ location }) => {
    throw redirect({ href: "/configuracoes/padrao-cadastros" + location.searchStr, replace: true });
  },
});
