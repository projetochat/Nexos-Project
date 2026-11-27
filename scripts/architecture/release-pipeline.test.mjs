import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { promotionRecord } from "./release-pipeline.mjs";
const sha = (v) => createHash("sha256").update(v).digest("hex");
test("promotion preserves exact artifact/image and rejects changed bytes, image or prior environment", () => {
  const content = {
    schemaVersion: 1,
    activationApproved: false,
    kind: "backend",
    id: "chat",
    artifactId: "a".repeat(64),
    imageDigest: "sha256:" + "b".repeat(64),
    lockSha256: "c".repeat(64),
  };
  const envelope = { ...content, envelopeId: sha(JSON.stringify(content)) };
  const hml = promotionRecord(envelope, { environment: "synthetic-hml" });
  const prod = promotionRecord(envelope, {
    environment: "synthetic-production",
    previousProof: hml,
  });
  assert.equal(prod.artifactId, hml.artifactId);
  assert.equal(prod.imageDigest, hml.imageDigest);
  assert.equal(prod.deploymentExecuted, false);
  assert.throws(() =>
    promotionRecord(
      { ...envelope, imageDigest: "sha256:" + "d".repeat(64) },
      { environment: "synthetic-production", previousProof: hml },
    ),
  );
  assert.throws(() => promotionRecord(envelope, { environment: "production", previousProof: hml }));
  assert.throws(() =>
    promotionRecord(envelope, {
      environment: "synthetic-production",
      previousProof: { ...hml, imageDigest: "sha256:" + "d".repeat(64) },
    }),
  );
});

test("rejects an incomplete or altered synthetic HML receipt", () => {
  const content = {
    schemaVersion: 1,
    activationApproved: false,
    kind: "backend",
    id: "chat",
    artifactId: "a".repeat(64),
    imageDigest: "sha256:" + "b".repeat(64),
  };
  const envelope = { ...content, envelopeId: sha(JSON.stringify(content)) };
  const previous = promotionRecord(envelope, { environment: "synthetic-hml" });
  for (const value of [
    {
      environment: "synthetic-hml",
      envelopeId: envelope.envelopeId,
      artifactId: content.artifactId,
      imageDigest: content.imageDigest,
    },
    { ...previous, deploymentExecuted: true },
    { ...previous, receiptSha256: "f".repeat(64) },
  ])
    assert.throws(
      () =>
        promotionRecord(envelope, { environment: "synthetic-production", previousProof: value }),
      /HML_RECORD/,
    );
});
