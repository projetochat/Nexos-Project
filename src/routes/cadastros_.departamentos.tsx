import { createFileRoute } from "@tanstack/react-router";
import { Page as RegistrationPage } from "./departamentos";
export const Route = createFileRoute("/cadastros_/departamentos")({
  head: () => ({ meta: [{ title: "Trixus | App" }] }),
  component: () => <RegistrationPage />,
});
