export type DirectoryCompleteProfileOptions = {
  role: string;
  database: string;
  schema?: string;
  acknowledgeDirectoryAuthority?: boolean;
};
export const directoryCompleteProfile: {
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
export function assertDirectoryCompleteSchema(schema: string): void;
export function directoryCompleteProfileStatements(
  options: DirectoryCompleteProfileOptions,
): string[];
