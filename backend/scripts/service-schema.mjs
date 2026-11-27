import { createHash } from "node:crypto";

/** Compare Prisma source tokens, allowing formatter whitespace/comments only, never string edits. */
export function schemaTokenFingerprint(schema) {
  if (typeof schema !== "string") throw new Error("Expected schema source.");
  const tokens = [];
  for (let index = 0; index < schema.length; ) {
    const character = schema[index];
    if (/\s/.test(character)) {
      index++;
      continue;
    }
    if (schema.startsWith("//", index)) {
      const end = schema.indexOf("\n", index + 2);
      index = end === -1 ? schema.length : end;
      continue;
    }
    if (schema.startsWith("/*", index)) {
      const end = schema.indexOf("*/", index + 2);
      if (end === -1) throw new Error("Unterminated schema comment.");
      index = end + 2;
      continue;
    }
    if (character === '"') {
      const start = index++;
      let closed = false;
      while (index < schema.length) {
        if (schema[index] === "\\") {
          index += 2;
          continue;
        }
        if (schema[index++] === '"') {
          closed = true;
          break;
        }
      }
      if (!closed) throw new Error("Unterminated schema string.");
      tokens.push(schema.slice(start, index));
      continue;
    }
    const identifier = /^[A-Za-z0-9_]+/.exec(schema.slice(index));
    if (identifier) {
      tokens.push(identifier[0]);
      index += identifier[0].length;
      continue;
    }
    tokens.push(character);
    index++;
  }
  return createHash("sha256").update(JSON.stringify(tokens)).digest("hex");
}
export function assertGeneratedSchema(source, generated) {
  const fingerprint = schemaTokenFingerprint(source);
  if (fingerprint !== schemaTokenFingerprint(generated))
    throw new Error(
      "Generated Prisma schema differs from reviewed source tokens; regenerate before building.",
    );
  return fingerprint;
}
