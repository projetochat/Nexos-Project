import { useCallback, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  usePresentedSession,
  captureUnifiedSessionRequestGuard,
} from "@/lib/unified-session-runtime";
import { organizationApi } from "@/lib/trixus-api";
import { parseMenuLayout, type MenuLayout } from "@/lib/menu-layout";
export function useMenuLayout() {
  const user = usePresentedSession((s) => s.user);
  const tenant = user?.empresaId,
    userId = user?.id;
  const enabled = Boolean(tenant && userId && user?.roleKey !== "customer_portal");
  const scope = enabled ? JSON.stringify([tenant, userId]) : null;
  const key = useMemo(
    () => ["trixus", "tenant-menu", tenant ?? null, userId ?? null] as const,
    [tenant, userId],
  );
  const client = useQueryClient();
  const query = useQuery({
    queryKey: key,
    enabled,
    queryFn: async () => {
      const current = captureUnifiedSessionRequestGuard();
      const result = await organizationApi.menu();
      current();
      return result;
    },
    staleTime: 0,
    refetchInterval: 15000,
    refetchOnWindowFocus: true,
  });
  const save = useCallback(
    async (next: MenuLayout | null, expectedRaw: string, expectedScope: string | null) => {
      if (!scope || scope !== expectedScope)
        throw new Error("O usuário ou a empresa mudou. Reabra a configuração.");
      const revision = Number(expectedRaw);
      if (!query.isSuccess || !Number.isSafeInteger(revision) || revision < 0)
        throw new Error("Atualize a configuração de menu antes de salvar.");
      if (!query.data.canConfigure) throw new Error("Seu perfil não pode configurar o menu.");
      const current = captureUnifiedSessionRequestGuard();
      const saved = await organizationApi.updateMenu(next, revision);
      current();
      client.setQueryData(key, saved);
      await client.invalidateQueries({ queryKey: ["trixus", "tenant-menu", tenant] });
    },
    [scope, query.isSuccess, query.data, client, tenant, key],
  );
  const layout = useMemo(
    () =>
      query.data?.configuration ? parseMenuLayout(JSON.stringify(query.data.configuration)) : null,
    [query.data?.configuration],
  );
  return {
    layout,
    raw: String(query.data?.revision ?? 0),
    scope,
    available: enabled && query.isSuccess,
    canConfigure: query.isSuccess && query.data.canConfigure,
    save,
    isLoading: query.isPending,
    isError: query.isError,
    refetch: query.refetch,
  };
}
