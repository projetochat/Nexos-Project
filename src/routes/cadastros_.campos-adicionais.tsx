import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/cadastros_/campos-adicionais")({
  beforeLoad: ({ location }) => {
    throw redirect({
      href: "/configuracoes/campos-adicionais" + location.searchStr,
      replace: true,
    });
  },
});
