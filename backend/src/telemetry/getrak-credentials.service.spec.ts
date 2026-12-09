import { ConfigService } from "@nestjs/config";
import { describe, expect, it } from "vitest";
import { GetrakCredentialsService, validateCredentials } from "./getrak-credentials.service";

const key = Buffer.alloc(32, 17).toString("base64");
const service = () =>
  new GetrakCredentialsService(new ConfigService({ GETRAK_CREDENTIALS_ENCRYPTION_KEY: key }));
const value = {
  centralToken: "opaque-key",
  username: "integrator",
  central: "org",
  password: "mock-value",
};

describe("Getrak credential envelope", () => {
  it("encrypts credentials with tenant and integration binding", () => {
    const crypto = service();
    const box = crypto.seal(value, "tenant-a", "integration-a");
    expect(JSON.stringify(box)).not.toContain(value.password);
    expect(JSON.stringify(box)).not.toContain(value.centralToken);
    expect(crypto.open(box, "tenant-a", "integration-a")).toEqual(value);
    expect(() => crypto.open(box, "tenant-b", "integration-a")).toThrow(
      "Não foi possível acessar a credencial Getrak.",
    );
    expect(() => crypto.open(box, "tenant-a", "integration-b")).toThrow(
      "Não foi possível acessar a credencial Getrak.",
    );
  });
  it("fails closed when the encryption key is absent or the input contains unexpected fields", () => {
    expect(() => new GetrakCredentialsService(new ConfigService()).seal(value, "t", "i")).toThrow(
      "chave de proteção",
    );
    expect(() => validateCredentials({ ...value, apiKey: "unexpected" })).toThrow();
  });
  it("requires a separate 32-byte key and preserves password characters", () => {
    const shared = new GetrakCredentialsService(
      new ConfigService({
        GETRAK_CREDENTIALS_ENCRYPTION_KEY: key,
        AI_CREDENTIALS_ENCRYPTION_KEY: key,
      }),
    );
    expect(() => shared.seal(value, "t", "i")).toThrow("distinta");
    const credentials = { ...value, password: "  test  " };
    expect(service().open(service().seal(credentials, "t", "i"), "t", "i")).toEqual(credentials);
  });
});
