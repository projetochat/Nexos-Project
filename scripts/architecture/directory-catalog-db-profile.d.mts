export type DirectoryCatalogProfileOptions = {
  role: string;
  database: string;
  schema?: string;
  acknowledgeCatalogueAuthority?: boolean;
};
export const directoryCatalogProfile: {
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
export function assertDirectoryCatalogSchema(schema: string): void;
export function directoryCatalogProfileStatements(
  options: DirectoryCatalogProfileOptions,
): string[];
