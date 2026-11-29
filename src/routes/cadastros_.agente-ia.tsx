import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/cadastros_/agente-ia")({
  beforeLoad: () => {
    throw redirect({ to: "/cadastros/agentes-ia" });
  },
});
