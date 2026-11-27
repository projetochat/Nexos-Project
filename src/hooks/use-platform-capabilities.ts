import { hasCentralAccess } from "@/lib/central-module";
import { useQuery } from "@tanstack/react-query";
import { platformApi } from "@/lib/trixus-api";
import { useSession } from "@/lib/session";
/** Central grants are returned by the protected control plane, never inferred from tenant_admin. */
export function usePlatformCapabilities() {
  const user = useSession((s) => s.user);
  const result = useQuery({
    queryKey: [
      "central",
      "capabilities",
      user?.empresaId ?? null,
      user?.id ?? null,
      user?.roleId ?? null,
      user?.permissions ?? [],
    ],
    queryFn: platformApi.capabilities,
    enabled: hasCentralAccess(user?.permissions, user?.roleKey),
    staleTime: 15_000,
  });
  return {
    ...result,
    can: (permission: string) =>
      hasCentralAccess(user?.permissions, user?.roleKey) &&
      user?.permissions?.includes(permission) === true &&
      Boolean(result.data?.permissions.includes(permission)),
  };
}
