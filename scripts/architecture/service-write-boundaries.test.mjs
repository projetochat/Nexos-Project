import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { assertOwnedBusinessWrites } from "./service-write-boundaries.mjs";
const root = "/virtual/src";
const file = (path, code) =>
  ts.createSourceFile(root + "/" + path, code, ts.ScriptTarget.Latest, true);
test("business callers cannot write foreign delegates even through a transaction", () => {
  for (const code of [
    "tx.contact.updateMany({});",
    "this.prisma.contact.create({});",
    "tx.contact.deleteMany({});",
    'tx.contact["updateMany"]({});',
    "const c=tx.contact; c.updateMany({});",
    "const {contact}=tx; contact.deleteMany({});",
  ])
    assert.throws(
      () => assertOwnedBusinessWrites([file("messaging/inbound.ts", code)], ts, root),
      /OWNER_PARTICIPANT/,
    );
});
test("the owner implements writes while callers invoke a bounded participant", () => {
  const result = assertOwnedBusinessWrites(
    [
      file("directory/contact.participant.ts", "return tx.contact.updateMany({});"),
      file("messaging/inbound.ts", "return updateDiscoveredContact(tx, tenantId, contactId);"),
    ],
    ts,
    root,
  );
  assert.equal(result.checked, 1);
  assert.equal(result.sqlIsolationClaim, false);
});
test("shared durable event intent is separate from business ownership", () => {
  assert.equal(
    assertOwnedBusinessWrites([file("tickets/ticket.ts", "tx.outboxEvent.create({});")], ts, root)
      .checked,
    1,
  );
  assert.throws(
    () =>
      assertOwnedBusinessWrites([file("tickets/ticket.ts", "tx[delegate].create({});")], ts, root),
    /COMPUTED_BUSINESS_MUTATION_REVIEW_REQUIRED/,
  );
});

test("nested relation writes cannot cross ownership inside an otherwise valid create", () => {
  assert.throws(
    () =>
      assertOwnedBusinessWrites(
        [
          file(
            "messaging/inbound.ts",
            'tx.conversation.create({data:{contact:{create:{name:"Foreign"}}}});',
          ),
        ],
        ts,
        root,
      ),
    /FOREIGN_NESTED_WRITE_REQUIRES_OWNER_PARTICIPANT/,
  );
});

test("literal foreign SQL writes also require an owner participant", () => {
  assert.throws(
    () =>
      assertOwnedBusinessWrites(
        [file("auth/example.ts", "const q = Prisma.sql`UPDATE contacts SET name = UPPER(name)`;")],
        ts,
        root,
      ),
    /FOREIGN_RAW_WRITE_REQUIRES_OWNER_PARTICIPANT/,
  );
});

test("fully computed mutations and unknown nested fragments require review", () => {
  assert.throws(
    () =>
      assertOwnedBusinessWrites(
        [file("messaging/inbound.ts", "tx[model][operation]({});")],
        ts,
        root,
      ),
    /COMPUTED_BUSINESS_MUTATION_REVIEW_REQUIRED/,
  );
  assert.throws(
    () =>
      assertOwnedBusinessWrites(
        [
          file(
            "messaging/inbound.ts",
            "tx.conversation.create({data:{contact:unreviewedFragment()}});",
          ),
        ],
        ts,
        root,
      ),
    /FOREIGN_NESTED_FRAGMENT_REVIEW_REQUIRED/,
  );
});
