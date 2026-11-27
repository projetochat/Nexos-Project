import { createFileRoute } from "@tanstack/react-router";
import { QuickRepliesPage } from "@/modules/chat/quick-replies";
export const Route = createFileRoute("/cadastros_/mensagens-rapidas")({
  component: QuickRepliesPage,
});
