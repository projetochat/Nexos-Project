import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/atendimento/clientes")({
  head: () => ({ meta: [{ title: "Trixus | App" }] }),
  beforeLoad: () => {
    throw redirect({ to: "/contatos" });
  },
});
