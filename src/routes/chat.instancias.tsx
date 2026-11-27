import { redirect, createFileRoute } from "@tanstack/react-router";
import { Page } from "@/modules/chat/connections";
export const Route = createFileRoute("/chat/instancias")({
  beforeLoad: ({ location }) => {
    throw redirect({ href: "/cadastros/instancias" + location.searchStr, replace: true });
  },
  component: Page,
});
export { GreetingMessageEditor, ServiceHoursTable } from "@/modules/chat/connections";
