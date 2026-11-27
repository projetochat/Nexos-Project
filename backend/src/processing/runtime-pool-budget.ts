/** Prepared entries must run with the pool limit reviewed by the deployment budget. */
export function assertRuntimePoolBudget(databaseUrl: URL, declared: string | undefined) {
  const actual = databaseUrl.searchParams.getAll("connection_limit");
  if (
    !declared ||
    !/^[1-9]\d*$/.test(declared) ||
    !Number.isSafeInteger(Number(declared)) ||
    actual.length !== 1 ||
    actual[0] !== declared
  )
    throw Error("EXPLICIT_MATCHING_DATABASE_POOL_BUDGET_REQUIRED");
}
