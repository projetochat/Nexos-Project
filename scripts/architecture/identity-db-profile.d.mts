export type IdentityProfileOptions = {
  role: string;
  database: string;
  schema?: string;
  acknowledgeIdentityAuthority?: boolean;
};
export const identityProfile: {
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
export function assertIdentitySchema(schema: string): void;
export function identityProfileStatements(options: IdentityProfileOptions): string[];
