export type DirectoryContactReadProfileOptions = {
  role: string;
  database: string;
  schema?: string;
  acknowledgeContactPersonalData?: boolean;
};
export const directoryContactReadProfile: {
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
export function assertDirectoryContactReadSchema(schema: string): void;
export function directoryContactReadProfileStatements(
  options: DirectoryContactReadProfileOptions,
): string[];
