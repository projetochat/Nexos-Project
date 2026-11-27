import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assertGeneratedSchema,
  schemaTokenFingerprint,
} from "../../backend/scripts/service-schema.mjs";
test("accepts only formatting/comment differences in generated schema", () => {
  assert.doesNotThrow(() =>
    assertGeneratedSchema(
      'model User { id String @id name String @default("A B") }',
      '//generated\nmodel User {\n id  String @id\nname String @default("A B")\n}',
    ),
  );
});
test("rejects missing models, changed defaults and string whitespace", () => {
  const source = 'model User { name String @default("A B") }';
  for (const generated of [
    'model Other { name String @default("A B") }',
    'model User { name String @default("AB") }',
    'model User { name String @default("A  B") }',
    "model User { name String }",
  ])
    assert.throws(() => assertGeneratedSchema(source, generated));
  assert.notEqual(
    schemaTokenFingerprint("model A { id String }"),
    schemaTokenFingerprint("model A { i d String }"),
  );
});
test("keeps escaped strings and URL comment characters intact; fails on malformed input", () => {
  assert.notEqual(
    schemaTokenFingerprint('url="https://a"'),
    schemaTokenFingerprint('url="https://b"'),
  );
  assert.doesNotThrow(() => assertGeneratedSchema('x "a\\\"b"', 'x  "a\\\"b" // tail'));
  assert.throws(() => schemaTokenFingerprint('"unfinished'));
  assert.throws(() => schemaTokenFingerprint("/* unfinished"));
});
