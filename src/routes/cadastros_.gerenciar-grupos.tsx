import { createFileRoute } from "@tanstack/react-router";
import { GroupsPage } from "@/modules/chat/groups";
export const Route = createFileRoute("/cadastros_/gerenciar-grupos")({ component: GroupsPage });
