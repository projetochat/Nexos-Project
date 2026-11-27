import { expect, it } from "vitest";
import { assertRuntimePoolBudget } from "./runtime-pool-budget";
it("requires exactly the reviewed business pool before ownership or application bootstrap", () => {
  expect(() =>
    assertRuntimePoolBudget(
      new URL("postgresql://synthetic@localhost/disposable?connection_limit=2"),
      "2",
    ),
  ).not.toThrow();
  for (const [query, declared] of [
    ["", "2"],
    ["?connection_limit=3", "2"],
    ["?connection_limit=2&connection_limit=3", "2"],
    ["?connection_limit=2", undefined],
    ["?connection_limit=02", "02"],
    ["?connection_limit=0", "0"],
    ["?connection_limit=9007199254740992", "9007199254740992"],
  ])
    expect(() =>
      assertRuntimePoolBudget(
        new URL("postgresql://synthetic@localhost/disposable" + query),
        declared,
      ),
    ).toThrow("EXPLICIT_MATCHING_DATABASE_POOL_BUDGET_REQUIRED");
});
