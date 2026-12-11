import {
  HttpStatus,
  HttpException,
  Inject,
  Injectable,
  OnModuleDestroy,
  Optional,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createConnection, type Socket } from "node:net";
export class AttachmentScanException extends HttpException {
  constructor(readonly scanStatus: "BLOCKED" | "NOT_SCANNED") {
    super(
      {
        code: scanStatus === "BLOCKED" ? "ATTACHMENT_SCAN_BLOCKED" : "ATTACHMENT_SCAN_UNAVAILABLE",
        message:
          scanStatus === "BLOCKED"
            ? "O arquivo foi bloqueado pela inspeção de segurança."
            : "Não foi possível concluir a inspeção de segurança do arquivo. Tente novamente.",
      },
      scanStatus === "BLOCKED" ? HttpStatus.UNPROCESSABLE_ENTITY : HttpStatus.SERVICE_UNAVAILABLE,
    );
  }
}
/** D-L06-AV-01: only an explicit clean streamed inspection may admit file bytes. */
@Injectable()
export class AttachmentSecurityScanner implements OnModuleDestroy {
  private readonly sockets = new Set<Socket>();
  private activeScans = 0;
  private versionCheck?: Promise<string>;
  private healthCheck?: Promise<{ ok: boolean; version?: string }>;
  private verifiedVersion?: { value: string; until: number };
  private stopping = false;
  constructor(@Optional() @Inject(ConfigService) private readonly config?: ConfigService) {}
  private setting(key: string) {
    return this.config?.get<string>(key) ?? process.env[key];
  }
  private endpoint() {
    if (this.setting("TRIXUS_ATTACHMENT_SCANNER") !== "clamd")
      throw new AttachmentScanException("NOT_SCANNED");
    const path = this.setting("TRIXUS_ATTACHMENT_SCANNER_SOCKET");
    if (path) {
      if (!path.startsWith("/") || path.includes("\0"))
        throw new AttachmentScanException("NOT_SCANNED");
      return { path };
    }
    const host = this.setting("TRIXUS_ATTACHMENT_SCANNER_HOST"),
      port = Number(this.setting("TRIXUS_ATTACHMENT_SCANNER_PORT"));
    if (!host || !Number.isInteger(port) || port < 1 || port > 65535)
      throw new AttachmentScanException("NOT_SCANNED");
    return { host, port };
  }
  private timeout() {
    const value = Number(this.setting("TRIXUS_ATTACHMENT_SCAN_TIMEOUT_MS") ?? 15000);
    if (!Number.isInteger(value) || value < 100 || value > 60000)
      throw new AttachmentScanException("NOT_SCANNED");
    return value;
  }
  private limit() {
    const value = Number(this.setting("TRIXUS_ATTACHMENT_SCAN_CONCURRENCY") ?? 2);
    if (!Number.isInteger(value) || value < 1 || value > 16)
      throw new AttachmentScanException("NOT_SCANNED");
    return value;
  }
  private signatureAgeHours() {
    const hours = Number(this.setting("TRIXUS_ATTACHMENT_SIGNATURE_MAX_AGE_HOURS") ?? 72);
    if (!Number.isInteger(hours) || hours < 1 || hours > 168)
      throw new AttachmentScanException("NOT_SCANNED");
    return hours;
  }
  private async verifyVersion(signal?: AbortSignal): Promise<string> {
    const now = Date.now();
    if (this.stopping || signal?.aborted) throw new AttachmentScanException("NOT_SCANNED");
    if (this.verifiedVersion && now < this.verifiedVersion.until) return this.verifiedVersion.value;
    // Abortable scans do not share another caller's cancellation signal.
    const check = async () => {
      const version = await this.exchange("VERSIONCOMMANDS", undefined, signal);
      const match = /^ClamAV [^/]+\/\d+\/([^|]+)(?:\|.*)?$/.exec(version);
      const raw = match?.[1]?.trim();
      // clamd is configured in UTC. Explicit format avoids permissive Date.parse rollover.
      if (
        !raw ||
        !/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) +\d{1,2} \d{2}:\d{2}:\d{2} \d{4}$/.test(
          raw,
        ) ||
        !/(?:^|[ |])INSTREAM(?:[ |]|$)/.test(version)
      )
        throw new AttachmentScanException("NOT_SCANNED");
      const builtAt = Date.parse(raw + " UTC");
      const parts = raw.split(/\s+/);
      const canonical = new Date(builtAt).toUTCString();
      if (
        canonical !==
        `${parts[0]}, ${parts[2].padStart(2, "0")} ${parts[1]} ${parts[4]} ${parts[3]} GMT`
      )
        throw new AttachmentScanException("NOT_SCANNED");
      const maxAge = this.signatureAgeHours() * 3600000;
      const observed = Date.now();
      if (!Number.isFinite(builtAt) || builtAt > observed + 300000 || observed - builtAt > maxAge)
        throw new AttachmentScanException("NOT_SCANNED");
      // A short positive cache never extends the signature freshness deadline.
      this.verifiedVersion = {
        value: version,
        until: Math.min(observed + 30000, builtAt + maxAge),
      };
      return version;
    };
    if (signal) return check();
    if (!this.versionCheck)
      this.versionCheck = check().finally(() => {
        this.versionCheck = undefined;
      });
    return this.versionCheck;
  }
  private exchange(
    command: "INSTREAM" | "VERSIONCOMMANDS",
    body?: Buffer,
    signal?: AbortSignal,
  ): Promise<string> {
    if (this.stopping || signal?.aborted)
      return Promise.reject(new AttachmentScanException("NOT_SCANNED"));
    const endpoint = this.endpoint(),
      timeout = this.timeout();
    return new Promise((resolve, reject) => {
      const socket = createConnection(endpoint);
      this.sockets.add(socket);
      let sentCompleteStream = command !== "INSTREAM";
      let settled = false,
        response = Buffer.alloc(0);
      const finish = (error?: Error, value?: string) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal?.removeEventListener("abort", aborted);
        this.sockets.delete(socket);
        socket.destroy();
        if (error) reject(error);
        else resolve(value!);
      };
      const unavailable = () => finish(new AttachmentScanException("NOT_SCANNED"));
      const aborted = () => unavailable();
      const timer = setTimeout(unavailable, timeout);
      timer.unref();
      signal?.addEventListener("abort", aborted, { once: true });
      socket.once("error", unavailable);
      socket.once("end", unavailable);
      socket.once("close", unavailable);
      socket.on("data", (chunk: Buffer) => {
        if (response.length + chunk.length > 4096) {
          unavailable();
          return;
        }
        response = Buffer.concat([response, chunk]);
        const end = response.indexOf(0);
        if (end >= 0) {
          if (end !== response.length - 1) {
            unavailable();
            return;
          }
          const reply = response.subarray(0, end).toString("utf8");
          if (reply === "stream: OK" && !sentCompleteStream) unavailable();
          else finish(undefined, reply);
        }
      });
      const write = (chunk: Buffer) =>
        new Promise<void>((ok, fail) =>
          socket.write(chunk, (error) => (error ? fail(error) : ok())),
        );
      socket.once(
        "connect",
        () =>
          void (async () => {
            await write(Buffer.from(`z${command}\0`));
            if (command === "INSTREAM") {
              if (!body) throw Error("Missing scan bytes");
              for (let offset = 0; offset < body.length; offset += 65536) {
                if (settled) return;
                const chunk = body.subarray(offset, offset + 65536),
                  size = Buffer.alloc(4);
                size.writeUInt32BE(chunk.length);
                await write(size);
                await write(chunk);
              }
              await write(Buffer.alloc(4));
              sentCompleteStream = true;
            }
          })().catch(unavailable),
      );
    });
  }
  async scan(body: Buffer, signal?: AbortSignal): Promise<"CLEAN"> {
    if (!Buffer.isBuffer(body) || this.activeScans >= this.limit())
      throw new AttachmentScanException("NOT_SCANNED");
    this.activeScans++;
    try {
      await this.verifyVersion(signal);
      const result = await this.exchange("INSTREAM", body, signal);
      if (result === "stream: OK") return "CLEAN";
      if (/^stream: .+ FOUND$/.test(result)) throw new AttachmentScanException("BLOCKED");
      throw new AttachmentScanException("NOT_SCANNED");
    } finally {
      this.activeScans--;
    }
  }
  readiness(): Promise<{ ok: boolean; version?: string }> {
    if (!this.healthCheck)
      this.healthCheck = this.checkReadiness().finally(() => {
        this.healthCheck = undefined;
      });
    return this.healthCheck;
  }
  private async checkReadiness() {
    try {
      const version = await this.verifyVersion();
      // At most one tiny internal probe; business scan capacity remains independent.
      // Busy user scans must not turn a healthy daemon into a false health failure.
      const result = await this.exchange("INSTREAM", Buffer.from("TRIXUS scanner readiness\n"));
      return { ok: result === "stream: OK", version };
    } catch {
      return { ok: false };
    }
  }
  onModuleDestroy() {
    this.stopping = true;
    for (const socket of this.sockets) socket.destroy();
    this.sockets.clear();
  }
}
