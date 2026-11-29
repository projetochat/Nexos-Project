import { describe, it, expect, vi } from "vitest";
import { createHmac, randomBytes } from "node:crypto";
import { CallMediaAuthorityController } from "./media-authority.controller";
import type { GroupCallService } from "./group-call.service";
import type { ConfigService } from "@nestjs/config";
import type { Request } from "express";
describe("private call media authority", () => {
  const secret = "a".repeat(48),
    id = "a080c07c-e558-4d89-a41d-a8a95df45bcc";
  function setup() {
    const mediaAuthority = vi.fn().mockResolvedValue({ allowed: true });
    return {
      mediaAuthority,
      controller: new CallMediaAuthorityController(
        { mediaAuthority } as unknown as GroupCallService,
        { get: () => secret } as unknown as ConfigService,
      ),
    };
  }
  function request(
    body: { token: string; established: boolean },
    changes: Record<string, string> = {},
  ) {
    const timestamp = String(Date.now()),
      nonce = randomBytes(16).toString("hex"),
      signature = createHmac("sha256", secret)
        .update(JSON.stringify({ id, ...body, timestamp, nonce }))
        .digest("hex"),
      headers = {
        "x-trixus-time": timestamp,
        "x-trixus-nonce": nonce,
        "x-trixus-signature": signature,
        ...changes,
      };
    return { header: (name: string) => headers[name as keyof typeof headers] } as Request;
  }
  it("accepts signed authority once and rejects replay", async () => {
    const { controller, mediaAuthority } = setup(),
      body = { token: "participant", established: true },
      req = request(body);
    await controller.authorize(id, body, req);
    expect(mediaAuthority).toHaveBeenCalledWith(id, "participant", true);
    expect(() => controller.authorize(id, body, req)).toThrow();
    expect(mediaAuthority).toHaveBeenCalledTimes(1);
  });
  it("rejects modified authority before calling room service", () => {
    const { controller, mediaAuthority } = setup(),
      body = { token: "participant", established: false },
      req = request(body);
    expect(() => controller.authorize(id, { ...body, established: true }, req)).toThrow();
    expect(mediaAuthority).not.toHaveBeenCalled();
  });
  it("rejects expired signatures", () => {
    const { controller, mediaAuthority } = setup(),
      body = { token: "participant", established: false };
    expect(() =>
      controller.authorize(
        id,
        body,
        request(body, { "x-trixus-time": String(Date.now() - 60000) }),
      ),
    ).toThrow();
    expect(mediaAuthority).not.toHaveBeenCalled();
  });
});
