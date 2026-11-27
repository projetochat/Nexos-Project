import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/assinaturas_/licencas")({
  beforeLoad: ({ location }) => {
    throw redirect({ href: "/configuracoes/licencas" + location.searchStr, replace: true });
  },
});
