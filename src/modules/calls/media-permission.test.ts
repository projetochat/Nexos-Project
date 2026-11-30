import { expect, it } from "vitest";
import { isMediaPermissionDenied } from "./media-permission";
it("silences declined media prompts without suppressing other failures", () => {
  expect(isMediaPermissionDenied(new DOMException("Permission denied", "NotAllowedError"))).toBe(
    true,
  );
  expect(isMediaPermissionDenied(new Error("Permission denied by user"))).toBe(true);
  expect(isMediaPermissionDenied("Permission denied by user")).toBe(true);
  expect(isMediaPermissionDenied(new Error("Não foi possível conectar à chamada."))).toBe(false);
  expect(isMediaPermissionDenied(new DOMException("Camera in use", "NotReadableError"))).toBe(
    false,
  );
  expect(isMediaPermissionDenied("Sem permissão para acessar esta chamada.")).toBe(false);
});
