import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/assinaturas_/monitoramento")({
  beforeLoad: ({ location }) => {
    throw redirect({ href: "/configuracoes/monitoramento" + location.searchStr, replace: true });
  },
});
