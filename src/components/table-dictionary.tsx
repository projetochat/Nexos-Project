import { matchesSearch as searchTextMatches } from "@/lib/search-text";
import { ArrowLeft } from "lucide-react";
import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, Button, SearchInput, Badge } from "./ui-kit";
import {
  usePresentedSession,
  captureUnifiedSessionRequestGuard,
} from "@/lib/unified-session-runtime";
import { hasCentralAccess } from "@/lib/central-module";
import { getTableDictionary, type DictionaryTable } from "@/lib/table-dictionary-api";
const normalize = (value: string) =>
  value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
export function TableDictionary() {
  const user = usePresentedSession((s) => s.user);
  const permissions = user?.permissions ?? [];
  const allowed =
    hasCentralAccess(permissions, user?.roleKey) && permissions.includes("settings.manage");
  const [search, setSearch] = React.useState("");
  const [selected, setSelected] = React.useState("");
  const [mobileDetails, setMobileDetails] = React.useState(false);
  const query = useQuery({
    queryKey: ["table-dictionary", user?.empresaId, user?.id],
    enabled: allowed,
    retry: false,
    queryFn: async ({ signal }) => {
      const assertCurrent = captureUnifiedSessionRequestGuard();
      const result = await getTableDictionary(signal);
      assertCurrent();
      return result;
    },
  });
  const browserRef = React.useRef<HTMLDivElement>(null);
  const detailsRef = React.useRef<HTMLDivElement>(null);
  const [browserHeight, setBrowserHeight] = React.useState(420);
  React.useLayoutEffect(() => {
    const node = browserRef.current;
    if (!node) return;
    const measure = () => {
      let offset = node.getBoundingClientRect().top;
      for (let parent = node.parentElement; parent; parent = parent.parentElement)
        offset += parent.scrollTop;
      setBrowserHeight(Math.max(360, window.innerHeight - offset - 24));
    };
    measure();
    window.addEventListener("resize", measure);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    if (node.parentElement) observer?.observe(node.parentElement);
    return () => {
      window.removeEventListener("resize", measure);
      observer?.disconnect();
    };
  }, [query.data, allowed]);
  React.useEffect(() => {
    if (mobileDetails && window.innerWidth < 768)
      detailsRef.current?.scrollIntoView?.({ block: "start" });
  }, [mobileDetails, selected]);
  if (!allowed) return <p role="status">Seu perfil não possui acesso ao Dicionário de Tabelas.</p>;
  if (query.isPending) return <p role="status">Carregando dicionário...</p>;
  if (query.isError)
    return (
      <Card>
        <p role="alert">Não foi possível carregar o dicionário.</p>
        <Button variant="secondary" onClick={() => void query.refetch()}>
          Tentar novamente
        </Button>
      </Card>
    );
  const needle = normalize(search.trim());
  const tables = (query.data?.tables ?? []).filter((t) =>
    searchTextMatches(
      normalize(
        [
          t.model,
          t.name,
          t.description,
          ...t.fields.map((f) => `${f.name} ${f.description}`),
          ...t.screens.map((s) => s.route),
        ].join(" "),
      ),
      needle,
    ),
  );
  const table = tables.find((t) => t.model === selected) ?? tables[0];
  const custom = (query.data?.customFields ?? []).filter((f) =>
    searchTextMatches(normalize(`${f.label} ${f.table} ${f.qualifiedVariableKey}`), needle),
  );
  return (
    <div className="min-w-0 space-y-3">
      <div>
        <h2 className="text-lg font-semibold">Dicionário de Tabelas</h2>
        <p className="text-sm text-muted-foreground">
          Consulte tabelas, campos, relacionamentos e telas relacionadas.
        </p>
      </div>
      <SearchInput
        value={search}
        onChange={(value) => {
          setSearch(value);
          setMobileDetails(false);
        }}
        placeholder="Buscar tabela, campo ou tela..."
        ariaLabel="Pesquisar dicionário"
      />
      {tables.length ? (
        <div
          ref={browserRef}
          style={{ "--dictionary-height": `${browserHeight}px` } as React.CSSProperties}
          className="grid min-w-0 gap-3 md:h-[var(--dictionary-height)] md:grid-cols-[minmax(13rem,22%)_minmax(0,1fr)]"
        >
          <Card
            padding={false}
            className={`min-w-0 overflow-y-auto md:h-full ${mobileDetails ? "hidden md:block" : "block"}`}
          >
            <nav aria-label="Tabelas do sistema">
              {tables.map((t) => (
                <button
                  key={t.model}
                  type="button"
                  onClick={() => {
                    setSelected(t.model);
                    setMobileDetails(true);
                  }}
                  aria-current={t.model === table?.model ? "true" : undefined}
                  className={`block w-full border-b border-border px-3 py-2 text-left text-xs transition hover:bg-surface-2 ${t.model === table?.model ? "bg-primary/10 text-primary" : ""}`}
                >
                  <span className="block break-all font-medium">{t.name}</span>
                  <span className="block break-all text-xs leading-tight text-muted-foreground">
                    {t.model}
                    {" · "}
                    {t.fields.length}
                    {" campos"}
                  </span>
                </button>
              ))}
            </nav>
          </Card>
          {table && (
            <div
              ref={detailsRef}
              role="region"
              aria-label={`Campos da tabela ${table.name}`}
              className={`min-h-0 min-w-0 md:h-full ${mobileDetails ? "block" : "hidden md:block"}`}
            >
              <Button
                variant="secondary"
                size="sm"
                className="mb-2 md:hidden"
                onClick={() => setMobileDetails(false)}
                aria-label="Voltar para tabelas"
              >
                <ArrowLeft className="h-4 w-4" />
                Voltar para tabelas
              </Button>
              <TableDetails table={table} />
            </div>
          )}
        </div>
      ) : (
        <p role="status">Nenhuma tabela encontrada.</p>
      )}
      {custom.length > 0 && (
        <Card>
          <h3 className="font-semibold">Campos adicionais da empresa</h3>
          <p className="mb-3 text-sm text-muted-foreground">
            Definições cadastradas, sem os valores dos registros.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr>
                  {["Campo", "Tabela", "Tipo", "Variável", "Obrigatório", "Grupo"].map((h) => (
                    <th key={h} className="border-b p-2">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {custom.map((f) => (
                  <tr key={f.id}>
                    <td className="p-2">{f.label}</td>
                    <td className="p-2">{f.table === "CUSTOMERS" ? "Clientes" : "Contatos"}</td>
                    <td className="p-2">{f.type}</td>
                    <td className="p-2">{f.qualifiedVariableKey}</td>
                    <td className="p-2">{f.required ? "Sim" : "Não"}</td>
                    <td className="p-2">
                      {[f.tabName, f.groupName].filter(Boolean).join(" / ")}
                      <details>
                        <summary className="cursor-pointer text-xs">Detalhes do campo</summary>
                        <dl className="text-xs">
                          <dt>Posição</dt>
                          <dd>{f.position}</dd>
                          <dt>Máscara</dt>
                          <dd>{f.mask || "Sem máscara"}</dd>
                          <dt>Nota</dt>
                          <dd>{f.note || "Sem nota"}</dd>
                          <dt>Opções</dt>
                          <dd>{f.options?.join(", ") || "Sem opções"}</dd>
                        </dl>
                      </details>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
function fieldRules(field: DictionaryTable["fields"][number]) {
  return [
    field.required === null
      ? "Obrigatoriedade não inferida"
      : field.required
        ? "Obrigatório"
        : "Opcional",
    field.id ? "Chave primária" : "",
    field.unique ? "Único" : "",
  ]
    .filter(Boolean)
    .join(" · ");
}
function FieldDescription({ field }: { field: DictionaryTable["fields"][number] }) {
  return (
    <>
      {field.description}
      {field.foreignKeys?.map((key, index) => (
        <span key={index} className="block text-muted-foreground">
          {"Chave externa: "}
          {key.model ?? key.table}.{key.field}
        </span>
      ))}
      {field.relation && (
        <span className="block text-muted-foreground">
          {field.relation.model}
          {" · "}
          {field.relation.fields.join(", ")}
          {" → "}
          {field.relation.references.join(", ")}
          {field.relation.onDelete ? ` · Exclusão: ${field.relation.onDelete}` : ""}
        </span>
      )}
    </>
  );
}
function TableDetails({ table }: { table: DictionaryTable }) {
  return (
    <Card padding={false} className="min-w-0 space-y-3 p-3 md:h-full md:overflow-y-auto">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="break-all text-base font-semibold">{table.name}</h3>
          <span className="text-xs text-muted-foreground">
            {table.fields.length}
            {" campos"}
          </span>
        </div>
        <p className="break-all text-xs text-muted-foreground">
          {table.schema}.{table.name}
          {" · Modelo: "}
          {table.model}
        </p>
        <p className="mt-1 text-xs">{table.description}</p>
        {table.technical && <Badge dot={false}>Tabela técnica</Badge>}
      </div>
      <section>
        <h4 className="text-xs font-semibold">Telas relacionadas</h4>
        {table.screens.length ? (
          <ul className="space-y-0.5 text-xs">
            {table.screens.map((screen) => (
              <li key={`${screen.route}:${screen.source}`} className="break-all">
                {screen.route}{" "}
                {screen.kind === "indirect" && (
                  <span className="text-muted-foreground">(uso indireto)</span>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-muted-foreground">Sem tela diretamente associada.</p>
        )}
      </section>
      <div className="divide-y divide-border md:hidden" aria-label="Campos em formato compacto">
        {table.fields.map((field) => (
          <article key={field.name} className="space-y-1 py-2 text-xs [overflow-wrap:anywhere]">
            <div className="flex flex-wrap items-start justify-between gap-1">
              <strong>{field.name}</strong>
              <span className="text-muted-foreground">
                {field.type}
                {field.list ? "[]" : ""}
              </span>
            </div>
            {field.column && field.column !== field.name && (
              <p className="text-muted-foreground">
                {"Coluna: "}
                {field.column}
              </p>
            )}
            {field.kind === "json-property" && (
              <p>
                {"Propriedade lógica de "}
                {field.jsonColumn ?? "JSON"}
              </p>
            )}
            <p>{fieldRules(field)}</p>
            {field.default !== null && (
              <p>
                {"Padrão: "}
                {field.default}
              </p>
            )}
            {Boolean(field.enumValues?.length) && <p>{field.enumValues?.join(", ")}</p>}
            <p className="text-muted-foreground">
              <FieldDescription field={field} />
            </p>
          </article>
        ))}
      </div>
      <div className="hidden md:block">
        <table className="w-full table-fixed text-left text-xs [overflow-wrap:anywhere] [&_td]:!whitespace-normal [&_td]:!overflow-visible [&_td]:!text-clip [&_th]:!whitespace-normal">
          <colgroup>
            <col className="w-[24%]" />
            <col className="w-[18%]" />
            <col className="w-[24%]" />
            <col className="w-[34%]" />
          </colgroup>
          <thead>
            <tr>
              {["Campo / coluna", "Tipo", "Regras", "Descrição"].map((label) => (
                <th
                  key={label}
                  className="sticky top-0 border-b border-border bg-surface-2 px-2 py-2"
                >
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.fields.map((field) => (
              <tr key={field.name} className="border-b border-border hover:bg-surface-2">
                <td className="px-2 py-1.5 align-top">
                  <strong>{field.name}</strong>
                  {field.kind === "json-property" && (
                    <span className="block">Propriedade lógica JSON</span>
                  )}
                  <span className="block text-muted-foreground">
                    {field.column ??
                      (field.kind === "json-property"
                        ? `JSON: ${field.jsonColumn ?? "dados"}`
                        : "Relacionamento")}
                  </span>
                </td>
                <td className="px-2 py-1.5 align-top">
                  {field.type}
                  {field.list ? "[]" : ""}
                  <span className="block">{field.enumValues?.join(", ")}</span>
                </td>
                <td className="px-2 py-1.5 align-top">
                  {fieldRules(field)}
                  {field.default !== null && (
                    <span className="block">
                      {"Padrão: "}
                      {field.default}
                    </span>
                  )}
                </td>
                <td className="px-2 py-1.5 align-top">
                  <FieldDescription field={field} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {Boolean(table.indexes?.length) && (
        <details>
          <summary className="cursor-pointer text-xs">Índices e restrições</summary>
          {table.indexes?.map((index) => (
            <p key={index} className="break-all text-xs">
              {index}
            </p>
          ))}
        </details>
      )}
    </Card>
  );
}
