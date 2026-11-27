import { brazilDocumentDisplay } from "@/lib/input-masks";
import { registrationSaveLabel } from "@/lib/registration-button";
import * as React from "react";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button, Card, Field, Input } from "@/components/trixus-library";
import { TimezoneSelect } from "@/components/timezone-select";
import { organizationApi, type ApiCompanyProfile } from "@/lib/trixus-api";
export const Route = createFileRoute("/configuracoes/empresa")({
  beforeLoad: ({ location }) => {
    throw redirect({ href: "/configuracoes/empresas" + location.searchStr, replace: true });
  },
});
export function EmpresaSettings() {
  const queryClient = useQueryClient();
  const { data: company, isLoading: isLoadingCompany } = useQuery({
    queryKey: ["trixus", "company"],
    queryFn: organizationApi.getCompany,
  });
  const [companyTimezone, setCompanyTimezone] = React.useState("America/Sao_Paulo");
  React.useEffect(() => {
    if (company?.timezone) setCompanyTimezone(company.timezone);
  }, [company?.timezone]);
  const updateCompany = useMutation({
    mutationFn: () => organizationApi.updateCompany({ timezone: companyTimezone }),
    onSuccess: (updated) => {
      queryClient.setQueryData<ApiCompanyProfile>(["trixus", "company"], (current) =>
        current ? { ...current, timezone: updated.timezone } : current,
      );
      toast.success("Fuso horário atualizado.");
    },
    onError: (error) => {
      toast.error((error as Error).message || "Não foi possível atualizar o fuso horário.");
    },
  });

  const documentDisplay = brazilDocumentDisplay(company?.document);
  return (
    <div className="space-y-6">
      <Card>
        <p className="text-sm font-semibold">Perfil da empresa</p>
        <p className="text-xs text-muted-foreground">
          Dados cadastrais e configurações vinculados ao cadastro da empresa.
        </p>
        <div className="mt-6 grid gap-3 md:grid-cols-2">
          <Field label="Nome da empresa">
            <Input value={company?.name ?? ""} readOnly disabled />
          </Field>
          <Field label="Razão social">
            <Input value={company?.legalName ?? ""} readOnly disabled />
          </Field>
          <Field label="Nome do responsável">
            <Input value={company?.responsibleName ?? ""} readOnly disabled />
          </Field>
          <Field label={documentDisplay.label}>
            <Input value={documentDisplay.value} readOnly disabled />
          </Field>
          <Field label="Fuso horário">
            <TimezoneSelect
              value={companyTimezone}
              onChange={setCompanyTimezone}
              disabled={isLoadingCompany || !company?.canManageCompanySettings}
            />
          </Field>
          <Field label="Idioma padrão">
            <Input value={company?.locale ?? ""} readOnly disabled />
          </Field>
        </div>
        {company?.canManageCompanySettings && (
          <div className="mt-3 flex justify-end border-t border-border pt-4">
            <Button
              variant="primary"
              className="save-action-button"
              onClick={() => updateCompany.mutate()}
              disabled={
                isLoadingCompany || updateCompany.isPending || companyTimezone === company.timezone
              }
            >
              {updateCompany.isPending ? "Salvando..." : registrationSaveLabel(true)}
            </Button>
          </div>
        )}
      </Card>
    </div>
  );
}
