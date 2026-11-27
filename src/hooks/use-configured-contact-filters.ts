import * as React from "react";
import { useChatContactFilterCatalog } from "./use-chat-filter-configuration";
import type { ChatFilters } from "@/lib/chat-filter-configuration";

/** Shared by Inbox and History; only currently authorized options reach server queries. */
export function useConfiguredContactFilters(
  scope: string,
  configuration: ChatFilters,
  context: "chat" | "contacts" = "chat",
) {
  const catalog = useChatContactFilterCatalog(context);
  const [values, setValues] = React.useState<Record<string, string>>({});
  const fields = React.useMemo(
    () =>
      (catalog.data ?? []).filter(
        (field) => field.available && (configuration.contactFields ?? []).includes(field.id),
      ),
    [catalog.data, configuration.contactFields],
  );
  const validValues = React.useMemo(
    () =>
      Object.fromEntries(
        Object.entries(values)
          .filter(([id, value]) =>
            fields.some(
              (field) => field.id === id && field.options.some((option) => option.value === value),
            ),
          )
          .sort(([a], [b]) => a.localeCompare(b)),
      ),
    [values, fields],
  );
  const serialized = Object.keys(validValues).length ? JSON.stringify(validValues) : undefined;
  const clear = React.useCallback(() => setValues({}), []);
  const setValue = React.useCallback(
    (id: string, value: string) => setValues((current) => ({ ...current, [id]: value })),
    [],
  );
  React.useEffect(clear, [scope, clear]);
  React.useEffect(() => {
    if (!catalog.data) return;
    setValues((current) =>
      JSON.stringify(current) === JSON.stringify(validValues) ? current : validValues,
    );
  }, [catalog.data, validValues]);
  return { catalog, fields, values: validValues, serialized, setValue, clear };
}
