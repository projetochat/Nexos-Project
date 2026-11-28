import {
  publicAssetUrl as shareAssetUrl,
  publicSetting as shareSetting,
} from "@/lib/public-runtime-config";
import { AuthenticatedWorkspaceWarmup } from "@/components/authenticated-workspace-warmup";
import { tenantModules, useTenantEntitlements } from "@/hooks/use-tenant-entitlements";
import { conversationApi } from "@/lib/trixus-api";
import { useQuery, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Toaster } from "sonner";

import appCss from "../styles.css?url";
import { FAVICON_HREF } from "../lib/favicon";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { ThemeProvider } from "../components/theme-provider";
import { appTitleWithUnreadConversations, surfaceRedirect } from "../lib/app-surface";
import {
  usePresentedSession as useSession,
  useUnifiedSessionRuntime,
  unifiedSessionCacheScope,
  onUnifiedSessionContextBoundary,
  captureUnifiedSessionRequestGuard,
} from "@/lib/unified-session-runtime";
import {
  clearAuthorizationCache,
  clearStaleConversationAuthorizationCache,
  conversationAuthorizationScope,
} from "@/lib/conversation-query-authorization";
import { onRealtimeEvent, disconnectRealtime } from "@/lib/realtime/client";

function NotFoundComponent() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-3 text-xl font-semibold text-foreground">Página não encontrada</h2>
        <p data-screen-subtitle="description" className="mt-2 text-sm text-muted-foreground">
          A página que você procura não existe ou foi movida.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:brightness-110"
          >
            Voltar ao início
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: { error: Error; reset: () => void }) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-dvh items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          Esta página não carregou
        </h1>
        <p data-screen-subtitle="description" className="mt-2 text-sm text-muted-foreground">
          Algo deu errado. Tente recarregar ou voltar ao início.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              if ("requiresUiDocumentReload" in error && error.requiresUiDocumentReload === true) {
                window.location.reload();
                return;
              }
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:brightness-110"
          >
            Tentar novamente
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-border bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-surface-2"
          >
            Início
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Trixus | App" },
      {
        name: "description",
        content:
          "Trixus é a plataforma SaaS de atendimento empresarial via WhatsApp: organize equipes, centralize conversas e transforme suporte em produtividade.",
      },
      { name: "author", content: "Trixus" },
      { property: "og:title", content: "Trixus — Atendimento com clareza" },
      {
        property: "og:description",
        content:
          "Centralize conversas, organize equipes e escale seu atendimento com inteligência.",
      },
      { property: "og:type", content: "website" },
      {
        property: "og:image",
        content: new URL(
          shareAssetUrl("/trixus-logo.png"),
          shareSetting("VITE_TRIXUS_TENANT_APP_URL", import.meta.env.VITE_TRIXUS_TENANT_APP_URL) ||
            "http://localhost:3000/",
        ).toString(),
      },
      { property: "og:image:alt", content: "Trixus — Soluções que conectam" },
      {
        name: "twitter:image",
        content: new URL(
          shareAssetUrl("/trixus-logo.png"),
          shareSetting("VITE_TRIXUS_TENANT_APP_URL", import.meta.env.VITE_TRIXUS_TENANT_APP_URL) ||
            "http://localhost:3000/",
        ).toString(),
      },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "icon", href: FAVICON_HREF, type: "image/x-icon" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Geist+Mono:wght@400;500&display=swap",
      },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR" className="light" style={{ colorScheme: "light" }}>
      <head>
        <HeadContent />
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem('trixus.theme')||'light';var r=t==='system'?(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):t;var e=document.documentElement;e.classList.remove('dark','light');e.classList.add(r);e.style.colorScheme=r;}catch(e){}})();`,
          }}
        />
      </head>
      <body className="font-sans antialiased">
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function SessionHydrator() {
  useEffect(() => {
    let cancelled = false;
    let stopSync: (() => void) | undefined;
    Promise.all([import("@/lib/session"), import("@/lib/cross-tab-session-sync")]).then(
      ([{ hydrateSession }, { startCrossTabSessionSync }]) => {
        if (cancelled) return;
        stopSync = startCrossTabSessionSync();
        void hydrateSession();
      },
    );
    return () => {
      cancelled = true;
      stopSync?.();
    };
  }, []);
  return null;
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  useUnifiedSessionRuntime();
  const contextKey = unifiedSessionCacheScope()?.join(":") ?? "anonymous";
  useEffect(
    () =>
      onUnifiedSessionContextBoundary(() => {
        disconnectRealtime();
        void queryClient.cancelQueries();
        queryClient.clear();
      }),
    [queryClient],
  );
  useEffect(() => () => disconnectRealtime(), [contextKey]);

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <HostSurfaceGate>
          <SessionHydrator />
          <BrowserTitleController />
          <SessionAuthorizationBoundary queryClient={queryClient} />
          <AuthenticatedWorkspaceWarmup>
            <Outlet key={contextKey} />
          </AuthenticatedWorkspaceWarmup>
          <Toaster
            position="top-right"
            richColors
            closeButton
            toastOptions={{
              classNames: {
                toast: "!bg-card !text-foreground !border !border-border !shadow-elevated",
              },
            }}
          />
        </HostSurfaceGate>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

function BrowserTitleController() {
  const user = useSession((state) => state.user);
  const entitlements = useTenantEntitlements(!!user && user.roleKey !== "customer_portal");
  const modules = tenantModules(
    entitlements.data?.features,
    !!entitlements.data && !entitlements.isError,
  );
  const enabled =
    !!user &&
    user.roleKey !== "customer_portal" &&
    modules.chat &&
    !!user.permissions?.includes("conversations.read");
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const unread = useQuery({
    queryKey: ["trixus", "browser-title-unread", conversationAuthorizationScope(user)],
    queryFn: async () => {
      const assertCurrent = captureUnifiedSessionRequestGuard();
      const result = await conversationApi.unreadTotal();
      assertCurrent();
      return result;
    },
    enabled,
    refetchInterval: enabled ? 30000 : false,
    retry: false,
  });
  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refetch = unread.refetch;
    const unsubscribe = onRealtimeEvent(() => {
      if (timer) return;
      timer = setTimeout(() => {
        timer = undefined;
        void refetch();
      }, 200);
    });
    return () => {
      unsubscribe();
      if (timer) clearTimeout(timer);
    };
  }, [enabled, unread.refetch]);
  const title = appTitleWithUnreadConversations(enabled ? (unread.data?.unreadCount ?? 0) : 0);
  useEffect(() => {
    const apply = () => {
      if (document.title !== title) document.title = title;
    };
    apply();
    const observer = new MutationObserver(apply);
    observer.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, [pathname, title]);
  return null;
}

function SessionAuthorizationBoundary({ queryClient }: { queryClient: QueryClient }) {
  const user = useSession((state) => state.user);
  const impersonating = useSession((state) => state.impersonating);
  const scope = conversationAuthorizationScope(user);
  const fingerprint = `${scope}:${impersonating?.sessionId ?? "direct"}`;
  const previousFingerprint = useRef<string | null>(null);

  useEffect(() => {
    const previous = previousFingerprint.current;
    previousFingerprint.current = fingerprint;
    if (previous === null || previous === fingerprint) return;
    disconnectRealtime();
    if (!user) {
      void clearAuthorizationCache(queryClient);
      return;
    }
    void clearStaleConversationAuthorizationCache(queryClient, scope);
  }, [fingerprint, queryClient, scope, user]);

  return null;
}

function HostSurfaceGate({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const destination =
    typeof window === "undefined"
      ? null
      : surfaceRedirect({ hostname: window.location.hostname, pathname });
  useEffect(() => {
    if (destination && destination !== window.location.href) {
      window.location.replace(destination);
      return;
    }
    setReady(true);
  }, [destination]);
  return ready && !destination ? children : null;
}
