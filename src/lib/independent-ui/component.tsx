import { createElement, type ComponentType } from "react";
import {
  currentIndependentUiSnapshot,
  loadIndependentUiExport,
  type IndependentUiSnapshot,
} from "./runtime";

type Component = ComponentType<Record<string, unknown>>;
type Load = { promise: Promise<void>; component?: Component; error?: unknown };
// Only immutable component code is cached. Props, users, routers and QueryClients are never cached here.
const loads = new Map<string, Load>();
function resolve(snapshot: IndependentUiSnapshot, domain: string, name: string) {
  const key = [snapshot.snapshotId, domain, name].join(":");
  let load = loads.get(key);
  if (!load) {
    const entry: Load = { promise: Promise.resolve() };
    entry.promise = loadIndependentUiExport(snapshot, domain, name).then(
      (component) => {
        entry.component = component as Component;
      },
      (error) => {
        entry.error = error;
      },
    );
    loads.set(key, entry);
    load = entry;
  }
  return { key, load };
}

/** Warm the same immutable cache consumed by rendering, without mounting a component. */
export async function preloadIndependentUiComponent(
  snapshot: IndependentUiSnapshot,
  domain: string,
  name: string,
) {
  const { key, load } = resolve(snapshot, domain, name);
  await load.promise;
  if ("error" in load) {
    loads.delete(key);
    throw load.error;
  }
}

/** A normal child of the existing Router/Query/session providers, including SSR suspense. */
export function independentUiComponent(domain: string, name: string) {
  function IndependentUiComponent(props: Record<string, unknown>) {
    const { key, load } = resolve(currentIndependentUiSnapshot(), domain, name);
    if ("error" in load) {
      // Render failures can retry locally; an ESM import failure requires a fresh document.
      loads.delete(key);
      throw load.error;
    }
    if (!load.component) throw load.promise;
    return createElement(load.component, props);
  }
  IndependentUiComponent.preload = async () => {
    await preloadIndependentUiComponent(currentIndependentUiSnapshot(), domain, name);
  };
  return IndependentUiComponent;
}
