export type IdentityMaintenanceProfileOptions = {
  role: string;
  database: string;
  schema?: string;
  acknowledgeMaintenanceAuthority?: boolean;
};
export const identityMaintenanceProfile: {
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
export function assertIdentityMaintenanceSchema(schema: string): void;
export function identityMaintenanceProfileStatements(
  options: IdentityMaintenanceProfileOptions,
): string[];
