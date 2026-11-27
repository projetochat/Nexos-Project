/** Build-time dependency rules. These checks do not grant runtime authority. */
export const identityIssuingCompositions = Object.freeze(["identity", "control"]);
export function assertServiceCodeBoundary(service, sourceFiles) {
  if (typeof service !== "string" || !Array.isArray(sourceFiles))
    throw Error("EXPLICIT_SERVICE_SOURCE_GRAPH_REQUIRED");
  const paths = sourceFiles.map((path) => String(path).replaceAll("\\", "/"));
  if (paths.some((path) => /(?:^|\/)src\/(?:app\.module|main)\.ts$/.test(path)))
    throw Error("MONOLITH_COMPOSITION_FORBIDDEN");
  if (
    !identityIssuingCompositions.includes(service) &&
    paths.some((path) => /(?:^|\/)auth\/auth\.service\.ts$/.test(path))
  )
    throw Error("IDENTITY_ISSUANCE_DEPENDENCY_FORBIDDEN");
  return {
    service,
    identityIssuance: identityIssuingCompositions.includes(service),
    sourceFiles: paths.length,
  };
}
