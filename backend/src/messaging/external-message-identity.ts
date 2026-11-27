import { BadRequestException } from "@nestjs/common";
import type { Prisma, Message } from "../generated/prisma";
import type { PrismaService } from "../prisma/prisma.service";
import { MessagingServicePausedError } from "./service-availability";

type Db = PrismaService | Prisma.TransactionClient;
export class ExternalMessageIdentityPendingError extends MessagingServicePausedError {
  constructor() {
    super();
    this.message = "Identificador externo ambíguo. O evento foi preservado para reconciliação.";
  }
}
export type ExternalIdentityEvent = {
  tenantId: string;
  connectionId: string;
  providerOriginConnectionId?: string;
};
const baseOrigin = (id: string) => (id.startsWith("legacy:") ? id.slice(7) : id);
type AccountIdentity = {
  providerType: string;
  ownerExternalId?: string | null;
  ownerPhoneNormalized?: string | null;
};
function sameAccount(a: AccountIdentity | null, b: AccountIdentity | null) {
  return (
    a &&
    b &&
    a.providerType === b.providerType &&
    ((a.ownerExternalId && a.ownerExternalId === b.ownerExternalId) ||
      (a.ownerPhoneNormalized && a.ownerPhoneNormalized === b.ownerPhoneNormalized))
  );
}
/** IDs remain unchanged. Never choose an arbitrary row after two histories coexist. */
export function findExternalMessage<S extends Prisma.MessageSelect>(
  db: Db,
  event: ExternalIdentityEvent,
  args: { where: Prisma.MessageWhereInput; select: S },
): Promise<Prisma.MessageGetPayload<{ select: S }> | null>;
export function findExternalMessage(
  db: Db,
  event: ExternalIdentityEvent,
  args: { where: Prisma.MessageWhereInput; select?: undefined },
): Promise<Message | null>;
export async function findExternalMessage(
  db: Db,
  event: ExternalIdentityEvent,
  args: { where: Prisma.MessageWhereInput; select?: Prisma.MessageSelect },
): Promise<unknown> {
  const { where, select } = args;
  const origin = event.providerOriginConnectionId ?? event.connectionId;
  const fields = select ? { ...select, externalIdentityOrigin: true } : undefined;
  const exact = await db.message.findMany({
    where: {
      AND: [
        { tenantId: event.tenantId, externalIdentityOrigin: { in: [origin, `legacy:${origin}`] } },
        where,
      ],
    },
    ...(fields ? { select: fields } : {}),
    take: 2,
  });
  const exactMatches = exact.filter(
    (row) =>
      row.externalIdentityOrigin === origin || row.externalIdentityOrigin === `legacy:${origin}`,
  );
  if (exactMatches.length === 1) return exactMatches[0];
  if (exactMatches.length > 1) throw new ExternalMessageIdentityPendingError();
  const candidates = await db.message.findMany({
    where: { AND: [{ tenantId: event.tenantId }, where] },
    ...(fields ? { select: fields } : {}),
    take: 2,
    orderBy: { id: "asc" },
  });
  if (!candidates.length) return null;
  if (candidates.length !== 1) throw new ExternalMessageIdentityPendingError();
  const candidate = candidates[0];
  // Missing origins exist only in compatibility fixtures / ID-less pre-acceptance rows.
  if (!candidate.externalIdentityOrigin || baseOrigin(candidate.externalIdentityOrigin) === origin)
    return candidate;
  const [oldOrigin, currentOrigin] = await Promise.all([
    db.messageExternalOrigin.findUnique({
      where: {
        tenantId_originId: { tenantId: event.tenantId, originId: candidate.externalIdentityOrigin },
      },
    }),
    db.messageExternalOrigin.findUnique({
      where: { tenantId_originId: { tenantId: event.tenantId, originId: origin } },
    }),
  ]);
  if (sameAccount(oldOrigin, currentOrigin)) return candidate;
  throw new ExternalMessageIdentityPendingError();
}

/** A transferred database row does not grant a different WhatsApp account the
 * ability to edit/delete/react to the original provider message. */
export async function assertExternalMessageTransport(
  db: Db,
  message: { tenantId: string; externalIdentityOrigin?: string | null },
  connection: {
    id: string;
    providerType: string;
    ownerExternalId?: string | null;
    ownerPhoneNormalized?: string | null;
  },
) {
  const originId = message.externalIdentityOrigin;
  if (!originId || baseOrigin(originId) === connection.id) return;
  const origin = await db.messageExternalOrigin.findUnique({
    where: {
      tenantId_originId: { tenantId: message.tenantId, originId },
    },
  });
  if (sameAccount(origin, connection)) return;
  throw new BadRequestException({
    code: "MIGRATED_MESSAGE_TRANSPORT_MISMATCH",
    message:
      "Esta mensagem pertence à conexão anterior. O histórico foi preservado, mas esta ação exige a mesma conta de origem.",
  });
}
