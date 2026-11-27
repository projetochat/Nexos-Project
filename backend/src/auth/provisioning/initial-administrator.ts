import { ConflictException } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { Prisma } from "../../generated/prisma";

export type InitialIdentityReader = {
  user: Pick<Prisma.TransactionClient["user"], "findFirst">;
};
export type InitialIdentityWriter = {
  $queryRaw: Prisma.TransactionClient["$queryRaw"];
  tenantMembership: Pick<Prisma.TransactionClient["tenantMembership"], "create">;
};
export type PreparedInitialAdministrator = { email: string; name: string; passwordHash: string };

/** Existing global identities require an explicit link/invitation; never replace credentials. */
export async function assertInitialAdministratorAvailable(
  tx: InitialIdentityReader,
  email: string,
) {
  if (
    await tx.user.findFirst({
      where: { email: { equals: email, mode: "insensitive" } },
      select: { id: true },
    })
  )
    throw new ConflictException({
      code: "CONTROL_IDENTITY_ALREADY_EXISTS",
      message:
        "Este e-mail já possui uma identidade. Utilize o fluxo explícito de convite/vínculo.",
    });
}

/** Both writes use the caller's transaction. No upsert, password reset, or nested commit. */
export async function createInitialTenantAdministrator(
  tx: InitialIdentityWriter,
  tenantId: string,
  roleId: string,
  identity: PreparedInitialAdministrator,
) {
  const now = new Date();
  const id = randomUUID();
  try {
    // Omit platformRole and preferences so database defaults apply without granting
    // INSERT on global authority columns or SELECT on stored credentials.
    await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
      INSERT INTO users (id, email, "passwordHash", status, "createdAt", "updatedAt")
      VALUES (${id}, ${identity.email}, ${identity.passwordHash}, 'ACTIVE', ${now}, ${now})
      RETURNING id
    `);
  } catch (error) {
    // Raw SQL reports 23505 through P2010; preserve the existing provisioning conflict.
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2010" &&
      error.meta?.code === "23505"
    )
      throw new ConflictException({
        code: "CONTROL_PROVISIONING_CONFLICT",
        message: "O identificador ou e-mail já foi cadastrado. Atualize a consulta.",
      });
    throw error;
  }
  return tx.tenantMembership.create({
    data: { tenantId, userId: id, roleId, presentationName: identity.name },
  });
}
