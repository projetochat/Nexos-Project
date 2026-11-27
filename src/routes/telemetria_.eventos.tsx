import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/telemetria_/eventos")({
  beforeLoad: ({ location }) => {
    throw redirect({
      href: "/configuracoes/eventos-telemetria" + location.searchStr,
      replace: true,
    });
  },
});
