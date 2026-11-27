/** Campanhas is a Chat resource. Frozen historical snapshots retain their raw keys/quotas. */
export function commercialModuleKey(key: string | null | undefined) {
  return key === "campaigns" ? "chat" : (key ?? null);
}
/** Campaign actions use the existing Chat allocation, including historical contracts. */
export function campaignLicenseModule(_products: ReadonlyArray<{ moduleKey: string | null }>) {
  return "chat" as const;
}
