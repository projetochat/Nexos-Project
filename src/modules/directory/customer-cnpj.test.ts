import { afterEach, expect, it, vi } from "vitest";
import { validCnpj, fetchCompanyRegistry, fillEmptyCompanyFields } from "./customer-cnpj";
afterEach(() => vi.unstubAllGlobals());
it("validates check digits before querying", async () => {
  expect(validCnpj("00000000000000")).toBe(false);
  expect(validCnpj("04252011000110")).toBe(true);
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  await expect(
    fetchCompanyRegistry("04252011000111", new AbortController().signal),
  ).rejects.toThrow("válido");
  expect(fetch).not.toHaveBeenCalled();
});
it("maps company identity and address without copying partners or responsible contact", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        cnpj: "04.252.011/0001-10",
        razao_social: "Empresa teste",
        nome_fantasia: "Teste",
        municipio: "Cidade",
        uf: "SP",
        numero: "12",
        qsa: [{ nome_socio: "Não copiar" }],
        email: "nao-copiar@example.test",
      }),
    }),
  );
  const result = await fetchCompanyRegistry("04252011000110", new AbortController().signal);
  expect(result).toMatchObject({
    name: "Teste",
    legalName: "Empresa teste",
    city: "Cidade",
    addressNumber: "12",
  });
  expect(result).not.toHaveProperty("email");
  expect(result).not.toHaveProperty("responsibleContactName");
});
it("preserves existing fields including changes made while waiting", () => {
  expect(
    fillEmptyCompanyFields(
      { name: "Digitado", legalName: "", phone: "123" },
      { name: "Receita", legalName: "Razão", phone: "999" },
    ),
  ).toEqual({ name: "Digitado", legalName: "Razão", phone: "123" });
});
it("rejects response for another document", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ cnpj: "00000000000000", razao_social: "Outra" }),
    }),
  );
  await expect(
    fetchCompanyRegistry("04252011000110", new AbortController().signal),
  ).rejects.toThrow("incompatível");
});
it.each([404, 503, 429])("allows manual entry when provider returns %s", async (status) => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status }));
  await expect(
    fetchCompanyRegistry("04252011000110", new AbortController().signal),
  ).rejects.toThrow();
});
