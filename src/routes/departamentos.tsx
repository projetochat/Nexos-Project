import { redirect as registrationRedirect } from "@tanstack/react-router";
import { createFileRoute } from "@tanstack/react-router";
import { Page } from "@/modules/directory/departments";
export {
  Page,
  DepartamentoForm,
  DepartmentInstanceMultiSelect,
} from "@/modules/directory/departments";
export type { DepartamentoFormData } from "@/modules/directory/departments";

export const Route = createFileRoute("/departamentos")({
  beforeLoad: ({ search }) => {
    throw registrationRedirect({
      to: "/cadastros/departamentos",
      search: search as never,
      replace: true,
    });
  },
  component: Page,
});
