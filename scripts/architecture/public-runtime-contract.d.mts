export type PublicRuntimeKey =
  | "VITE_TRIXUS_API_URL"
  | "VITE_TRIXUS_PLATFORM_APP_URL"
  | "VITE_TRIXUS_TENANT_APP_URL"
  | "VITE_APP_MODE"
  | "VITE_SUPABASE_URL"
  | "VITE_SUPABASE_PUBLISHABLE_KEY"
  | "VITE_SUPABASE_PROJECT_ID"
  | "VITE_TRIXUS_UNIFIED_ADMIN_ENABLED"
  | "VITE_TRIXUS_REALTIME_ENABLED"
  | "VITE_TRIXUS_CONTROL_UI_ENABLED";
export type PublicRuntimeConfig = Readonly<{
  schemaVersion: 1;
  configId: string;
  bundleId: string;
  values: Readonly<Record<PublicRuntimeKey, string>>;
}>;
export const publicRuntimeKeys: readonly PublicRuntimeKey[];
export function validatePublicRuntime(input: unknown): PublicRuntimeConfig;
export function serializePublicRuntime(input: unknown): string;
