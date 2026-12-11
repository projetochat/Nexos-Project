/** A unit test must fail if it starts using a dependency outside its declared fixture. */
export function unexpectedDependency<T extends object>(label: string): T {
  return new Proxy(Object.create(null) as T, {
    get(_target, property) {
      throw new Error(`Unexpected dependency access: ${label}.${String(property)}`);
    },
    set(_target, property) {
      throw new Error(`Unexpected dependency mutation: ${label}.${String(property)}`);
    },
  });
}
