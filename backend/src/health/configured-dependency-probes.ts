import Redis from "ioredis";
import { connect } from "node:net";
import { access, open, unlink } from "node:fs/promises";
import { constants } from "node:fs";
import { randomUUID } from "node:crypto";
import { isAbsolute, join } from "node:path";
import type { ServiceReadiness } from "./service-readiness.module";

type Probe = { name: string; kind: "redis" | "clamd" | "http" | "directory"; environment: string };
/** Opt-in prepared process configuration. Optional delivery providers must not be made global prerequisites. */
export function registerConfiguredDependencyProbes(
  readiness: ServiceReadiness,
  env: NodeJS.ProcessEnv,
) {
  if (!env.TRIXUS_READINESS_PROBES) return;
  const probes = JSON.parse(env.TRIXUS_READINESS_PROBES) as Probe[];
  if (!Array.isArray(probes) || probes.length > 16) throw Error("INVALID_DEPENDENCY_PROBE_CONFIG");
  const names = new Set<string>();
  for (const probe of probes) {
    if (
      !probe ||
      Object.keys(probe).sort().join() !== "environment,kind,name" ||
      !/^[a-z][a-z0-9_]{0,31}$/.test(probe.name) ||
      probe.name === "database" ||
      names.has(probe.name) ||
      !["redis", "clamd", "http", "directory"].includes(probe.kind) ||
      !/^(?:REDIS_URL|TRIXUS_[A-Z0-9_]+)$/.test(probe.environment) ||
      !env[probe.environment]
    )
      throw Error("INVALID_DEPENDENCY_PROBE_CONFIG");
    names.add(probe.name);
    const value = env[probe.environment]!;
    if (probe.kind === "directory") {
      if (!isAbsolute(value) || value.length < 2) throw Error("ABSOLUTE_PROBE_DIRECTORY_REQUIRED");
    } else {
      const url = new URL(value);
      if (
        probe.kind === "redis"
          ? !["redis:", "rediss:"].includes(url.protocol)
          : !(
              ["http", "clamd"].includes(probe.kind) &&
              (probe.kind === "http"
                ? ["http:", "https:"].includes(url.protocol)
                : url.protocol === "tcp:")
            )
      )
        throw Error("INVALID_DEPENDENCY_PROBE_TARGET");
      if (probe.kind !== "redis" && (url.username || url.password || url.search || url.hash))
        throw Error("INVALID_DEPENDENCY_PROBE_TARGET");
    }
    readiness.register(probe.name, async () => {
      if (probe.kind === "redis") {
        const redis = new Redis(value, {
          lazyConnect: true,
          enableOfflineQueue: false,
          retryStrategy: () => null,
          maxRetriesPerRequest: 0,
          connectTimeout: 750,
          commandTimeout: 750,
        });
        redis.on("error", () => {});
        try {
          await redis.connect();
          return (await redis.ping()) === "PONG";
        } finally {
          redis.disconnect();
        }
      }
      if (probe.kind === "http") {
        try {
          const response = await fetch(value, {
            signal: AbortSignal.timeout(750),
            redirect: "error",
          });
          await response.body?.cancel();
          return response.status === 200;
        } catch {
          return false;
        }
      }
      if (probe.kind === "directory") {
        const path = join(value, `.trixus-health-${randomUUID()}.tmp`);
        let created = false;
        try {
          await access(value, constants.R_OK | constants.W_OK);
          const file = await open(path, "wx", 0o600);
          created = true;
          await file.close();
          return true;
        } finally {
          if (created) await unlink(path);
        }
      }
      const target = new URL(value);
      return new Promise<boolean>((resolve) => {
        const socket = connect({ host: target.hostname, port: Number(target.port) });
        let text = "";
        let settled = false;
        const deadline = setTimeout(() => finish(false), 750);
        const finish = (result: boolean) => {
          if (settled) return;
          settled = true;
          clearTimeout(deadline);
          socket.destroy();
          resolve(result);
        };
        socket.setTimeout(750, () => finish(false));
        socket.once("error", () => finish(false));
        socket.once("connect", () => socket.write("zVERSIONCOMMANDS\0"));
        socket.on("data", (chunk) => {
          text += chunk.toString();
          if (text.length > 4096) return finish(false);
          if (text.includes("\0") || text.includes("\n"))
            finish(text.includes("ClamAV") && text.includes("INSTREAM"));
        });
        socket.once("end", () => finish(text.includes("ClamAV") && text.includes("INSTREAM")));
      });
    });
  }
}
