import { resolve as resolveTestPath } from "node:path";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = (relative: string) => readFileSync(resolveTestPath(__dirname, relative), "utf8");

describe("registration uppercase write integration", () => {
  it.each([
    ["contacts", "../crm/crm.controller.ts"],
    ["contactCompanies", "../crm/customer-registry.service.ts"],
    ["contactDepartments", "../crm/customer-registry.service.ts"],
    ["contactDepartments", "../crm/contact-catalog.service.ts"],
    ["contactProfiles", "../crm/contact-catalog.service.ts"],
    ["attendants", "../users/users.controller.ts"],
    ["accessProfiles", "../roles/roles.controller.ts"],
    ["departments", "../departments/departments.controller.ts"],
    ["tags", "../crm/tags.controller.ts"],
    ["automations", "../automations/automations.controller.ts"],
    ["ticketTitles", "../tickets/tickets.service.ts"],
  ])("applies %s before writes", (key, file) => {
    const fileSource = source(file);
    expect(fileSource).toContain("normalizeRegistrationText");
    expect(fileSource).toContain(`"${key}"`);
  });

  it("keeps attendant display names tenant-scoped under D-004", () => {
    const users = source("../users/users.controller.ts");
    expect(users).toContain("presentationName,");
    expect(users).toContain("presentationName: await normalizeRegistrationText(");
    expect(users).not.toContain("data: { name: await normalizeRegistrationText(");
  });

  it("keeps bot flows unimplemented and recognizes the implemented AI persistence", () => {
    const schema = source("../../prisma/schema.prisma");
    expect(schema).not.toMatch(/model (BotFlow|AIAgent)/);
    expect(schema).toMatch(/model AiConnection\s*\{/);
    expect(schema).toMatch(/model AiAgent\s*\{/);
    expect(schema).toMatch(/model AiExecution\s*\{/);
  });
});
