import { expect, it } from "vitest";
import { authenticationErrorMessage as message } from "./auth-error-message";
const failure = (status: number, code?: string, text = "Resposta") =>
  Object.assign(new Error(text), { status, code });
it.each([
  new TypeError("Failed to fetch"),
  failure(0, "NETWORK_ERROR"),
  new Error("Não foi possível conectar ao sistema"),
])("does not blame credentials for a transport failure", (error) => {
  expect(message(error)).toBe(
    "Não foi possível conectar ao sistema. Tente novamente em instantes.",
  );
  expect(message(error)).not.toMatch(/credenciais|senha/i);
});
it.each([500, 502, 503, 504])(
  "describes unavailable services without exposing backend details (%s)",
  (status) =>
    expect(message(failure(status, undefined, "Internal database detail"))).toBe(
      "O sistema está temporariamente indisponível. Tente novamente em instantes.",
    ),
);
it("distinguishes credentials, expired selection, invalid invitation, timeout and attempts", () => {
  expect(message(failure(401, "INVALID_CREDENTIALS"))).toContain("senha incorretos");
  expect(message(failure(401, "AUTH_SESSION_EXPIRED"))).toContain("expirou");
  expect(message(failure(401, "INVITATION_INVALID"))).toContain("convite");
  expect(message(failure(0, "TIMEOUT"))).toContain("demorou");
  expect(message(failure(429))).toContain("Muitas tentativas");
  expect(message(undefined)).not.toMatch(/credenciais|senha/i);
});

it("does not expose malformed responses or describe code errors as bad credentials", () => {
  expect(message(new SyntaxError("Unexpected token <"))).toContain("resposta inválida");
  expect(message(new TypeError("Cannot read property"))).toBe(
    "Não foi possível concluir o acesso agora. Tente novamente em alguns instantes.",
  );
});
