import { describe, it, expect } from "vitest";
import {
  approvedTemplates,
  prepareMetaTemplate,
  preparedTemplateFingerprint,
} from "./meta-template";
const model = {
  id: "123",
  name: "confirmacao",
  status: "APPROVED",
  language: "pt_BR",
  components: [{ type: "BODY", text: "Olá {{1}}, seu atendimento {{2}} foi recebido." }],
};
describe("approved Meta templates", () => {
  it("returns a safe catalog without provider paging URLs or rejected templates", () => {
    const r = approvedTemplates({
      data: [model, { ...model, status: "REJECTED" }],
      paging: {
        next: "https://graph.facebook.com?access_token=synthetic",
        cursors: { after: "cursor" },
      },
    });
    expect(r.templates).toHaveLength(1);
    expect(r.after).toBe("cursor");
    expect(JSON.stringify(r)).not.toContain("access_token");
  });
  it("rejects unsupported dynamic headers instead of pretending they are sendable", () =>
    expect(
      approvedTemplates({
        data: [
          { ...model, components: [...model.components, { type: "HEADER", format: "IMAGE" }] },
        ],
      }).templates,
    ).toEqual([]));
  it("prepares only the required body values and keeps the saved binding", () => {
    const t = approvedTemplates({ data: [model] }).templates[0];
    expect(
      prepareMetaTemplate(t, ["Ana", "42"], { appKey: "app", phoneId: "123456", revision: 2 }),
    ).toMatchObject({
      rendered: "Olá Ana, seu atendimento 42 foi recebido.",
      appKey: "app",
      bindingRevision: 2,
      components: [
        {
          type: "body",
          parameters: [
            { type: "text", text: "Ana" },
            { type: "text", text: "42" },
          ],
        },
      ],
    });
    expect(() =>
      prepareMetaTemplate(t, ["Ana"], { appKey: "app", phoneId: "123456", revision: 2 }),
    ).toThrow();
  });
  it("compares an idempotent request after JSONB reordered its object keys", () => {
    const t = prepareMetaTemplate(
      approvedTemplates({ data: [model] }).templates[0],
      ["Ana", "42"],
      { appKey: "app", phoneId: "123456", revision: 1 },
    );
    const reordered = {
      rendered: t.rendered,
      components: t.components.map((c) => ({
        parameters: c.parameters.map((p) => ({ text: p.text, type: p.type })),
        type: c.type,
      })),
      language: t.language,
      name: t.name,
      bindingRevision: t.bindingRevision,
      phoneId: t.phoneId,
      appKey: t.appKey,
    };
    expect(preparedTemplateFingerprint(t)).toBe(preparedTemplateFingerprint(reordered));
  });
});
