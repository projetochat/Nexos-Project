import { createFileRoute } from "@tanstack/react-router";
import { ContatosPage as RegistrationPage } from "./contatos";
export const Route = createFileRoute("/cadastros_/contatos")({
  head: () => ({ meta: [{ title: "Trixus | App" }] }),
  component: () => <RegistrationPage />,
});
