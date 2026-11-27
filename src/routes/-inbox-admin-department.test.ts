import { readUiContractSource as readFileSync } from "@/lib/testing/read-ui-contract-source";
import { describe, expect, it } from "vitest";
const source = readFileSync(new URL("./inbox.$conversationId.tsx", import.meta.url), "utf8");
describe("administrator passive conversation department", () => {
  it("uses a valid individual favorite and otherwise offers authorized departments", () => {
    expect(source).toContain("favoriteDepartmentForConnection(permitted, conv.connection_id)");
    expect(source).toContain("departmentId = favorite.id");
    expect(source).toContain("startDepartmentModal.show()");
    expect(source).toContain("departmentsForConnection(apiDepartments, conv.connection_id)");
  });
});
