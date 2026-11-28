import { createFileRoute } from "@tanstack/react-router";
import { InboxIndex } from "@/modules/chat/inbox";
export const Route = createFileRoute("/chat/kanban")({ component: InboxIndex });
