export type ControlAdminProfileOptions = {
  role: string;
  database: string;
  schema?: string;
  acknowledgeControlAuthority?: boolean;
};
export const controlAdminProfile: {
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
export function assertControlAdminSchema(schema: string): void;
export function controlAdminProfileStatements(options: ControlAdminProfileOptions): string[];
