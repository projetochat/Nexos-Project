import { describe, expect, it, vi } from "vitest";
import { MessagingHistoryImportProducer } from "./messaging-history-import.producer";
describe("history request retry admission", () => {
  it("does not enqueue a request retired between listing and locked retry", async () => {
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      messagingHistoryImport: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
    };
    const db = {
      messagingHistoryImport: {
        findMany: vi
          .fn()
          .mockResolvedValue([{ id: "old", tenantId: "tenant-a", connectionId: "source" }]),
      },
      $transaction: vi.fn(async (work) => work(tx)),
    };
    class Producer extends MessagingHistoryImportProducer {
      queued: string[] = [];
      protected enqueue(id: string) {
        this.queued.push(id);
      }
    }
    const producer = new Producer(db as never);
    await producer.retry("source");
    expect(producer.queued).toEqual([]);
    expect(tx.messagingHistoryImport.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "old", tenantId: "tenant-a", connectionId: "source", isCurrent: true },
      }),
    );
  });
});
