import { useSearch } from "@tanstack/react-router";
import { ChamadosPage } from "./page";

export function InternalTicketsWorkspace() {
  return <ChamadosPage mode="internal" search={useSearch({ from: "/chamados" })} />;
}

export function PortalTicketsWorkspace() {
  return (
    <ChamadosPage
      mode="customer_portal"
      search={useSearch({ from: "/portal-cliente_/chamados" })}
    />
  );
}
