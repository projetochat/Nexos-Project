import { createFileRoute } from "@tanstack/react-router";
import { Page } from "@/modules/chat/queues";
export const Route = createFileRoute("/chat/filas")({
  head: () => ({ meta: [{ title: "Trixus | App" }] }),
  component: Page,
});
