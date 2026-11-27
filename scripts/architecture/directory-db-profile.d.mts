export type DirectoryProfileOptions = { role: string; database: string; schema?: string };
export const directoryProfile: {
  schemaVersion: number;
  prismaSchemaSha256: string;
  tables: Array<{ model: string; table: string; grants: Record<string, string[]>; reason: string }>;
};
export function assertDirectorySchema(schema: string): void;
export function directoryProfileStatements(options: DirectoryProfileOptions): string[];
