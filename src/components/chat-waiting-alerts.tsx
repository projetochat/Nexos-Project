import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { TriangleAlert } from "lucide-react";
import { Modal } from "@/components/modal";
import { Button } from "@/components/ui-kit";
import { formatWaitingDuration } from "@/lib/waiting-duration";
import { apiRequest } from "@/lib/trixus-api";
import {
  captureUnifiedSessionRequestGuard,
  usePresentedSession,
} from "@/lib/unified-session-runtime";
import { tenantModules, useTenantEntitlements } from "@/hooks/use-tenant-entitlements";
import { useQueuePrefs } from "@/lib/queue-prefs";
type WaitingItem = {
  conversationId: string;
  protocol: string | null;
  contactName: string;
  queue: string;
  minutes: number;
};
type Popup = { enabled: boolean; items: WaitingItem[] };
/** The query cache retains a claimed popup across shell remounts; it is always tenant/user scoped. */
export function ChatWaitingAlerts() {
  const user = usePresentedSession((s) => s.user);
  const entitlement = useTenantEntitlements();
  const modules = tenantModules(
    entitlement.data?.features,
    !!entitlement.data && !entitlement.isError,
  );
  const client = useQueryClient();
  const queues = useQueuePrefs();
  const scope = [user?.empresaId, user?.id];
  const popupKey = ["trixus", "chat-waiting-popup", ...scope];
  const popup = useQuery<Popup>({
    queryKey: popupKey,
    queryFn: () => ({ enabled: false, items: [] }),
    enabled: false,
  });
  useQuery({
    queryKey: ["trixus", "chat-waiting-claim", ...scope],
    queryFn: async () => {
      const guard = captureUnifiedSessionRequestGuard();
      const result = await apiRequest<Popup>("/chat/waiting/alerts/claim", { method: "POST" });
      guard();
      if (result.enabled && result.items.length) client.setQueryData(popupKey, result);
      return result.enabled;
    },
    enabled:
      !!user?.permissions?.includes("conversations.read") &&
      modules.chat &&
      user.roleKey !== "customer_portal",
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    retry: false,
    staleTime: 20_000,
  });
  if (
    !modules.chat ||
    !user?.permissions?.includes("conversations.read") ||
    !popup.data?.enabled ||
    !popup.data.items.length
  )
    return null;
  const acknowledge = () => client.setQueryData(popupKey, { enabled: true, items: [] });
  return (
    <Modal
      open
      onClose={() => {}}
      title="Clientes em Espera"
      dismissible={false}
      closeOnBackdrop={false}
      initialFocus="[data-waiting-acknowledge]"
      className="!max-h-[70dvh]"
      footer={
        <Button
          variant="secondary"
          data-waiting-acknowledge
          onClick={acknowledge}
          className="!border-emerald-200 !bg-emerald-100 !text-emerald-900 hover:!bg-emerald-200 dark:!border-emerald-700 dark:!bg-emerald-200 dark:!text-emerald-950 dark:hover:!bg-emerald-300"
        >
          Ciente
        </Button>
      }
    >
      <div className="mb-3 flex items-center gap-2 text-sm text-rose-600">
        <TriangleAlert className="h-5 w-5 shrink-0" />
        Confira as conversas aguardando resposta.
      </div>
      {queues.map((queue) => {
        const items = popup.data!.items.filter((item) => item.queue === queue.id);
        return items.length ? (
          <section key={queue.id} className="mt-3 first:mt-0">
            <h3 className="text-xs font-semibold text-muted-foreground">{queue.label}</h3>
            {items.map((item) => (
              <div key={item.conversationId} className="mt-2 border-b border-border pb-2 text-sm">
                <span>{item.protocol ? `#${item.protocol}` : "Sem protocolo"}</span>
                {" · "}
                {item.contactName}
                <span className="block text-xs text-muted-foreground">
                  {"Aguardando há "}
                  {formatWaitingDuration(item.minutes)}
                </span>
              </div>
            ))}
          </section>
        ) : null;
      })}
    </Modal>
  );
}
export function WaitingCustomersCard({
  filters,
}: {
  filters: { connectionId?: string; customerId?: string; departmentId?: string };
}) {
  const user = usePresentedSession((s) => s.user);
  const query = useQuery({
    queryKey: ["trixus", "chat-waiting-summary", user?.empresaId, user?.id, filters],
    queryFn: ({ signal }) => {
      const params = new URLSearchParams(
        Object.entries(filters).filter((entry): entry is [string, string] => !!entry[1]),
      );
      return apiRequest<{ enabled: boolean; count: number }>(`/chat/waiting/summary?${params}`, {
        signal,
      });
    },
    enabled:
      !!user?.empresaId &&
      !!user.permissions?.some((p) => p === "dashboard.read" || p === "conversations.read"),
    refetchInterval: 30_000,
    retry: false,
  });
  if (!query.data?.enabled) return null;
  return (
    <div
      data-indicator-full-row
      className={`col-span-2 rounded-xl border border-border p-4 md:col-span-1 ${query.data.count ? "bg-rose-50 text-rose-700 dark:bg-rose-950/20 dark:text-rose-300" : "bg-card text-muted-foreground"}`}
      title="Conversas que ultrapassaram o tempo configurado desde a primeira mensagem ainda sem resposta."
    >
      <p className="text-xs uppercase tracking-widest">Clientes em Espera</p>
      <div className="mt-3 flex items-center justify-between">
        <strong className="text-3xl">{query.data.count}</strong>
        <TriangleAlert className="h-6 w-6" />
      </div>
    </div>
  );
}
