import { createFileRoute } from "@tanstack/react-router";
import { Page as RegistrationPage } from "./perfis";
export const Route = createFileRoute("/cadastros_/perfis-acesso")({
  validateSearch: (search: Record<string, unknown>) => ({
    edit: typeof search.edit === "string" ? search.edit : undefined,
    tab:
      search.tab === "visualizacao" || search.tab === "acessos" || search.tab === "jornada"
        ? search.tab
        : undefined,
  }),
  head: () => ({ meta: [{ title: "Trixus | App" }] }),
  component: () => <RegistrationPage />,
});
