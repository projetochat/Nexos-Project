import { createFileRoute } from "@tanstack/react-router";
import { AtendentesPage as RegistrationPage } from "./atendentes";
export const Route = createFileRoute("/cadastros_/atendentes")({
  head: () => ({ meta: [{ title: "Trixus | App" }] }),
  component: () => <RegistrationPage />,
});
