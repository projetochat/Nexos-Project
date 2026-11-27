import type { ReactNode } from "react";
import { useSession } from "@/lib/session";
import { hasCentralAccess } from "@/lib/central-module";
/** Visibility follows current effective grants; API guards remain authoritative. */
export function CentralAction({
  permission,
  children,
}: {
  permission: string;
  children: ReactNode;
}) {
  const user = useSession((s) => s.user);
  return hasCentralAccess(user?.permissions, user?.roleKey) &&
    user?.permissions?.includes(permission)
    ? children
    : null;
}
