import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Modal, Button } from "@/components/trixus-library";
import { conversationApi, organizationApi } from "@/lib/trixus-api";
import { usePresentedSession } from "@/lib/unified-session-runtime";
import { conversationAuthorizationScope } from "@/lib/conversation-query-authorization";
import { currentTransferQueue } from "@/lib/conversation-transfer";
import { invalidateConversationQueries } from "@/lib/realtime/invalidate-conversation";
import { TransferModal } from "./transfer-modal";

/** Reuses the conversation transfer UI without navigating away from the inbox. */
export function ListConversationTransfer({
  conversationId,
  onClose,
}: {
  conversationId: string;
  onClose: () => void;
}) {
  const user = usePresentedSession((state) => state.user);
  const scope = conversationAuthorizationScope(user);
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: ["trixus", "conversations", conversationId, "list-transfer", scope],
    queryFn: async () => {
      const [conversation, options, departments, memberships, routing] = await Promise.all([
        conversationApi.get(conversationId),
        conversationApi.transferOptions(conversationId),
        organizationApi.listChatDepartments(),
        organizationApi.listUsers(),
        conversationApi.routing(conversationId),
      ]);
      return { conversation, options, departments, memberships, routing };
    },
    staleTime: 0,
  });
  const data = query.data;
  const agents = React.useMemo(
    () =>
      data?.memberships
        .filter(
          (m) =>
            m.status === "ACTIVE" &&
            m.user.status === "ACTIVE" &&
            m.user.id !== data.conversation.agent_id &&
            data.options.membershipIds.includes(m.id),
        )
        .map((m) => ({
          id: m.id,
          nome: m.presentationName?.trim() || m.user.presentationName?.trim() || m.user.name,
        })) ?? [],
    [data],
  );
  const departments = React.useMemo(
    () =>
      data?.departments
        .filter(
          (d) =>
            d.id !== data.conversation.department_id && data.options.departmentIds.includes(d.id),
        )
        .map((d) => ({ id: d.id, nome: d.name })) ?? [],
    [data],
  );
  const submit = async (operation: () => Promise<unknown>) => {
    try {
      await operation();
      await invalidateConversationQueries(qc, conversationId);
      toast.success(
        <span>
          Conversa de <strong>"{data?.conversation.contact?.nome || "Contato"}"</strong>{" "}
          transferida.
        </span>,
      );
      onClose();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Não foi possível transferir a conversa.",
      );
    }
  };
  if (!data || query.isError)
    return (
      <Modal open onClose={onClose} title="Transferir Atendimento">
        <div role={query.isError ? "alert" : "status"}>
          {query.isError ? (
            <>
              Não foi possível carregar as opções.{" "}
              <Button size="sm" onClick={() => void query.refetch()}>
                Tentar novamente
              </Button>
            </>
          ) : (
            "Carregando opções de transferência…"
          )}
        </div>
      </Modal>
    );
  return (
    <TransferModal
      open
      onClose={onClose}
      agents={agents}
      departments={departments}
      currentStatus={currentTransferQueue(data.conversation)}
      administrativeIntervention={
        user?.role === "admin" && Boolean(data.routing?.preferredMembershipId)
      }
      onSubmitAgent={(membershipId, interventionReason) =>
        submit(() => conversationApi.assign(conversationId, { membershipId, interventionReason }))
      }
      onSubmitDepartment={(departmentId) =>
        submit(() => conversationApi.transferDepartment(conversationId, departmentId))
      }
      onSubmitStatus={(status) =>
        submit(() =>
          conversationApi.updateStatus(conversationId, status === "fila" ? "aberta" : "aguardando"),
        )
      }
    />
  );
}
