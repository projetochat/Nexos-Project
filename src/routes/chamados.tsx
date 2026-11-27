import { createFileRoute } from "@tanstack/react-router";
import { validateTicketSearch } from "@/lib/ticket-search";
import { ChamadosPage } from "@/modules/tickets/page";
export { ChamadosPage, TicketEditor } from "@/modules/tickets/page";

export const Route = createFileRoute("/chamados")({
  validateSearch: validateTicketSearch,
  head: () => ({
    meta: [
      { title: "Trixus | App" },
      { name: "description", content: "Chamados gerenciados pela API Trixus." },
    ],
  }),
  component: InternalChamadosRoute,
});

function InternalChamadosRoute() {
  return <ChamadosPage mode="internal" search={Route.useSearch()} />;
}
