import { redirect, createFileRoute } from "@tanstack/react-router";
import { Page } from "@/modules/directory/tags";
export { Page, TagSoundStatus, EtiquetaForm } from "@/modules/directory/tags";

export const Route = createFileRoute("/chat/etiquetas")({
  beforeLoad: ({ location }) => {
    throw redirect({ href: "/cadastros/etiquetas" + location.searchStr, replace: true });
  },
  component: Page,
});
