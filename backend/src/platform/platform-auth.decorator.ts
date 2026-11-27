import { SetMetadata } from "@nestjs/common";

export const PLATFORM_PERMISSIONS_KEY = "platform_permissions";

export const PLATFORM_PERMISSIONS = [
  "platform.dashboard.read",
  "platform.dashboard.configure",
  "platform.tenants.read",
  "platform.tenants.create",
  "platform.tenants.update",
  "platform.tenants.suspend",
  "platform.tenants.terminate",
  "platform.plans.read",
  "platform.plans.create",
  "platform.plans.update",
  "platform.plans.archive",
  "platform.subscriptions.read",
  "platform.subscriptions.create",
  "platform.subscriptions.update",
  "platform.subscriptions.cancel",
  "platform.subscriptions.delete",
  "platform.finance.read",
  "platform.finance.update",
  "platform.usage.read",
  "platform.audit.read",
  "platform.impersonation.start",
  "platform.impersonation.stop",
  "platform.system.health.read",
  "platform.table_dictionary.read",
  "platform.settings.read",
  "platform.settings.update",
] as const;

export type PlatformPermission = (typeof PLATFORM_PERMISSIONS)[number];

export const RequirePlatformPermissions = (...permissions: PlatformPermission[]) =>
  SetMetadata(PLATFORM_PERMISSIONS_KEY, permissions);

/** Alternative read admission restricted to explicitly marked settings projections. */
export const PLATFORM_SETTINGS_READ_KEY = "platform_settings_section_read";
export const AllowPlatformSettingsSectionRead = () => SetMetadata(PLATFORM_SETTINGS_READ_KEY, true);
