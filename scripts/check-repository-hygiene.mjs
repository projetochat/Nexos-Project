import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const directoryMode = process.argv[2] === "--directory";
const repositoryRoot = directoryMode
  ? path.resolve(process.argv[3] ?? ".")
  : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const maximumTrackedBytes = 5 * 1024 * 1024;
const allowedEnvironmentExamples = new Set([
  ".env.example",
  ".env.vps.example",
  "backend/.env.example",
]);
const allowedSqlRoots = ["backend/prisma/migrations/", "supabase/migrations/"];
// Reviewed fixtures/examples with intentional dummy credentials. Any content change invalidates the exception.
const credentialFixtureHashes = new Map([
  // Exact bytes reviewed 26/11/2026: synthetic fixtures plus one external secret-reference name.
  // Any content change invalidates the exception. No credential values are approved.
  [
    "backend/src/auth/token-codec.spec.ts",
    "844159ad977d65e270af0115cd43b8cf41aa26f7934edb6c2760f244f90f33e8",
  ],
  [
    "backend/src/email/transactional-email.service.spec.ts",
    "4e2d6600c5a216a148eb48c5c3401ac0e915de09378ad0aa9a3c828711ee5d7f",
  ],
  [
    "backend/src/health/configured-dependency-probes.spec.ts",
    "66122f2eba776108150f704d06c81f27552f9b0e7bf811e63967f7f0dd4e9e7b",
  ],
  [
    "backend/src/login-metrics/login-metrics.spec.ts",
    "d95bf4dd753a772488bdf8ea307b8b236f600674d2000e3796d4b444ae7bf772",
  ],
  [
    "backend/src/messaging/meta/meta-cloud.oauth.spec.ts",
    "6eda6271f4b2dff28124df574df6cc6f42a4076eaf5d206e287428e81acd3243",
  ],
  [
    "backend/src/messaging/meta/meta-cloud.protocol.spec.ts",
    "46e9db11ed7fc3cc3afdc1f69a9180e0aa1a0e429470b14a07b8217124e4b22a",
  ],
  [
    "backend/src/messaging/meta/meta-connection.service.spec.ts",
    "8454e317191cc3094eeded396fe2dd033024fc731674f817725abe099d5d78de",
  ],
  [
    "backend/src/messaging/meta/meta-oauth-exchange.spec.ts",
    "bd5a10f90bd30b05cc8e34ee85f17ce8af6321ae1f52ea322ffd10bc847c5a51",
  ],
  [
    "backend/src/messaging/meta/meta-webhook.controller.spec.ts",
    "0cc9476db2d8be56739ec9444bec99d2292cb030cf9b4ed7d87927ad29bcf8a4",
  ],
  [
    "backend/src/processing/start-owned-processor.spec.ts",
    "6cc4fbf6e240a373f8911924f8879d4054d90a33affd0d41d05fb81eada71a82",
  ],
  [
    "backend/src/realtime/realtime-bridge-lifecycle.spec.ts",
    "835514188f5149926d875360634411e1b9afa73fdb802fd522ae6afce53ab027",
  ],
  [
    "backend/src/roles/central-delegation.spec.ts",
    "9dd6393583cfd38d78ef4fb957dba910304d326b87820eccdfa80521e83d1130",
  ],
  [
    "backend/src/tasks/task-smtp-test.spec.ts",
    "7b0377ee6a6baccd3c018e6d13ac6c8bd00617969783d7c9479669d0114cb699",
  ],
  [
    "backend/src/telemetry/telemetry-catalog.spec.ts",
    "fda3842cfcd2cb556754a498e6b4026c576139394ebc8df77f8d0aeaca2abe91",
  ],
  [
    "backend/src/tickets/ticket-event.outbox.spec.ts",
    "50a378f9d8da163c7ee60dac1fcf75a70cddb4c757bf1e4bc58c62ac7ecc07ff",
  ],
  [
    "backend/src/users/users-reactivation.spec.ts",
    "9be8d242a06d7345ddc0cfb69ff11b0dbfb6bfb31953bf407fa8fa8377046c0a",
  ],
  [
    "scripts/architecture/prepare-modular-operation.mjs",
    "952891412fb946def67e7ef39055b24cc7182c5a54da659617cfc5c4e02a2776",
  ],
  [
    "scripts/architecture/public-runtime-contract.test.mjs",
    "d5167113c79ab379c73bb2f4f4e85b8a82a954c57929a9a20615587f169faf24",
  ],
  [
    "scripts/architecture/runtime-launcher.test.mjs",
    "01b979b2af036ddda23fbcebc80262a26498659b17dcc3024662499fe8d582f7",
  ],
  [
    "scripts/architecture/service-runtime-contract.test.mjs",
    "e21e9473c7ed5b5bb145c4f288b3bc10b6a98c9da3e1878848111ec008bb40ae",
  ],
  [
    "scripts/source-package-hygiene.test.mjs",
    "0fbb708408d188c1220445bae779f7be5f6827979905c5009a73ee33c4291dba",
  ],
  [
    "src/lib/media-session-race.test.ts",
    "1859011b50e6b5f717e3177e34b04dd906c3e2f1e6e986b86a16c3ce941acd7f",
  ],
  [
    "src/lib/session-authentication-race.test.ts",
    "52e4b5750b09d3e05f0fcca854143642f4996e272aacf4cbe2f94e73b8c711c2",
  ],
  [
    "src/lib/session-context-coordinator.test.ts",
    "5d5e07b5bdb718fb2a294e137703786c748341ad9aecedd8bc82d6eb3d8017f4",
  ],
  [
    "src/lib/session-refresh-race.test.ts",
    "9cf8976e65c3cc2610d8ac29976ab160c4ddbac6a396e43703956bc2ac0144c8",
  ],
  [
    "src/lib/unified-session-runtime.test.ts",
    "20d01eb29b34e1f89182eb8cd6888ccd57338be44cdd6a1750497e5be93a6657",
  ],
  [
    "src/modules/chat/history-operational-session.test.tsx",
    "b8c8c94bb8dc5d26c07a77e0af5251cf1bfb4eca82c72ad0a9dc079845bba614",
  ],
  [".env.example", "4828d15dd22d18ec5e5444c7edb0f8c2171a8dbafbd5ffaf56dfeecf07a45f2d"],
  [".env.vps.example", "70ba3fd51d575e324888f9be96b6f943db3d09d09f5fd3c61451432afeae46c0"],
  ["backend/.env.example", "5b227d84ebf13a3c1a7c2de30bf95e9fdb64a15eac36d22a49e49766fc4e31a0"],
  [
    "backend/prisma/test-fixtures.ts",
    "13afb792a52f12543ad56a53dc75d037df9d8b0ec1d161fbe9e0f0e8b58f32c4",
  ],
  [
    "backend/src/auth/auth-session.spec.ts",
    "025d9cceedb57a33f95aaa66b6e5cf2ff6dcc8f2bdc6bd6163129705a7d79e81",
  ],
  [
    "backend/src/auth/auth.service.spec.ts",
    "80af46d03b30edd735b2a9d98bcde2ce65965ebb5e4755c84451ed5d2e07daac",
  ],
  [
    "backend/src/config/environment.spec.ts",
    "616330766e345211a7d00e0e8cc84a8f8594a6b7a1b94d9ec41cffc0db5d5ad3",
  ],
  [
    "backend/src/homologation/reset-safety.spec.ts",
    "f810de0d1664b3b9af14695bbdf25a45c6a525e1cbf5cc21b8ab883f07259a7e",
  ],
  [
    "backend/src/messaging/evolution/evolution-webhook.translator.spec.ts",
    "7b5398bc40f837557a966d82c404d6a5539e66f47b29ede8a50e0273fa1c4de6",
  ],
  [
    "backend/src/messaging/evolution/evolution-webhook.controller.spec.ts",
    "f42fc1c5d33e9a55fc6d25807c743bc31962ee35df6bf03791e9c02034a8d690",
  ],
  [
    "backend/src/messaging/evolution/evolution.client.spec.ts",
    "032c7934ddf17ec011052ffecdb54bc342763a416f77bcde37269999b77d5cab",
  ],
  [
    "backend/src/messaging/evolution/evolution.config.spec.ts",
    "5a1065e8ebd99db75ea0ae86d7483955813c351657e64e38f59e2d71621d7bff",
  ],
  [
    "backend/src/messaging/media/remote-media-downloader.spec.ts",
    "1828bcaf34c24502a549831a09bab7593c8b8d5a3c5784bb0394e7e797ef114a",
  ],
  [
    "backend/src/messaging/messaging-connections.service.spec.ts",
    "59d3000a6d4e86ba70b80a61a53ef8bdc976428f98dd6aa3ac7ab2d825f8a3ad",
  ],
  [
    "backend/src/prisma/platform-admin-seed.spec.ts",
    "e15554ebc3373dd7e6aa35935a202228f4bae37805459bac13e25ac12e2c9997",
  ],
  [
    "backend/src/prisma/prisma.service.spec.ts",
    "60be4d290b9d3bd96b9c2f92340648ee05d64981fa9dbb9037479d6f36aa842d",
  ],
  [
    "backend/test/app.e2e-spec.ts",
    "97fa7896f8a44ba832eea06b2bacf6d61e616bdd256e9eb13daa595c4974a510",
  ],
  [
    "src/lib/trixus-api.test.ts",
    "1911db15a7d80867ed86465521c91ce326937d7077cab879c28e00e8ef81acf3",
  ],
  [
    "backend/src/platform/platform.service.spec.ts",
    "58eb185192936173345f36f49b3749703edcd0bd4b557959575b4d8674c0e1c0",
  ],
  [
    "backend/src/users/administrator-credentials.spec.ts",
    "67bca792f2c61a9062cd81b7fe8f5127fba13429284be7ee41b5a4f13aec6a77",
  ],
  ["docker-compose.yml", "b3d1b3543f7d9fa1dafb1532931545618e73a65f0da3e022ddbb358de35eac1d"],
  ["docs/DATABASE.md", "75c2e773b07153b32f44faef2539fc25399b747d720f0e1d49d2f886cee7e5bb"],
  ["docs/DEPLOY.md", "e4beba8f0e9f5c4c2cf08601c6498b97490c8114d5195a3ddfe212dec33de171"],
  ["docs/README.md", "80ac543c48e1f64ca0bab45114240f64687ff3fe3d8753582623b260498badb3"],
  [
    "scripts/production/test_preflight.py",
    "c609ee5b45f0fad64441dca3349165458383c4c8078e4fd385863ed3a1d01119",
  ],
  [
    "scripts/production/install.sh",
    "7a290c786aa9c8dca63fdea55f0223393d373044b406a7a53e1fbe2b725eeb01",
  ],
  ["scripts/verify.mjs", "a9948e53edc40799056397be8ee0ec259baac6bc317bdda53431b4373f9c52d7"],
  [
    "sprints/rc-sprint-15-2/hotfix-outbound-worker/RELATORIO.md",
    "107325f260e4bf882e8368af0cefb295191bfd30399091482e0a7453ccbc9ea1",
  ],
  [
    "sprints/sprint-02/RELATORIO.md",
    "98cae692790cf136b05e59858059f030139c8cd67116c6a0fc15efaf07da1c6a",
  ],
  [
    "sprints/sprint-08.01/RELATORIO.md",
    "4548c2f70f08a5c3b29c0c42003cda3874df65adf6031885e6b2863a33a58ad6",
  ],
  [
    "sprints/sprint-08.02/RELATORIO.md",
    "80d085dfb2f2c16d6cbd11e7a2796653015d0208b0caff5e824b3cf5bd5ce453",
  ],
  [
    "sprints/sprint-13/RELATORIO.md",
    "3b101e5d8834c89bdbdce092c2bc10658c46f1401fef44984699246e11c6fa84",
  ],
]);
const generatedDirectoryPattern =
  /(^|\/)(\.output|dist|dist-ssr|coverage|build|logs|tmp|\.tmp|\.nyc_output)(\/|$)/;
const forbiddenOperationalPaths = new Map([
  ["trixus-storage/", "dados operacionais locais"],
  [
    "docs/TRIXUS_MANUAL_DE_ESTUDOS_E_CONHECIMENTO_2026-10-13.docx",
    "documento local fora do escopo da release",
  ],
]);
const dumpPattern = /\.(dump|bak|backup|sqlite(?:3)?|db|sql\.gz)$/i;
const credentialPatterns = [
  { label: "chave privada PEM", pattern: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
  { label: "token AWS", pattern: /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/ },
  { label: "token GitHub", pattern: /\b(?:ghp|github_pat)_[A-Za-z0-9_]{20,}\b/ },
  { label: "chave OpenAI", pattern: /\bsk-[A-Za-z0-9_-]{20,}\b/ },
  { label: "token Slack", pattern: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/ },
];
const literalCredentialPattern =
  /\b[A-Za-z0-9_]*(?:password|passwd|secret|api[_-]?key|access[_-]?token|private[_-]?key)\b\s*[:=]\s*(?:"([^"\r\n]{12,})"|'([^'\r\n]{12,})')/gi;
const unquotedEnvironmentCredentialPattern =
  /\b[A-Z0-9_]*(?:PASSWORD|PASSWD|SECRET|API_KEY|ACCESS_TOKEN|PRIVATE_KEY)\b\s*[:=]\s*([A-Za-z0-9_!@%^&*+=:/?-]{12,})/g;
const credentialUrlPattern = /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:]+:([^\s/@]+)@/gi;
const documentedPlaceholderPattern =
  /^(?:change-?me|example(?:-value)?|placeholder(?:-value)?|dummy(?:-value)?|fake(?:-value)?|mock(?:-value)?|invalid(?:-value)?|ci-only(?:-password)?)$/i;

function gitOutput(argumentsList, encoding = "utf8") {
  return execFileSync("git", argumentsList, {
    cwd: repositoryRoot,
    encoding,
    maxBuffer: 64 * 1024 * 1024,
  });
}

function listFiles(mode) {
  if (mode === "directory") {
    for (let current = repositoryRoot; ; current = path.dirname(current)) {
      if (lstatSync(current).isSymbolicLink()) throw new Error("Package path contains a symlink.");
      if (current === path.dirname(current)) break;
    }
    const files = [];
    function visit(folder) {
      for (const entry of readdirSync(folder, { withFileTypes: true })) {
        const file = path.join(folder, entry.name);
        const info = lstatSync(file);
        if (info.isSymbolicLink() || (!info.isDirectory() && !info.isFile()))
          throw new Error("Package contains a link or non-regular entry.");
        if (info.isDirectory()) visit(file);
        else files.push(path.relative(repositoryRoot, file).split(path.sep).join("/"));
      }
    }
    visit(repositoryRoot);
    return files.sort();
  }
  const output =
    mode === "staged"
      ? gitOutput(["diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z"])
      : gitOutput(["ls-files", "-z"]);
  return output
    .split("\0")
    .filter(Boolean)
    .map((name) => name.replaceAll("\\", "/"));
}

function stagedContent(filePath) {
  return gitOutput(["show", `:${filePath}`], null);
}

function workingTreeContent(filePath) {
  return readFileSync(path.join(repositoryRoot, filePath));
}

function contentSize(mode, filePath) {
  if (mode === "staged") {
    const value = Number.parseInt(gitOutput(["cat-file", "-s", `:${filePath}`]).trim(), 10);
    if (!Number.isSafeInteger(value) || value < 0) throw new Error(`Tamanho invalido: ${filePath}`);
    return value;
  }
  return statSync(path.join(repositoryRoot, filePath)).size;
}

function isProbablyText(buffer) {
  if (!buffer || buffer.length === 0) return true;
  const sample = buffer.subarray(0, Math.min(buffer.length, 8_192));
  return !sample.includes(0);
}

function isForbiddenEnvironmentPath(filePath) {
  const name = path.posix.basename(filePath);
  return (name === ".env" || name.startsWith(".env.")) && !allowedEnvironmentExamples.has(filePath);
}

function isForbiddenSql(filePath) {
  return (
    filePath.toLowerCase().endsWith(".sql") &&
    !allowedSqlRoots.some((root) => filePath.startsWith(root))
  );
}

function containsUndocumentedCredential(text, pattern) {
  pattern.lastIndex = 0;
  for (const match of text.matchAll(pattern)) {
    const value = match.slice(1).find((candidate) => candidate !== undefined);
    if (!documentedPlaceholderPattern.test(value)) return true;
  }
  return false;
}

function matchesKnownCredentialFixture(filePath, content) {
  const expectedHash = credentialFixtureHashes.get(filePath);
  if (!expectedHash) return false;
  const normalizedContent = content.toString("utf8").replaceAll("\r\n", "\n");
  return createHash("sha256").update(normalizedContent).digest("hex") === expectedHash;
}

const modeArgument = process.argv[2] ?? "--staged";
if (
  !new Set(["--staged", "--tracked", "--directory"]).has(modeArgument) ||
  (directoryMode ? process.argv.length !== 4 : process.argv.length > 3)
) {
  console.error(
    "Uso: node scripts/check-repository-hygiene.mjs [--staged|--tracked|--directory <pasta>]",
  );
  process.exit(2);
}
const mode = modeArgument.slice(2);
const violations = [];
for (const filePath of listFiles(mode)) {
  const lowerPath = filePath.toLowerCase();
  for (const [forbiddenPath, reason] of forbiddenOperationalPaths) {
    if (filePath === forbiddenPath || filePath.startsWith(forbiddenPath)) {
      violations.push([filePath, reason]);
    }
  }
  if (lowerPath.endsWith(".log")) violations.push([filePath, "arquivo de log"]);
  if (generatedDirectoryPattern.test(filePath)) violations.push([filePath, "artefato gerado"]);
  if (isForbiddenEnvironmentPath(filePath)) violations.push([filePath, "arquivo de ambiente"]);
  if (dumpPattern.test(lowerPath) || isForbiddenSql(filePath))
    violations.push([filePath, "dump ou banco local"]);

  const size = contentSize(mode, filePath);
  if (size > maximumTrackedBytes) {
    violations.push([filePath, `arquivo maior que ${maximumTrackedBytes} bytes`]);
    continue;
  }
  const content = mode === "staged" ? stagedContent(filePath) : workingTreeContent(filePath);
  if (content.length !== size) throw new Error(`Leitura incompleta: ${filePath}`);
  if (!isProbablyText(content)) continue;
  if (matchesKnownCredentialFixture(filePath, content)) continue;
  const text = content.toString("utf8");
  for (const rule of credentialPatterns) {
    if (rule.pattern.test(text)) violations.push([filePath, rule.label]);
  }
  if (containsUndocumentedCredential(text, literalCredentialPattern)) {
    violations.push([filePath, "credencial literal"]);
  }
  if (containsUndocumentedCredential(text, unquotedEnvironmentCredentialPattern)) {
    violations.push([filePath, "credencial de ambiente nao cotada"]);
  }
  if (containsUndocumentedCredential(text, credentialUrlPattern)) {
    violations.push([filePath, "URL com credencial"]);
  }
}

const uniqueViolations = [
  ...new Map(
    violations.map(([filePath, reason]) => [`${filePath}\0${reason}`, [filePath, reason]]),
  ).values(),
];
if (uniqueViolations.length > 0) {
  console.error("Verificacao de higiene recusou os seguintes arquivos:");
  for (const [filePath, reason] of uniqueViolations) console.error(`- ${filePath}: ${reason}`);
  console.error("Nenhum valor potencialmente sensivel foi exibido.");
  process.exit(1);
}
console.log(
  `Verificacao de higiene aprovada: ${listFiles(mode).length} arquivo(s) ${mode === "directory" ? "do pacote" : mode === "staged" ? "staged" : "rastreados"}.`,
);
