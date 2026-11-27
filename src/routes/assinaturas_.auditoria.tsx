import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/assinaturas_/auditoria")({
  beforeLoad: ({ location }) => {
    throw redirect({ href: "/configuracoes/auditoria" + location.searchStr, replace: true });
  },
});
