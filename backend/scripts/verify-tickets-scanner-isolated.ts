import "reflect-metadata";
import assert from "node:assert/strict";
import { ConfigService } from "@nestjs/config";
import { AttachmentSecurityScanner } from "../src/tickets/attachment-security-scanner";
import { PrismaClient } from "../src/generated/prisma";
async function main() {
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true");
  const url = new URL(process.env.DATABASE_URL!);
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/trixus_test_architecture");
  assert.equal(process.env.TRIXUS_ATTACHMENT_SCANNER_HOST, "127.0.0.1");
  const db = new PrismaClient();
  const scanner = new AttachmentSecurityScanner(new ConfigService());
  try {
    const [target] = await db.$queryRaw<
      Array<{ database: string; marker: string }>
    >`SELECT current_database() AS database,current_setting('trixus.architecture_disposable',true) AS marker`;
    assert.equal(target.database, "trixus_test_architecture");
    assert.equal(target.marker, process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN);
    const readiness = await scanner.readiness();
    assert.equal(readiness.ok, true, JSON.stringify(readiness));
    assert.equal(await scanner.scan(Buffer.from("Synthetic clean ticket evidence\n")), "CLEAN");
    // Standard non-malicious antivirus test signature, assembled only inside this disposable proof.
    const eicar = Buffer.from(
      "X5O!P%@AP[4\\PZX54(P^)7CC)7}$" + "EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*",
    );
    await assert.rejects(
      scanner.scan(eicar),
      (error) => (error as { scanStatus?: string }).scanStatus === "BLOCKED",
    );
    await assert.rejects(scanner.scan(Buffer.alloc(10485761)), (error) =>
      ["BLOCKED", "NOT_SCANNED"].includes((error as { scanStatus: string }).scanStatus),
    );
    const unavailable = new AttachmentSecurityScanner(
      new ConfigService({ TRIXUS_ATTACHMENT_SCANNER_PORT: 1 }),
    );
    await assert.rejects(
      unavailable.scan(Buffer.from("clean")),
      (error) => (error as { scanStatus?: string }).scanStatus === "NOT_SCANNED",
    );
    unavailable.onModuleDestroy();
    console.log(
      JSON.stringify({
        result: "TICKETS_REAL_CLAMAV_PASSED",
        engine: readiness.version,
        checks: [
          "isolated PostgreSQL marker",
          "real clamd VERSIONCOMMANDS and INSTREAM",
          "clean bytes admitted",
          "standard EICAR fixture blocked",
          "engine stream limit never admitted",
          "unreachable engine fails closed",
        ],
        limitation:
          "Synthetic fixtures against pinned local ClamAV sidecar; not a certificate of all malware detection or signature freshness policy",
      }),
    );
  } finally {
    scanner.onModuleDestroy();
    await db.$disconnect();
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
