/** Checks structural names only; wildcard namespaces do not certify computed member access. */
export function assertRequiredHostExports(module, host) {
  if (module.requiredHostExportsContract === undefined && host.sharedExportsContract === undefined)
    return;
  if (
    module.requiredHostExportsContract !== 1 ||
    host.sharedExportsContract !== 1 ||
    !module.requiredHostExports ||
    !host.sharedExports
  )
    throw Error("UI_SHARED_EXPORT_CONTRACT_REQUIRED");
  if (
    JSON.stringify(Object.keys(module.requiredHostExports).sort()) !==
    JSON.stringify([...module.sharedImports].sort())
  )
    throw Error("UI_SHARED_EXPORT_SPECIFIERS_MISMATCH");
  for (const specifier of module.sharedImports) {
    const required = module.requiredHostExports[specifier],
      available = Object.hasOwn(host.sharedExports, specifier) && host.sharedExports[specifier];
    if (
      !Array.isArray(required) ||
      !Array.isArray(available) ||
      required.some((name) => typeof name !== "string" || !name || name.length > 200) ||
      new Set(required).size !== required.length
    )
      throw Error("INVALID_UI_SHARED_EXPORT_CONTRACT");
    for (const name of required)
      if (name !== "*" && !available.includes(name))
        throw Error(`UI_HOST_EXPORT_MISSING:${module.id}:${specifier}:${name}`);
  }
}
