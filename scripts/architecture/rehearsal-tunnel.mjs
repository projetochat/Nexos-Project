import { createServer } from "node:net";
import { spawn, execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, lstatSync, realpathSync } from "node:fs";
import { resolve, sep } from "node:path";

// Carries browser traffic into an owned network:none namespace over Docker exec stdin/stdout.
// It does not publish database ports, attach networks, mount source or enable container egress.
const [input, targetText, output, listenText] = process.argv.slice(2);
const root = resolve(".task-backups");
for (const file of [input, output]) {
  if (!file || !resolve(file).startsWith(root + sep))
    throw Error("PRIVATE_REHEARSAL_PATH_REQUIRED");
}
if (lstatSync(input).isSymbolicLink() || !realpathSync(input).startsWith(root + sep))
  throw Error("REHEARSAL_STATE_LINK_REFUSED");
const state = JSON.parse(readFileSync(input, "utf8"));
const port = Number(targetText);
const listenPort = listenText === undefined ? 0 : Number(listenText);
if (
  !Number.isInteger(listenPort) ||
  (listenText !== undefined && (listenPort < 1024 || listenPort > 65535))
)
  throw Error("INVALID_EXPLICIT_LOOPBACK_PORT");
if (!Number.isInteger(port) || port < 1024 || port > 65535)
  throw Error("EXPLICIT_LOCAL_PORT_REQUIRED");
if (
  !/^trixus-architecture-proof-[a-f0-9]{8}$/.test(state.container) ||
  state.runner !== state.container + "-runner" ||
  !/^[a-f0-9]{48}$/.test(state.resourceToken ?? "")
)
  throw Error("OWNED_DISPOSABLE_STATE_REQUIRED");
const docker = (...args) =>
  execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const context = JSON.parse(docker("context", "inspect", docker("context", "show").trim()))[0];
if (
  !context.Endpoints.docker.Host.startsWith("unix://") ||
  (process.env.DOCKER_HOST && !process.env.DOCKER_HOST.startsWith("unix://"))
)
  throw Error("LOCAL_DOCKER_REQUIRED");
const owner = JSON.parse(docker("inspect", state.container))[0];
if (
  state.presentationContainer !== undefined &&
  state.presentationContainer !== state.container + "-presentation"
)
  throw Error("OWNED_PRESENTATION_NAME_REQUIRED");
const runner = JSON.parse(docker("inspect", state.presentationContainer ?? state.runner))[0];
if (
  state.presentationContainer &&
  runner.Config.Labels?.["io.trixus.rehearsal-role"] !== "presentation"
)
  throw Error("OWNED_PRESENTATION_LABEL_REQUIRED");
for (const info of [owner, runner]) {
  if (
    !info.State.Running ||
    info.Config.Labels?.["io.trixus.purpose"] !== "architecture-disposable" ||
    info.HostConfig.Binds?.length ||
    Object.keys(info.HostConfig.PortBindings ?? {}).length
  )
    throw Error("OWNED_RUNNING_UNPUBLISHED_CONTAINER_REQUIRED");
}
if (
  owner.HostConfig.NetworkMode !== "none" ||
  !["container:" + state.container, "container:" + owner.Id].includes(runner.HostConfig.NetworkMode)
)
  throw Error("NETWORK_NONE_SHARED_NAMESPACE_REQUIRED");
const sockets = new Set(),
  children = new Set();
let stopping = false;
const server = createServer({ allowHalfOpen: true }, (socket) => {
  if (stopping || sockets.size >= 32) return socket.destroy();
  sockets.add(socket);
  const code = `const s=require('node:net').connect(${port},'127.0.0.1');s.on('error',()=>process.exit(1));process.stdin.on('error',()=>process.exit(1));process.stdout.on('error',()=>process.exit(1));process.stdin.pipe(s);s.pipe(process.stdout);s.on('end',()=>process.stdout.end());s.on('close',()=>process.exit(0));`;
  const child = spawn("docker", ["exec", "-i", runner.Id, "node", "-e", code], {
    stdio: ["pipe", "pipe", "ignore"],
  });
  children.add(child);
  socket.setTimeout(120000, () => socket.destroy());
  child.on("error", () => socket.destroy());
  child.stdin.on("error", () => socket.destroy());
  child.stdout.on("error", () => socket.destroy());
  socket.on("error", () => child.kill("SIGTERM"));
  socket.on("close", () => {
    sockets.delete(socket);
    child.kill("SIGTERM");
  });
  child.on("exit", () => {
    children.delete(child);
    socket.end();
  });
  socket.pipe(child.stdin);
  child.stdout.pipe(socket);
});
server.listen(listenPort, "127.0.0.1", () => {
  const result = {
    schemaVersion: 1,
    origin: "http://127.0.0.1:" + server.address().port,
    processId: process.pid,
    targetPort: port,
    runnerId: runner.Id,
    ownerId: owner.Id,
    networkNone: true,
    loopbackOnly: true,
    scope: "Disposable manual browser transport; not a performance baseline or deployment",
  };
  writeFileSync(output, JSON.stringify(result, null, 2) + "\n", { mode: 0o600, flag: "wx" });
  process.stdout.write(
    JSON.stringify({ ready: true, origin: result.origin, networkNone: true }) + "\n",
  );
});
function stop() {
  if (stopping) return;
  stopping = true;
  server.close();
  for (const socket of sockets) socket.destroy();
  for (const child of children) child.kill("SIGTERM");
}
process.once("SIGTERM", stop);
process.once("SIGINT", stop);
