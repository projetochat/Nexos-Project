import { createHash, randomUUID } from "node:crypto";
import { Job, RedisQueueBackend, Worker } from "bullmq";
import { moveToDelayed } from "bullmq/dist/cjs/scripts/moveToDelayed-12";

// SDK-specific adapter: a dependency update must be reviewed, never silently accepted.
const EXPECTED_SCRIPT = "228fa59ff05f1d580295dcf3407e9d67b14e36bbba6fa100406f61bcf43d2236";
const RETENTION_SECONDS = 86400;
export const RECEIPTED_DEFERRAL_SCRIPT = `
local receipt = redis.call('GET', KEYS[13])
if receipt then
  if receipt == ARGV[10] then return 0 end
  return -100
end
if ARGV[4] == '' or ARGV[4] == '0' then return -101 end
if redis.call('GET', KEYS[5] .. ':lock') ~= ARGV[4] then return -102 end
if not redis.call('LPOS', KEYS[2], ARGV[3]) then return -103 end
local function transition()
${moveToDelayed.content}
end
local result = transition()
if result == 0 then
  redis.call('SET', KEYS[13], ARGV[10], 'EX', ${RETENTION_SECONDS})
end
return result
`;

/** Receipt proves only this exact pre-domain deferral, never business delivery or current ownership.
 * No retry of business work, no inference from delayed state, no altered ioredis retry policy.
 */
export async function deferWithReceipt(worker: Worker, job: Job, timestamp: number): Promise<void> {
  if (job.queueQualifiedName !== worker.qualifiedName) throw new Error("DEFERRAL_QUEUE_MISMATCH");
  if (!job.id || !job.token || job.token === "0" || !Number.isFinite(timestamp))
    throw new Error("INVALID_HELD_JOB");
  if (
    moveToDelayed.keys !== 12 ||
    createHash("sha256").update(moveToDelayed.content).digest("hex") !== EXPECTED_SCRIPT
  )
    throw new Error("UNREVIEWED_BULL_DEFERRAL_SCRIPT");
  const backend = worker.getBackend();
  if (!(backend instanceof RedisQueueBackend)) throw new Error("UNSUPPORTED_DEFERRAL_BACKEND");
  const now = Date.now(),
    delay = Math.max(0, timestamp - now);
  const args = backend.moveToDelayedArgs(job.id, now, job.token, delay, { skipAttempt: true });
  const receiptKey = `${backend.toKey(job.id)}:trixus-deferral:${randomUUID()}`;
  const proof = createHash("sha256")
    .update(JSON.stringify([worker.qualifiedName, job.id, job.token, receiptKey, timestamp]))
    .digest("hex");
  const client = await backend.client;
  const keys = args.slice(0, 12);
  const values = args.slice(12).map((value) => value ?? "");
  try {
    client.defineCommand("trixusReceiptedDeferralV1", {
      numberOfKeys: 13,
      lua: RECEIPTED_DEFERRAL_SCRIPT,
    });
    const result = await client.runCommand("trixusReceiptedDeferralV1", [
      ...keys,
      receiptKey,
      ...values,
      proof,
    ]);
    if (result !== 0) throw new Error("DEFERRAL_NOT_CONFIRMED");
  } catch {
    // Read-only exact proof lookup; unavailable/missing/mismatched is still unknown.
    if ((await client.get(receiptKey)) !== proof) throw new Error("DEFERRAL_RECEIPT_UNKNOWN");
  }
  job.delay = delay;
}
