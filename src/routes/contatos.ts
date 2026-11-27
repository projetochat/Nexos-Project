import { redirect as registrationRedirect } from "@tanstack/react-router";
import { createFileRoute } from "@tanstack/react-router";
import { ContatosPage } from "@/modules/directory/contacts";
export {
  ContatosPage,
  ContactFormModal,
  CountryCodeSelect,
  contactPayload,
} from "@/modules/directory/contacts";

export const Route = createFileRoute("/contatos")({
  beforeLoad: ({ search }) => {
    throw registrationRedirect({
      to: "/cadastros/contatos",
      search: search as never,
      replace: true,
    });
  },
  component: ContatosPage,
});
