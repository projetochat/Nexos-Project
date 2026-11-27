import { BadRequestException } from "@nestjs/common";
export type MetaTemplate = {
  id: string;
  name: string;
  language: string;
  body: string;
  parameterCount: number;
};
export type PreparedMetaTemplate = {
  appKey: string;
  phoneId: string;
  bindingRevision: number;
  name: string;
  language: string;
  components: Array<{ type: "body"; parameters: Array<{ type: "text"; text: string }> }>;
  rendered: string;
};
type MetaCatalogComponent = {
  type: string;
  format?: string;
  text?: string;
  buttons?: Array<{ type: string; url?: string }>;
};
type MetaCatalogResponse = {
  data: Array<{
    id?: unknown;
    status: string;
    name: string;
    language: string;
    components: MetaCatalogComponent[];
  }>;
  paging?: { next?: unknown; cursors?: { after?: string } };
};
export function approvedTemplates(value: unknown): {
  templates: MetaTemplate[];
  after: string | null;
} {
  if (
    !value ||
    typeof value !== "object" ||
    !Array.isArray((value as Partial<MetaCatalogResponse>).data)
  )
    throw new BadRequestException("Catálogo de modelos Meta inválido.");
  const root = value as MetaCatalogResponse;
  const templates: MetaTemplate[] = [];
  for (const t of root.data.slice(0, 100)) {
    if (
      t?.status !== "APPROVED" ||
      !/^\w{1,512}$/.test(t.name) ||
      !/^\w{2,12}$/.test(t.language) ||
      !Array.isArray(t.components)
    )
      continue;
    const body = t.components.find((c) => c.type === "BODY");
    if (typeof body?.text !== "string" || body.text.length > 4096) continue;
    // These initial controls support body text parameters and static header/footer/buttons only.
    if (
      t.components.some(
        (c) =>
          (c.type === "HEADER" && (c.format !== "TEXT" || /\{\{/.test(c.text ?? ""))) ||
          (c.type === "BUTTONS" &&
            (!Array.isArray(c.buttons) ||
              c.buttons.some(
                (b) =>
                  /\{\{/.test(b.url ?? "") ||
                  !["URL", "PHONE_NUMBER", "QUICK_REPLY"].includes(b.type),
              ))),
      )
    )
      continue;
    if (body.text.replace(/\{\{(\d+)\}\}/g, "").includes("{{")) continue;
    const slots = [...body.text.matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1]));
    const count = Math.max(0, ...slots);
    if (count > 30 || new Set(slots).size !== count) continue;
    templates.push({
      id: String(t.id ?? "").slice(0, 100),
      name: t.name,
      language: t.language,
      body: body.text,
      parameterCount: count,
    });
  }
  return {
    templates,
    after:
      root.paging?.next &&
      typeof root.paging?.cursors?.after === "string" &&
      root.paging.cursors.after.length < 2048
        ? root.paging.cursors.after
        : null,
  };
}
export function prepareMetaTemplate(
  template: MetaTemplate,
  values: unknown,
  binding: { appKey: string; phoneId: string; revision: number },
): PreparedMetaTemplate {
  if (
    !Array.isArray(values) ||
    values.length !== template.parameterCount ||
    values.some((x) => typeof x !== "string" || !x.trim() || x.length > 1024 || /[\r\n\t]/.test(x))
  )
    throw new BadRequestException("Preencha todas as variáveis do modelo.");
  const rendered = template.body.replace(/\{\{(\d+)\}\}/g, (_, n) => values[Number(n) - 1]);
  if (rendered.length > 4096) throw new BadRequestException("O modelo excede o limite de texto.");
  return {
    appKey: binding.appKey,
    phoneId: binding.phoneId,
    bindingRevision: binding.revision,
    name: template.name,
    language: template.language,
    components: values.length
      ? [{ type: "body", parameters: values.map((text) => ({ type: "text", text })) }]
      : [],
    rendered,
  };
}

/** JSONB may reorder object keys; compare the semantic prepared payload, never key order. */
export function preparedTemplateFingerprint(value: PreparedMetaTemplate | undefined) {
  if (!value) return "";
  return JSON.stringify([
    value.appKey,
    value.phoneId,
    value.bindingRevision,
    value.name,
    value.language,
    value.components.map((component) => [
      component.type,
      component.parameters.map((parameter) => [parameter.type, parameter.text]),
    ]),
    value.rendered,
  ]);
}
