/** Opaque ownership belongs to the transport; no token or user data is persisted here. */
const owners = new WeakMap<object, () => boolean>();
export function recordSessionResultOwner<T extends object>(result: T, isCurrent: () => boolean): T {
  owners.set(result, isCurrent);
  return result;
}
export function assertSessionResultOwner(result: object) {
  const isCurrent = owners.get(result);
  if (isCurrent && !isCurrent()) throw new DOMException(undefined, "AbortError");
}
