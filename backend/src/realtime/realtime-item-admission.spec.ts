import { afterEach, describe, expect, it, vi } from "vitest";
import { RealtimeIntentDispatcher } from "./realtime-intent.dispatcher";
import { REALTIME_PUBLISH_REQUESTED } from "./realtime-intent";

afterEach(() => vi.unstubAllGlobals());
function fixture() {
  const rows = new Map(
    ["event-a", "event-b"].map((id) => [
      id,
      {
        id,
        tenantId: "tenant-a",
        type: REALTIME_PUBLISH_REQUESTED,
        status: "PENDING",
        processingAt: null as Date | null,
        payload: {
          version: 1,
          tenantId: "tenant-a",
          target: { tenantId: "tenant-a" },
          event: "message.created",
          data: {},
        },
      },
    ]),
  );
  const updateMany = vi.fn(
    async ({
      where,
      data,
    }: {
      where: { id?: string };
      data: { status: string; processingAt?: Date | null };
    }) => {
      if (!where.id) return { count: 0 };
      const row = rows.get(where.id)!;
      if (data.status === "PROCESSING" && row.status !== "PENDING") return { count: 0 };
      Object.assign(row, data);
      return { count: 1 };
    },
  );
  const prisma = {
    outboxEvent: {
      updateMany,
      findMany: vi.fn(async () =>
        [...rows.values()].filter((row) => row.status === "PENDING").map(({ id }) => ({ id })),
      ),
      findUniqueOrThrow: vi.fn(async ({ where }: { where: { id: string } }) => rows.get(where.id)),
    },
  };
  const values: Record<string, string> = {
    TRIXUS_REALTIME_INTENT_PROCESSOR_ENABLED: "true",
    TRIXUS_REALTIME_BRIDGE_URL: "http://synthetic.invalid",
    TRIXUS_REALTIME_BRIDGE_SECRET: "synthetic-only-secret-0000000000000000",
  };
  return {
    dispatcher: new RealtimeIntentDispatcher(
      prisma as never,
      { get: (key: string) => values[key] } as never,
    ),
    prisma,
    rows,
  };
}
describe("realtime admission between items", () => {
  it("settles the admitted ACK but does not claim the next event after lease loss", async () => {
    const f = fixture();
    let allowed = true;
    let acknowledge!: () => void;
    const pendingAck = new Promise<void>((resolve) => {
      acknowledge = resolve;
    });
    const request = vi.fn(async () => {
      await pendingAck;
      return { ok: true, json: async () => ({ accepted: true }) };
    });
    vi.stubGlobal("fetch", request);
    const round = f.dispatcher.processPending(25, undefined, () => allowed);
    await vi.waitFor(() => expect(request).toHaveBeenCalledOnce());
    allowed = false;
    acknowledge();
    await expect(round).resolves.toEqual({ scanned: 2, processed: 1 });
    expect(f.rows.get("event-a")?.status).toBe("PROCESSED");
    expect(f.rows.get("event-b")?.status).toBe("PENDING");
    expect(
      f.prisma.outboxEvent.updateMany.mock.calls
        .filter(([args]) => args.data.status === "PROCESSING")
        .map(([args]) => args.where.id),
    ).toEqual(["event-a"]);
    expect(request).toHaveBeenCalledOnce();
    allowed = true;
    await expect(f.dispatcher.processPending(25, undefined, () => allowed)).resolves.toEqual({
      scanned: 1,
      processed: 1,
    });
    expect(f.rows.get("event-b")?.status).toBe("PROCESSED");
    expect(request).toHaveBeenCalledTimes(2);
  });
  it.each([
    () => false,
    () => {
      throw Error("synthetic lease failure");
    },
  ])("does not claim a direct delivery without positive admission", async (gate) => {
    const f = fixture();
    const request = vi.fn();
    vi.stubGlobal("fetch", request);
    await expect(f.dispatcher.deliver("event-a", undefined, gate)).resolves.toBe(false);
    expect(f.prisma.outboxEvent.updateMany).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });
  it("keeps legacy delivery enabled when no callback is supplied", async () => {
    const f = fixture();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: true, json: async () => ({ accepted: true }) }),
    );
    await expect(f.dispatcher.deliver("event-a")).resolves.toBe(true);
  });
});
