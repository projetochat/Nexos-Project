import { afterEach, describe, expect, it, vi } from "vitest";
import { TransactionalEmailService } from "./transactional-email.service";

describe("TransactionalEmailService customer portal invitation", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("includes all registered access details in text and HTML", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({ id: "email-a" }),
    });
    vi.stubGlobal("fetch", fetchMock);
    const config = {
      get: vi.fn((key: string) => {
        if (key === "RESEND_API_KEY") return "test-key";
        if (key === "TRIXUS_EMAIL_FROM") return "Trixus <noreply@trixus.test>";
        return undefined;
      }),
    };
    const service = new TransactionalEmailService(config as never);

    await service.sendCustomerPortalInvitation({
      to: "clara@example.test",
      contactName: "Clara",
      customerName: "SDE",
      login: "clara@example.test",
      profileName: "Colaborador",
      departmentName: "Financeiro",
      branchName: "Unidade01",
      acceptUrl: "https://app.trixus.test/login/portal-cliente?invite=token",
      expiresAt: new Date("2026-10-25T12:00:00-03:00"),
    });

    const request = fetchMock.mock.calls[0]?.[1] as { body: string };
    const payload = JSON.parse(request.body) as { text: string; html: string };
    for (const expected of [
      "Nome: Clara",
      "Login: clara@example.test",
      "Perfil: Colaborador",
      "Departamento: Financeiro",
      "Filial: Unidade01",
    ]) {
      expect(payload.text).toContain(expected);
    }
    expect(payload.html).toContain("Clara");
    expect(payload.html).toContain("clara@example.test");
    expect(payload.html).toContain("Colaborador");
    expect(payload.html).toContain("Financeiro");
    expect(payload.html).toContain("Unidade01");
  });
});

describe("TransactionalEmailService shared presentation", () => {
  afterEach(() => vi.unstubAllGlobals());
  function fixture() {
    const fetchMock = vi
      .fn()
      .mockResolvedValue({ ok: true, json: async () => ({ id: "test-id" }) });
    vi.stubGlobal("fetch", fetchMock);
    const config = {
      get: (key: string) =>
        (
          ({
            RESEND_API_KEY: "synthetic-key",
            TRIXUS_EMAIL_FROM: "Trixus <noreply@example.test>",
            TRIXUS_PUBLIC_APP_URL: "https://app.example.test",
          }) as Record<string, string>
        )[key],
    };
    return {
      service: new TransactionalEmailService(config as never),
      fetchMock,
      payload: () => JSON.parse(fetchMock.mock.calls[0][1].body),
    };
  }
  it("keeps the administrator activation URL and recipient in the shared frame", async () => {
    const f = fixture();
    await f.service.sendTenantAdministratorInvitation({
      to: "admin@example.test",
      administratorName: "<Admin>",
      tenantName: "Empresa",
      acceptUrl: "https://app.example.test/activate?token=synthetic&tenant=a",
      expiresAt: new Date("2030-01-01T12:00:00Z"),
    });
    const payload = f.payload();
    expect(payload.to).toEqual(["admin@example.test"]);
    expect(payload.html).toContain("#eef5ff");
    expect(payload.html).toContain("token=synthetic&amp;tenant=a");
    expect(payload.html).toContain("&lt;Admin&gt;");
    expect(payload.html).not.toContain("wizard-assistant");
    expect(payload.text).toContain("token=synthetic&tenant=a");
  });
  it("keeps disconnection details without introducing links or delivery changes", async () => {
    const f = fixture();
    await f.service.sendDisconnectedInstanceAlert({
      to: "admin@example.test",
      administratorName: "Admin",
      instanceName: "Instância <A>",
      phone: "123",
      disconnectedAt: new Date("2030-01-01T12:00:00Z"),
    });
    const payload = f.payload();
    expect(payload.to).toEqual(["admin@example.test"]);
    expect(payload.html).toContain("Instância &lt;A&gt;");
    expect(payload.html).toContain("/trixus-logo-wordmark.png");
    expect(payload.html).toContain("#275ef5");
    expect(payload.text).toContain("123");
  });
  it("retains the existing prepared invitation idempotency header", async () => {
    const f = fixture();
    await f.service.sendPreparedCustomerPortalInvitation(
      {
        from: "noreply@example.test",
        to: ["contact@example.test"],
        subject: "Ativação",
        text: "texto",
        html: "<p>conteúdo</p>",
      },
      "existing-delivery-key",
    );
    expect(f.fetchMock.mock.calls[0][1].headers["Idempotency-Key"]).toBe("existing-delivery-key");
  });
});
