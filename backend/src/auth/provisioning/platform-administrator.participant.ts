import { hash } from "bcryptjs";
import { createHash, randomBytes } from "node:crypto";
import type { Prisma } from "../../generated/prisma";
/** Identity-owned participants. Platform retains validations, audit and the original transaction. */
export async function replaceOwnPlatformPassword(
  tx: {
    user: Pick<Prisma.TransactionClient["user"], "update">;
    passwordResetToken: Pick<Prisma.TransactionClient["passwordResetToken"], "updateMany">;
    authSession: Pick<Prisma.TransactionClient["authSession"], "updateMany">;
    impersonationSession: Pick<Prisma.TransactionClient["impersonationSession"], "updateMany">;
  },
  userId: string,
  newPassword: string,
  changedAt: Date,
) {
  await tx.user.update({
    where: { id: userId },
    data: { passwordHash: await hash(newPassword, 12) },
  });
  await tx.passwordResetToken.updateMany({
    where: { userId: userId, usedAt: null },
    data: { usedAt: changedAt },
  });
  const revokedSessions = await tx.authSession.updateMany({
    where: { userId: userId, revokedAt: null },
    data: { revokedAt: changedAt },
  });
  await tx.impersonationSession.updateMany({
    where: { actorUserId: userId, status: "ACTIVE" },
    data: { status: "STOPPED", stoppedAt: changedAt },
  });
  return revokedSessions;
}
export async function provisionMissingAdministrator(
  tx: {
    user: Pick<Prisma.TransactionClient["user"], "create">;
    tenantMembership: Pick<Prisma.TransactionClient["tenantMembership"], "create">;
    userInvitation: Pick<Prisma.TransactionClient["userInvitation"], "create" | "updateMany">;
  },
  tenantId: string,
  roleId: string,
  responsibleName: string,
  responsibleEmail: string,
  initialPasswordHash: string,
  credentialsUpdatedAt: Date,
) {
  const administratorUser = await tx.user.create({
    data: {
      email: responsibleEmail,
      passwordHash: initialPasswordHash,
      status: "ACTIVE",
    },
  });
  const membership = await tx.tenantMembership.create({
    data: {
      tenantId,
      userId: administratorUser.id,
      roleId: roleId,
      presentationName: responsibleName,
      status: "ACTIVE",
    },
  });
  const revokedInvitations = await tx.userInvitation.updateMany({
    where: { tenantId, status: "PENDING" },
    data: { status: "REVOKED", revokedAt: credentialsUpdatedAt },
  });
  await tx.userInvitation.create({
    select: { id: true },
    data: {
      tenantId,
      email: responsibleEmail,
      roleId: roleId,
      tokenHash: hashPlatformToken(randomBytes(32).toString("base64url")),
      expiresAt: new Date("9999-12-31T23:59:59.999Z"),
    },
  });
  return { administratorUser, membership, revokedInvitations };
}
export async function updateAdministratorIdentity(
  tx: {
    user: Pick<Prisma.TransactionClient["user"], "update">;
    tenantMembership: Pick<Prisma.TransactionClient["tenantMembership"], "update">;
  },
  userId: string,
  membershipId: string,
  responsibleName: string,
  responsibleEmail: string,
  passwordHash: string | null | undefined,
) {
  await tx.user.update({
    where: { id: userId },
    data: {
      email: responsibleEmail,
      ...(passwordHash ? { passwordHash } : {}),
    },
  });
  await tx.tenantMembership.update({
    where: { id: membershipId },
    data: { presentationName: responsibleName },
  });
}
export async function revokeAdministratorCredentials(
  tx: {
    passwordResetToken: Pick<Prisma.TransactionClient["passwordResetToken"], "updateMany">;
    authSession: Pick<Prisma.TransactionClient["authSession"], "updateMany">;
  },
  userId: string,
  credentialsUpdatedAt: Date,
) {
  await tx.passwordResetToken.updateMany({
    where: { userId: userId, usedAt: null },
    data: { usedAt: credentialsUpdatedAt },
  });
  await tx.authSession.updateMany({
    where: { userId: userId, revokedAt: null },
    data: { revokedAt: credentialsUpdatedAt },
  });
}
export async function provisionLegacyAdministrator(
  tx: {
    user: Pick<Prisma.TransactionClient["user"], "upsert">;
    tenantMembership: Pick<Prisma.TransactionClient["tenantMembership"], "create">;
  },
  tenantId: string,
  roleId: string,
  administratorEmail: string,
  administratorName: string,
  passwordHash: string,
) {
  const user = await tx.user.upsert({
    where: { email: administratorEmail },
    update: { passwordHash, status: "ACTIVE" },
    create: {
      email: administratorEmail,
      passwordHash,
      status: "ACTIVE",
    },
  });
  return await tx.tenantMembership.create({
    data: {
      tenantId: tenantId,
      userId: user.id,
      roleId: roleId,
      presentationName: administratorName,
    },
  });
}

function hashPlatformToken(token: string) {
  return createHash("sha256").update(token.trim(), "utf8").digest("hex");
}
