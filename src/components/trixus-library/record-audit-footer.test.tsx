import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { it, expect } from "vitest";
import { RecordAuditFooter } from "./record-audit-footer";
it("omits metadata for a new record and formats persisted dates without seconds", () => {
  expect(renderToStaticMarkup(<RecordAuditFooter show={false} />)).not.toContain("Criado:");
  const html = renderToStaticMarkup(
    <RecordAuditFooter createdAt="2026-11-17T12:34:56Z" updatedAt="2026-11-18T13:45:59Z" />,
  );
  expect(html).toContain("17/11/2026");
  expect(html).toContain("18/11/2026");
  expect(html).not.toMatch(/:\d{2}:\d{2}/);
  expect(html).toContain("Editado:");
});
it("keeps the established fallback for missing or invalid dates", () => {
  const html = renderToStaticMarkup(<RecordAuditFooter createdAt="invalid" />);
  expect(html).not.toContain("Invalid Date");
  expect(html).toContain("Criado:");
  expect(html).toContain("-");
});
