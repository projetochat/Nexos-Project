import { useRegistrationGroupsWithMenuFallback } from "@/hooks/use-app-shell-navigation";
import { hubGroupIconColor } from "@/lib/hub-group-style";
import { navigationOriginState } from "@/lib/page-navigation-origin";
import * as React from "react";
import { Link } from "@tanstack/react-router";
import { Database, Search, ChevronRight } from "lucide-react";
import { registrationIcons as icons } from "./registration-icons";
import { AppShell, PageContainer } from "@/components/app-shell";
import { useTenantEntitlements } from "@/hooks/use-tenant-entitlements";
import { SearchInput } from "@/components/ui-kit";

export function RegistrationsPage() {
  const entitlements = useTenantEntitlements();
  const [query, setQuery] = React.useState("");
  const groups = useRegistrationGroupsWithMenuFallback(query);
  return (
    <AppShell>
      <PageContainer>
        <div className="mb-6 flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <div className="rounded-xl bg-primary/10 p-2.5 text-primary">
              <Database className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Cadastros</h1>
              <p data-screen-subtitle="description" className="mt-1 text-sm text-muted-foreground">
                Gerencie os cadastros do seu negócio em um só lugar.
              </p>
            </div>
          </div>
          <div className="flex w-full items-center gap-2 sm:w-auto">
            <div className="relative min-w-0 flex-1 sm:w-80">
              <SearchInput
                ariaLabel="Buscar cadastro"
                placeholder="Buscar cadastro..."
                value={query}
                onChange={setQuery}
              />
            </div>
          </div>
        </div>
        <div className="space-y-6">
          {groups.map((group) => {
            const Icon = icons[group.icon] ?? Database;
            return (
              <section
                key={group.id}
                aria-labelledby={`registration-${group.id}`}
                className="space-y-3"
              >
                <div className="grid grid-cols-[1.25rem_1fr] items-center gap-x-3 gap-y-1 border-b-2 border-primary/20 px-1 py-3">
                  <Icon className={`h-5 w-5 ${hubGroupIconColor(group.id)}`} />
                  <h2
                    id={`registration-${group.id}`}
                    className="text-lg font-semibold tracking-tight text-foreground sm:text-xl"
                  >
                    {group.title}
                  </h2>
                  <p
                    data-screen-subtitle="description"
                    className="col-start-2 text-xs text-muted-foreground"
                  >
                    {group.description}
                  </p>
                </div>
                <div className="grid gap-2 md:grid-cols-3 2xl:grid-cols-4">
                  {group.entries.map((entry) => {
                    const EntryIcon = icons[entry.icon] ?? Database;
                    return (
                      <Link
                        key={`${entry.to}-${entry.title}`}
                        to={entry.to}
                        state={navigationOriginState("registrations")}
                        search={entry.search}
                        className="group flex min-w-0 min-h-14 items-center gap-3 rounded-lg border border-border bg-surface-1 px-4 py-2.5 transition hover:border-primary/30 hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <EntryIcon className="h-4 w-4 shrink-0 text-foreground" />
                        <div className="min-w-0 flex-1">
                          <h3 className="break-words text-sm font-medium">{entry.title}</h3>
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            {entry.description}
                          </p>
                        </div>
                        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition group-hover:translate-x-0.5" />
                      </Link>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
        {entitlements.isError && (
          <p className="mt-3 text-sm text-muted-foreground">
            Não foi possível consultar os módulos. Os cadastros gerais continuam disponíveis.{" "}
            <button
              type="button"
              className="font-medium text-primary underline"
              onClick={() => void entitlements.refetch()}
            >
              Tentar novamente
            </button>
          </p>
        )}
        {groups.length === 0 && (
          <div
            role="status"
            className="rounded-xl border border-dashed border-border p-10 text-center text-sm text-muted-foreground"
          >
            {query
              ? "Nenhum cadastro encontrado para esta busca."
              : "Seu perfil não possui cadastros disponíveis."}
          </div>
        )}
      </PageContainer>
    </AppShell>
  );
}
