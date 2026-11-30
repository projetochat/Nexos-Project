import { randomBytes } from "node:crypto";
import { expect, it, vi } from "vitest";
import { GroupCallService } from "./group-call.service";
const id = "00000000-0000-4000-8000-000000000001",
  tenant = "00000000-0000-4000-8000-000000000002";
function fixture(approved: number, pending: number) {
  const room = {
    id,
    tenantId: tenant,
    hostMembershipId: "membership",
    hostSessionId: "session",
    hostName: "Responsável",
    guestName: "Contato",
    mode: "VIDEO",
    startedAt: null,
    endedAt: null,
    expiresAt: new Date(Date.now() + 60000),
    inviteExpiresAt: new Date(Date.now() + 60000),
  };
  const people: Array<{
    id: string;
    name: string;
    role: string;
    status: string;
    revision: number;
    consent: boolean;
    joined_at: Date | null;
    seen_at: Date | null;
  }> = [
    {
      id: "host",
      name: "Responsável",
      role: "HOST",
      status: "APPROVED",
      revision: 1,
      consent: false,
      joined_at: new Date(),
      seen_at: new Date(),
    },
    ...Array.from({ length: approved }, (_, i) => ({
      id: "approved-" + i,
      name: "Participante " + i,
      role: "GUEST",
      status: "APPROVED",
      revision: 1,
      consent: false,
      joined_at: null,
      seen_at: null,
    })),
    ...Array.from({ length: pending }, (_, i) => ({
      id: "pending-" + i,
      name: "Aguardando " + i,
      role: "GUEST",
      status: "REQUESTED",
      revision: 1,
      consent: false,
      joined_at: null,
      seen_at: null,
    })),
  ];
  const tx = {
    $queryRaw: vi.fn(async (parts: TemplateStringsArray) => {
      const sql = parts.join("?");
      if (sql.includes("FROM trixus_chat_workspace.group_call_rooms"))
        return [{ room_name: "test-room", revision: 1, transcription_requested: false }];
      if (sql.includes("FROM trixus_chat_workspace.call_admissions"))
        return [{ instance_name: "Teste", logo_url: null, protocol: "TEST" }];
      if (sql.includes("FROM trixus_chat_workspace.group_call_participants"))
        return people.map((p) => ({ ...p }));
      throw new Error("UNEXPECTED_QUERY");
    }),
    $executeRaw: vi.fn(async (parts: TemplateStringsArray, ...values: unknown[]) => {
      const sql = parts.join("?");
      if (sql.includes("SET status=")) {
        const p = people.find((p) => p.id === values.at(-1));
        if (p && typeof values[0] === "string") p.status = values[0];
      }
      return 1;
    }),
  };
  let lock = Promise.resolve();
  const calls = {
      withRoomAuthority: vi.fn(
        (_id: string, fn: (transaction: typeof tx, call: typeof room) => Promise<unknown>) => {
          const result = lock.then(() => fn(tx, room));
          lock = result.catch(() => {});
          return result;
        },
      ),
    },
    messages = { createSystemMessage: vi.fn() },
    config = {
      get: (key: string) =>
        (
          ({
            TRIXUS_CALLS_SFU_ENABLED: "true",
            TRIXUS_CALLS_SFU_KEY: "test-key-123",
            TRIXUS_CALLS_SFU_SECRET: randomBytes(32).toString("hex"),
            TRIXUS_CALLS_MEDIA_GATEWAY_SECRET: randomBytes(32).toString("hex"),
            TRIXUS_CALLS_SFU_PUBLIC_URL: "wss://hom.trixus.com.br/call-media",
            TRIXUS_CALLS_PUBLIC_URL: "https://hom.trixus.com.br",
            TRIXUS_CALLS_SFU_INTERNAL_URL: "http://sfu:7880",
          }) as Record<string, string>
        )[key],
    };
  const service = new GroupCallService(
      {} as never,
      calls as never,
      messages as never,
      config as never,
    ),
    current = { tenantId: tenant, membershipId: "membership", sid: "session" } as never;
  return { service, current, people, tx };
}
it("counts the responsible person in the ten participant admission limit", async () => {
  const f = fixture(9, 1);
  await expect(f.service.decide(id, f.current, "pending-0", 1, true)).rejects.toThrow("até 10");
  expect(f.people.filter((p) => p.status === "APPROVED")).toHaveLength(10);
  expect(f.tx.$executeRaw).not.toHaveBeenCalled();
});
it("serial admission cannot allocate the tenth place twice", async () => {
  const f = fixture(8, 2);
  const result = await Promise.allSettled([
    f.service.decide(id, f.current, "pending-0", 1, true),
    f.service.decide(id, f.current, "pending-1", 1, true),
  ]);
  expect(result.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(f.people.filter((p) => p.status === "APPROVED")).toHaveLength(10);
});
it("rejects another tenant or session before approving", async () => {
  const f = fixture(0, 1);
  await expect(
    f.service.decide(
      id,
      { tenantId: "other", membershipId: "membership", sid: "session" } as never,
      "pending-0",
      1,
      true,
    ),
  ).rejects.toThrow();
  expect(f.tx.$executeRaw).not.toHaveBeenCalled();
});
