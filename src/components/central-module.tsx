import * as React from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { AppShell } from "./app-shell";
import { useSession } from "@/lib/session";
import {
  canAccessCentralRoute,
  hasCentralAccess,
  centralHome,
  isCentralRoute,
} from "@/lib/central-module";
export function CentralModule({
  children,
  authorizationPath,
}: {
  children: React.ReactNode;
  authorizationPath?: string;
}) {
  const user = useSession((s) => s.user);
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();
  const allowed = canAccessCentralRoute(
    authorizationPath ?? pathname,
    user?.permissions,
    user?.roleKey,
  );
  React.useEffect(() => {
    if (
      isCentralRoute(pathname) &&
      user &&
      hasCentralAccess(user.permissions, user.roleKey) &&
      !allowed
    )
      void navigate({ to: centralHome(user.permissions) as never });
  }, [user, allowed, navigate, pathname]);
  return (
    <AppShell>
      {allowed ? (
        children
      ) : (
        <p className="p-6 text-sm text-muted-foreground">
          Seu perfil não possui acesso a esta área administrativa.
        </p>
      )}
    </AppShell>
  );
}
