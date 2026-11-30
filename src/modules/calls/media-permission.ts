/** A declined browser media prompt is a user choice, not a call error banner. */
export function isMediaPermissionDenied(error: unknown): boolean {
  if (
    error &&
    typeof error === "object" &&
    "name" in error &&
    (error.name === "NotAllowedError" || error.name === "PermissionDeniedError")
  )
    return true;
  const message = typeof error === "string" ? error : error instanceof Error ? error.message : "";
  return /^(permission denied( by user)?|permission dismissed|user denied permission|the request is not allowed by the user agent or the platform in the current context\.?)[.!]?$/i.test(
    message.trim(),
  );
}
