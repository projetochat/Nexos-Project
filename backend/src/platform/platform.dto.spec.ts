import "reflect-metadata";
import { validate } from "class-validator";
import { describe, expect, it } from "vitest";
import { CreatePlatformClientDto } from "./platform.dto";

function clientDto(status: "ACTIVE" | "PROSPECTING", document?: string) {
  return Object.assign(new CreatePlatformClientDto(), {
    customerId: "550e8400-e29b-41d4-a716-446655440000",
    document,
    responsibleName: "Responsável",
    responsibleEmail: "responsavel@example.com",
    city: "Goiânia",
    state: "GO",
    status,
  });
}

describe("CreatePlatformClientDto", () => {
  it("accepts a prospecting client without a CNPJ", async () => {
    await expect(validate(clientDto("PROSPECTING"))).resolves.toHaveLength(0);
  });

  it("accepts a prospecting client without responsible contact data", async () => {
    const prospect = clientDto("PROSPECTING");
    Reflect.deleteProperty(prospect, "responsibleName");
    Reflect.deleteProperty(prospect, "responsibleEmail");

    await expect(validate(prospect)).resolves.toHaveLength(0);
  });

  it("validates the responsible e-mail when a prospect provides one", async () => {
    const prospect = clientDto("PROSPECTING");
    prospect.responsibleEmail = "invalido";

    const errors = await validate(prospect);

    expect(errors.some((error) => error.property === "responsibleEmail")).toBe(true);
  });

  it("requires an explicit General customer UUID instead of independent cadastral fields", async () => {
    const missing = clientDto("ACTIVE");
    Reflect.deleteProperty(missing, "customerId");
    expect((await validate(missing)).some((error) => error.property === "customerId")).toBe(true);
    expect(
      (await validate(Object.assign(clientDto("ACTIVE"), { customerId: "not-an-id" }))).some(
        (error) => error.property === "customerId",
      ),
    ).toBe(true);
  });

  it("requires responsible contact data outside prospecting", async () => {
    const active = clientDto("ACTIVE", "00000000000000");
    Reflect.deleteProperty(active, "responsibleName");
    Reflect.deleteProperty(active, "responsibleEmail");

    const errors = await validate(active);

    expect(errors.some((error) => error.property === "responsibleName")).toBe(true);
    expect(errors.some((error) => error.property === "responsibleEmail")).toBe(true);
  });
});
