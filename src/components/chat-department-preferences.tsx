import * as React from "react";
import {
  moduleSessionQueryKey,
  captureUnifiedSessionRequestGuard,
} from "@/lib/unified-session-runtime";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { organizationApi } from "@/lib/trixus-api";
import { Button, Field, Select } from "@/components/trixus-library";

export type ChatDepartmentPreferencesHandle = { save: () => Promise<void>; cancel: () => void };
export const ChatDepartmentPreferences = React.forwardRef<
  ChatDepartmentPreferencesHandle,
  {
    onStateChange?: (state: { dirty: boolean; ready: boolean }) => void;
  }
>(function ChatDepartmentPreferences({ onStateChange }, ref) {
  const qc = useQueryClient();
  const key = [...moduleSessionQueryKey("chat"), "my-chat-department-preferences"];
  const query = useQuery({
    queryKey: key,
    queryFn: organizationApi.myChatDepartmentPreferences,
  });
  const [draft, setDraft] = React.useState<Record<string, string>>({});
  const [saving, setSaving] = React.useState(false);
  React.useEffect(() => {
    if (query.data)
      setDraft(
        Object.fromEntries(
          query.data.map((option) => [option.id, option.favoriteDepartmentId ?? ""]),
        ),
      );
  }, [query.data]);
  const dirty = (query.data ?? []).some(
    (option) => (draft[option.id] ?? "") !== (option.favoriteDepartmentId ?? ""),
  );
  const save = async () => {
    if (!dirty) return;
    if (!query.data || query.isError)
      throw new Error("Recarregue os departamentos favoritos antes de salvar.");
    const assertCurrent = captureUnifiedSessionRequestGuard();
    setSaving(true);
    try {
      const result = await organizationApi.saveMyChatDepartmentPreferences(
        Object.entries(draft)
          .filter(([, departmentId]) => !!departmentId)
          .map(([connectionId, departmentId]) => ({ connectionId, departmentId })),
      );
      assertCurrent();
      qc.setQueryData(key, result);
      await qc.invalidateQueries({ queryKey: ["trixus", "departments"] });
      await qc.invalidateQueries({
        predicate: (query) =>
          query.queryKey.some((key) => typeof key === "string" && key.includes("department")),
      });
    } finally {
      setSaving(false);
    }
  };
  React.useImperativeHandle(ref, () => ({
    save,
    cancel: () =>
      setDraft(
        Object.fromEntries(
          (query.data ?? []).map((option) => [option.id, option.favoriteDepartmentId ?? ""]),
        ),
      ),
  }));
  React.useEffect(() => {
    onStateChange?.({ dirty, ready: !!query.data && !query.isError });
  }, [dirty, query.data, query.isError, onStateChange]);
  return (
    <section aria-labelledby="favorite-departments-title" className="mb-4 w-full min-w-0">
      <h3 id="favorite-departments-title" className="text-base font-semibold">
        Departamentos favoritos
      </h3>
      <div className="mt-3 w-full min-w-0 rounded-xl border border-border p-3">
        <p className="text-xs text-muted-foreground">
          Escolha seu departamento preferido por instância. Ele será pré-selecionado ao iniciar um
          atendimento recebido, respeitando seus acessos.
        </p>
        {query.isLoading ? (
          <p className="mt-3">Carregando preferências...</p>
        ) : query.isError ? (
          <div className="mt-3" role="alert">
            <p>Não foi possível carregar os departamentos.</p>
            <Button variant="outline" onClick={() => void query.refetch()}>
              Tentar novamente
            </Button>
          </div>
        ) : (
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {query.data?.map((option) => (
              <Field key={option.id} label={option.name}>
                <Select
                  value={draft[option.id] ?? ""}
                  disabled={saving}
                  onChange={(event) =>
                    setDraft((current) => ({ ...current, [option.id]: event.target.value }))
                  }
                >
                  <option value="">Sem departamento favorito</option>
                  {option.departments.map((department) => (
                    <option key={department.id} value={department.id}>
                      {department.name}
                    </option>
                  ))}
                </Select>
              </Field>
            ))}
            {!query.data?.length && <p>Nenhuma instância autorizada disponível.</p>}
          </div>
        )}
      </div>
    </section>
  );
});
