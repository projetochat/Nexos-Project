import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/assinaturas_/produtos")({
  beforeLoad: ({ location }) => {
    throw redirect({ href: "/cadastros/assinaturas-produtos" + location.searchStr, replace: true });
  },
});
