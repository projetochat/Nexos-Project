export type ControlProvisioningProfileOptions = {
  role: string;
  database: string;
  schema?: string;
  acknowledgeProvisioningAuthority?: boolean;
};
export const controlProvisioningProfile: {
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
export function assertControlProvisioningSchema(schema: string): void;
export function controlProvisioningProfileStatements(
  options: ControlProvisioningProfileOptions,
): string[];
