import { redirect, createFileRoute } from "@tanstack/react-router";
import { GroupsPage } from "@/modules/chat/groups";
export const Route = createFileRoute("/chat/grupos")({
  beforeLoad: ({ location }) => {
    throw redirect({ href: "/cadastros/gerenciar-grupos" + location.searchStr, replace: true });
  },
  component: GroupsPage,
});
export { CreateGroupModal, GroupDetailModal } from "@/modules/chat/groups";
