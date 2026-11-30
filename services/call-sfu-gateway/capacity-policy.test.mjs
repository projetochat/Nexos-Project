import test from "node:test";
import { randomBytes } from "node:crypto";
import assert from "node:assert/strict";
import { gatewayAtCapacity, MAX_GATEWAY_PEERS, privateSfuUrl } from "./capacity-policy.mjs";
test("five complete ten-person rooms fit, including pending upgrades", () => {
  assert.equal(MAX_GATEWAY_PEERS, 50);
  assert.equal(gatewayAtCapacity(48, 1), false);
  assert.equal(gatewayAtCapacity(49, 1), true);
  assert.equal(gatewayAtCapacity(50, 0), true);
});
test("HML and production use separate private SFU listeners", () => {
  assert.equal(privateSfuUrl().port, "7880");
  assert.equal(privateSfuUrl("http://127.0.0.1:7884").port, "7884");
});
test("SFU override cannot point to an external target or credentialed URL", () => {
  const credentialed = new URL("http://127.0.0.1:7884");
  credentialed.username = "operator";
  credentialed.password = randomBytes(16).toString("hex");
  assert.throws(() => privateSfuUrl(credentialed.href), /INVALID_PRIVATE_SFU/);
  for (const value of [
    "https://127.0.0.1:7884",
    "http://example.com:7884",
    "http://127.0.0.1:7884/other",
    "http://127.0.0.1:7884/#fragment",
    "http://127.0.0.1:7884/?token=bad",
    "http://127.0.0.1:80",
  ]) {
    assert.throws(() => privateSfuUrl(value), /INVALID_PRIVATE_SFU/);
  }
});
