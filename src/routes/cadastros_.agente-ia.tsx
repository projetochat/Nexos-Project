import { createFileRoute } from "@tanstack/react-router";
import { Sparkles } from "lucide-react";
import { ComingSoonPage } from "@/components/coming-soon-page";
export const Route = createFileRoute("/cadastros_/agente-ia")({
  component: () => (
    <ComingSoonPage
      title="Agente de IA"
      icon={<Sparkles className="h-6 w-6" />}
      description="O Agente de IA do Chat está sendo preparado e estará disponível em breve."
    />
  ),
});
