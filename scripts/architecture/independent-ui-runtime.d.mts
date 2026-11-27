import type { IndependentUiSnapshot } from "../../src/lib/independent-ui/runtime";
export type RuntimeUiSnapshot = {
  descriptor: IndependentUiSnapshot;
  imports: Record<string, string>;
  selection: {
    publicConfig: import("./public-runtime-contract.mjs").PublicRuntimeConfig;
    host: { bundleId: string };
  };
};
export function createIndependentUiRuntime(options: {
  store: string;
  hostBundleId: string;
  hostNamespaces: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
}): {
  capture(): RuntimeUiSnapshot;
  current(): RuntimeUiSnapshot;
  run<T>(snapshot: RuntimeUiSnapshot, work: () => T): T;
  load(snapshot: IndependentUiSnapshot, domain: string): Promise<Record<string, unknown>>;
  asset(pathname: string): Response | undefined;
};
export function pinIndependentUiHtml(
  response: Response,
  snapshot: RuntimeUiSnapshot,
): Promise<Response>;
