export type ProcessingProfile = {
  schemaVersion: number;
  service: string;
  prismaSchemaSha256: string;
  activationApproved: false;
  allowedTableDeletes: string[];
  tables: Array<{
    model: string;
    table: string;
    grants: Record<string, string[]>;
    tableGrants?: string[];
    reason: string;
  }>;
};
export const processingProfiles: Record<string, ProcessingProfile>;
export function assertProcessingSchema(schema: string, service: string): void;
export function processingProfileStatements(options: {
  role: string;
  database: string;
  service: string;
  schema?: string;
  acknowledgeProcessingAuthority?: boolean;
}): string[];
