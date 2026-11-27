export type SubscriptionsProfileOptions = {
  role: string;
  database: string;
  schema?: string;
  acceptCustomerTimestampWrite?: boolean;
};
export const subscriptionsProfile: {
  schemaVersion: number;
  prismaSchemaSha256: string;
  tables: Array<{ model: string; table: string; grants: Record<string, string[]>; reason: string }>;
};
export function assertSubscriptionsSchema(schema: string): void;
export function subscriptionsProfileStatements(options: SubscriptionsProfileOptions): string[];
