import { createFileRoute, redirect } from "@tanstack/react-router";

import { normalizeTab } from "@/lib/platform-settings-tab";
import { PLATFORM_CONTEXT_PATHS } from "@/lib/screen-context-paths";
export const Route = createFileRoute("/assinaturas_/configuracoes")({
  validateSearch: (search: Record<string, unknown>) => ({ tab: normalizeTab(search.tab) }),
  beforeLoad: ({ search }) => {
    throw redirect({ to: PLATFORM_CONTEXT_PATHS[search.tab], replace: true });
  },
});
