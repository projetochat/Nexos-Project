export type ControlProfileOptions = {
  role: string;
  database: string;
  schema?: string;
  acknowledgeControlAuthority?: boolean;
};
export const controlProfile: {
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
export function assertControlSchema(schema: string): void;
export function controlProfileStatements(options: ControlProfileOptions): string[];
