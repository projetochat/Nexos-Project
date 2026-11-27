import { createFileRoute } from "@tanstack/react-router";
import { RegistrationsPage } from "@/components/registrations-page";
export const Route = createFileRoute("/cadastros")({
  head: () => ({ meta: [{ title: "Trixus | App" }] }),
  component: RegistrationsPage,
});
