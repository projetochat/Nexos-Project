/** Retired operator: common customer data now has a single canonical source. */
export async function reconcileRootClients(_input: unknown): Promise<never> {
  throw new Error("LEGACY_ROOT_CLIENT_RECONCILIATION_RETIRED_USE_CANONICAL_CUSTOMER_MIGRATION");
}
if (process.argv[1]?.endsWith("unify-root-clients.ts")) {
  process.stderr.write("LEGACY_ROOT_CLIENT_RECONCILIATION_RETIRED\n");
  process.exitCode = 1;
}
