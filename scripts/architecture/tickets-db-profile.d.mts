export type TicketsProfileOptions = {
  role: string;
  database: string;
  schema?: string;
  acknowledgeTicketsAuthority?: boolean;
};
export const ticketsProfile: {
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
export function assertTicketsSchema(schema: string): void;
export function ticketsProfileStatements(options: TicketsProfileOptions): string[];
