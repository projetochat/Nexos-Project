export const workerFlags: Readonly<Record<string, readonly string[]>>;
export function serviceRuntimeContract(
  service: string,
  manifest: { services: Record<string, unknown> },
  input: unknown,
  ports: Record<string, number>,
): {
  service: string;
  environment: Record<string, string>;
  secretRefs: Record<string, string>;
  integrationLimits: string[];
};
