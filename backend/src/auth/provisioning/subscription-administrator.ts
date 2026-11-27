import { ConflictException } from "@nestjs/common";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { Prisma } from "../../generated/prisma";

/** Identity-owned participant. Joins the supplied transaction; never commits or sends email. */
export async function provisionSubscriptionAdministrator(
  tx: {
    user: Pick<Prisma.TransactionClient["user"], "findUnique">;
    tenantMembership: Pick<Prisma.TransactionClient["tenantMembership"], "create">;
    userInvitation: Pick<Prisma.TransactionClient["userInvitation"], "create">;
    $executeRaw: Prisma.TransactionClient["$executeRaw"];
  },
  input: {
    tenantId: string;
    roleId: string;
    clientId: string;
    responsibleEmail: string;
    responsibleName: string;
    recreatingCancelled: boolean;
    invitationEmailEnabled: boolean;
    invitationToken: string;
    invitationExpiresAt: Date;
    temporaryPasswordHash: string | null;
  },
) {
  const administratorEmail = input.responsibleEmail.toLowerCase().trim();
  const existingAdministrator = await tx.user.findUnique({
    where: { email: administratorEmail },
    select: {
      id: true,
      status: true,
      platformRole: true,
      memberships: {
        select: {
          tenant: {
            select: {
              subscriptions: { select: { clientId: true } },
            },
          },
        },
      },
    },
  });
  let administratorProvisioning: "invitation_email" | "temporary_password" | "existing_user_linked";
  let passwordChangeRequired = false;
  if (existingAdministrator) {
    const linkedClientIds = new Set(
      existingAdministrator.memberships.flatMap((membership) =>
        membership.tenant.subscriptions
          .map((subscription) => subscription.clientId)
          .filter((clientId): clientId is string => Boolean(clientId)),
      ),
    );
    const reusableOrphanedAdministrator =
      input.recreatingCancelled && existingAdministrator.memberships.length === 0;
    if (
      existingAdministrator.status !== "ACTIVE" ||
      existingAdministrator.platformRole !== "USER" ||
      (!reusableOrphanedAdministrator &&
        (linkedClientIds.size === 0 ||
          [...linkedClientIds].some((clientId) => clientId !== input.clientId)))
    ) {
      throw new ConflictException(
        "O e-mail do administrador pertence a outro acesso e não pode ser reutilizado.",
      );
    }
    await tx.tenantMembership.create({
      data: {
        tenantId: input.tenantId,
        userId: existingAdministrator.id,
        roleId: input.roleId,
        presentationName: input.responsibleName,
        status: "ACTIVE",
      },
    });
    administratorProvisioning = "existing_user_linked";
  } else if (input.invitationEmailEnabled) {
    await tx.userInvitation.create({
      select: { id: true },
      data: {
        tenantId: input.tenantId,
        email: administratorEmail,
        roleId: input.roleId,
        tokenHash: hashInvitationToken(input.invitationToken),
        expiresAt: input.invitationExpiresAt,
      },
    });
    administratorProvisioning = "invitation_email";
  } else {
    // Keep global account defaults on PostgreSQL, without granting Control INSERT
    // of platformRole or SELECT of the stored password hash for Prisma RETURNING.
    const administrator = { id: randomUUID() };
    try {
      await tx.$executeRaw(Prisma.sql`
        INSERT INTO users (id,email,"passwordHash",status,"updatedAt")
        VALUES (${administrator.id},${administratorEmail},${input.temporaryPasswordHash!},'ACTIVE',NOW())
      `);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2010" &&
        error.meta?.code === "23505"
      ) {
        throw new ConflictException(
          "O e-mail do administrador já pertence a outro usuário. Informe um e-mail exclusivo.",
        );
      }
      throw error;
    }
    await tx.tenantMembership.create({
      data: {
        tenantId: input.tenantId,
        userId: administrator.id,
        roleId: input.roleId,
        presentationName: input.responsibleName,
        status: "ACTIVE",
      },
    });
    await tx.userInvitation.create({
      select: { id: true },
      data: {
        tenantId: input.tenantId,
        email: administratorEmail,
        roleId: input.roleId,
        tokenHash: hashInvitationToken(randomBytes(32).toString("base64url")),
        expiresAt: new Date("9999-12-31T23:59:59.999Z"),
      },
    });
    administratorProvisioning = "temporary_password";
    passwordChangeRequired = true;
  }
  return { administratorProvisioning, passwordChangeRequired };
}

function hashInvitationToken(token: string) {
  return createHash("sha256").update(token.trim(), "utf8").digest("hex");
}
