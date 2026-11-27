import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/telemetria_/integracoes")({
  beforeLoad: ({ location }) => {
    throw redirect({
      href: "/configuracoes/integracoes-telemetria" + location.searchStr,
      replace: true,
    });
  },
});
