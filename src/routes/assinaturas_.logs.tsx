import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/assinaturas_/logs")({
  beforeLoad: ({ location }) => {
    throw redirect({ href: "/configuracoes/logs" + location.searchStr, replace: true });
  },
});
