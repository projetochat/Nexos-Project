import { afterEach, describe, expect, it, vi } from "vitest";
import { ConfigService } from "@nestjs/config";
import { OutboxPollerService } from "../queue/outbox-poller.service";
import { MessagingMediaCleanupService } from "../messaging/messaging-media-cleanup.service";
import { ContactProfilePictureSyncService } from "../messaging/contact-profile-picture-sync.service";

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
afterEach(() => vi.useRealTimers());
describe("prepared Chat work drains before dependencies close", () => {
  it.each(["outbox", "cleanup"])("awaits active %s work and stops future ticks", async (kind) => {
    vi.useFakeTimers();
    const active = deferred();
    const work = vi.fn(() => active.promise);
    const service =
      kind === "outbox"
        ? new OutboxPollerService(
            new ConfigService({ TRIXUS_OUTBOX_POLLER_ENABLED: "true" }),
            { enabled: () => true } as never,
            { dispatchPending: work } as never,
          )
        : new MessagingMediaCleanupService({} as never, {} as never);
    if (service instanceof MessagingMediaCleanupService)
      vi.spyOn(service, "processPending").mockImplementation(work as never);
    service.onApplicationBootstrap();
    expect(work).toHaveBeenCalledTimes(1);
    let closed = false;
    const closing = service.onModuleDestroy().then(() => {
      closed = true;
    });
    await Promise.resolve();
    expect(closed).toBe(false);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(work).toHaveBeenCalledTimes(1);
    active.resolve();
    await closing;
    expect(closed).toBe(true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(work).toHaveBeenCalledTimes(1);
  });

  it("waits an active profile lookup and cancels the remaining volatile enrichment queue", async () => {
    vi.useFakeTimers();
    const active = deferred();
    const lookup = vi.fn(async () => {
      await active.promise;
      return "https://synthetic.invalid/avatar.png";
    });
    const prisma = {
      messagingConnection: {
        findFirst: vi.fn().mockResolvedValue({ externalReference: "synthetic" }),
      },
      contact: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    };
    const service = new ContactProfilePictureSyncService(
      prisma as never,
      { fetchProfilePictureUrl: lookup } as never,
      { publishContactUpdated: vi.fn() } as never,
    );
    const contact = {
      id: "contact-a",
      tenantId: "tenant-a",
      name: "Synthetic",
      phone: "11988887777",
      normalizedPhone: "5511988887777",
      avatarUrl: null,
      instance: "synthetic",
      instanceIds: [],
    };
    service.enqueueMissing({
      tenantId: "tenant-a",
      contacts: [contact, { ...contact, id: "contact-b" }],
    });
    await vi.advanceTimersByTimeAsync(250);
    expect(lookup).toHaveBeenCalledTimes(1);
    let closed = false;
    const closing = service.onModuleDestroy().then(() => {
      closed = true;
    });
    await Promise.resolve();
    expect(closed).toBe(false);
    active.resolve();
    await closing;
    expect(prisma.contact.updateMany).toHaveBeenCalledTimes(1);
    service.enqueueMissing({ tenantId: "tenant-a", contacts: [{ ...contact, id: "contact-c" }] });
    await vi.advanceTimersByTimeAsync(1000);
    expect(lookup).toHaveBeenCalledTimes(1);
  });
});
