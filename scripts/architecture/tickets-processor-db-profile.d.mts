export type TicketsProcessorProfileOptions = {
  role: string;
  database: string;
  schema?: string;
  acknowledgeTicketsProcessorAuthority?: boolean;
};
export const ticketsProcessorProfile: {
  schemaVersion: number;
  prismaSchemaSha256: string;
  tables: Array<{
    model: string;
    table: string;
    grants: Record<string, string[]>;
    reason: string;
    tableGrants?: string[];
  }>;
};
export function assertTicketsProcessorSchema(schema: string): void;
export function ticketsProcessorProfileStatements(
  options: TicketsProcessorProfileOptions,
): string[];
