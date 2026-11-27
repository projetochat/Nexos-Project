import { uiHostNamespaces } from "virtual:trixus-ui-host-namespaces";
import {
  createIndependentUiRuntime,
  pinIndependentUiHtml,
} from "../../../scripts/architecture/independent-ui-runtime.mjs";
import { configureIndependentUiServer } from "./runtime";
import { expectedUiBundleId } from "../ui-bundle-identity";
import { publicRuntimeConfig } from "../public-runtime-bootstrap.server";

const store = process.env.TRIXUS_UI_STORE;
const hostBundleId = expectedUiBundleId();
if (Object.keys(uiHostNamespaces).length && !store)
  throw Error("INDEPENDENT_UI_STORE_REQUIRED_AT_STARTUP");
const runtime = store
  ? createIndependentUiRuntime({
      store,
      hostBundleId: hostBundleId ?? "",
      hostNamespaces: uiHostNamespaces,
    })
  : undefined;
if (runtime) {
  if (!publicRuntimeConfig || publicRuntimeConfig.bundleId !== hostBundleId)
    throw Error("INDEPENDENT_UI_PUBLIC_CONFIG_REQUIRED");
  configureIndependentUiServer({
    current: () => runtime.current().descriptor,
    load: (snapshot, domain) => runtime.load(snapshot, domain),
  });
}

/** Active selection and public configuration are captured before Start creates the request router. */
export async function handleIndependentUiRequest(
  request: Request,
  render: () => Promise<Response>,
) {
  if (!runtime) return render();
  const pathname = new URL(request.url).pathname;
  if (
    /^\/(?:host|modules|assets)\//.test(pathname) ||
    /^\/(?:brands\/)?[a-z0-9-]+\.(?:png|svg|ico)$/.test(pathname)
  ) {
    try {
      return runtime.asset(pathname) ?? new Response(null, { status: 404 });
    } catch {
      return new Response(null, { status: 404 });
    }
  }
  const snapshot = runtime.capture();
  if (snapshot.selection.publicConfig.configId !== publicRuntimeConfig!.configId)
    throw Error("UI_REQUEST_PUBLIC_CONFIG_MISMATCH");
  return runtime.run(snapshot, async () => pinIndependentUiHtml(await render(), snapshot));
}
