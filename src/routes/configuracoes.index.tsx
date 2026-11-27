import { createFileRoute } from "@tanstack/react-router";
import { SettingsHub } from "@/components/settings-hub";
export const Route = createFileRoute("/configuracoes/")({ component: SettingsHub });
