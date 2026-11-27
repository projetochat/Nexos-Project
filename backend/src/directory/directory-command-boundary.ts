import type { Prisma } from "../generated/prisma";
import type { PrismaService } from "../prisma/prisma.service";
import type { DirectoryEventsPort } from "./directory-ports";
import type { DirectoryRemoteBridge } from "./directory-remote-bridge";

/** Join existing domain participants to one commit, including event intent.
 * Only the new Directory composition uses this boundary; legacy composition stays unchanged.
 */
export function directoryCommandBoundary<T extends object>(
  prisma: PrismaService,
  bridge: DirectoryRemoteBridge,
  methods: readonly (keyof T)[],
  build: (database: PrismaService, events: DirectoryEventsPort) => T,
): T {
  const ordinary = build(prisma, bridge);
  return new Proxy(ordinary, {
    get(target, key, receiver) {
      if (!methods.includes(key as keyof T)) {
        const value = Reflect.get(target, key, receiver);
        return typeof value === "function" ? value.bind(target) : value;
      }
      return async (...args: unknown[]) => {
        const eventIds: string[] = [];
        const result = await prisma.$transaction(async (tx) => {
          // Existing callback/array transactions join this outer transaction, never commit early.
          const database = new Proxy(tx, {
            get(client, property) {
              if (property === "$transaction")
                return (
                  work: ((joined: Prisma.TransactionClient) => unknown) | Promise<unknown>[],
                ) => (typeof work === "function" ? work(tx) : Promise.all(work));
              const value = Reflect.get(client, property);
              return typeof value === "function" ? value.bind(client) : value;
            },
          }) as unknown as PrismaService;
          const command = build(database, bridge.transactionEvents(tx, eventIds));
          return (command[key as keyof T] as (...values: unknown[]) => Promise<unknown>)(...args);
        });
        // Delivery is post-commit; a failed/crashed delivery leaves an intent for the Chat worker.
        await bridge.flushEvents(eventIds);
        return result;
      };
    },
  });
}
