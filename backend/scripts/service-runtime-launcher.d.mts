export type PreparedRuntimeManifest = {
  schemaVersion: 1;
  activationApproved: false;
  service: string;
  entry: string;
  checksums: Array<{ path: string; sha256: string }>;
  descriptor?: { tokenRole?: string };
};
export function verifyRuntimeArtifact(root: string): PreparedRuntimeManifest;
export function runtimeEnvironment(
  manifest: PreparedRuntimeManifest,
  environment: Record<string, string | undefined>,
  secretRoot?: string,
): Record<string, string | undefined>;
