import { ServiceUnavailableException } from "@nestjs/common";
import { Prisma } from "../generated/prisma";

type SequenceTransaction = Pick<Prisma.TransactionClient, "$queryRaw">;

/** The upsert locks one counter row until its surrounding transaction commits.
 * Allocation rolls back with a failed registration and never recycles archived IDs. */
async function nextRegistrationNumber(
  tx: SequenceTransaction,
  scope: string,
  domain: "customer" | "product",
): Promise<number> {
  const table =
    domain === "customer"
      ? Prisma.sql`"customer_registration_sequences"`
      : Prisma.sql`"product_registration_sequences"`;
  const rows = await tx.$queryRaw<Array<{ currentNumber: number }>>(Prisma.sql`
    INSERT INTO ${table} ("scope", "currentNumber")
    VALUES (${scope}, 1)
    ON CONFLICT ("scope") DO UPDATE
      SET "currentNumber" = ${table}."currentNumber" + 1
      WHERE ${table}."currentNumber" < 2147483647
    RETURNING "currentNumber"
  `);
  const value = rows[0]?.currentNumber;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1) {
    throw new ServiceUnavailableException("Não foi possível reservar o número do cadastro.");
  }
  return value;
}

export function nextCustomerRegistrationNumber(tx: SequenceTransaction, tenantId: string) {
  if (!tenantId) throw new ServiceUnavailableException("Empresa do cadastro não identificada.");
  return nextRegistrationNumber(tx, `customers:${tenantId}`, "customer");
}

export function nextProductRegistrationNumber(tx: SequenceTransaction) {
  return nextRegistrationNumber(tx, "products:global", "product");
}
