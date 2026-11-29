import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import ts from "typescript";

const root = resolve(fileURLToPath(new URL("../", import.meta.url)));
const target = "backend/src/platform/table-dictionary.catalog.ts";
const sources = new Map();
const read = (path) => {
  const text = readFileSync(resolve(root, path), "utf8");
  sources.set(path, createHash("sha256").update(text).digest("hex"));
  return text;
};
const unquote = (text) => text?.replace(/^"|"$/g, "") ?? null;
const list = (text) =>
  (text ?? "")
    .split(",")
    .map((x) => x.trim().replaceAll('"', ""))
    .filter(Boolean);
export function splitTop(text, delimiter = ",") {
  let depth = 0,
    quoted = false,
    escaped = false,
    start = 0;
  const result = [];
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (c === "\\" && quoted) {
      escaped = true;
      continue;
    }
    if (c === '"' || c === "'") {
      if (!quoted) quoted = c;
      else if (quoted === c) quoted = false;
      continue;
    }
    if (quoted) continue;
    if ("([{".includes(c)) depth++;
    if (")]}".includes(c)) depth--;
    if (c === delimiter && depth === 0) {
      result.push(text.slice(start, i).trim());
      start = i + 1;
    }
  }
  result.push(text.slice(start).trim());
  return result.filter(Boolean);
}
function attribute(text, name) {
  const start = text.indexOf(name + "(");
  if (start < 0) return null;
  let depth = 1,
    quoted = false,
    escaped = false;
  for (let i = start + name.length + 1; i < text.length; i++) {
    const c = text[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (c === "\\" && quoted) {
      escaped = true;
      continue;
    }
    if (c === '"') quoted = !quoted;
    if (quoted) continue;
    if (c === "(") depth++;
    if (c === ")" && !--depth) return text.slice(start + name.length + 1, i);
  }
  throw Error("Unclosed schema attribute: " + name);
}
const sensitive = /password|secret|token|credential|privatekey|apikey|encryptionkey/i;
export function parsePrisma(text) {
  const names = new Set([...text.matchAll(/^model\s+(\w+)\s*\{/gm)].map((m) => m[1]));
  const enums = Object.fromEntries(
    [...text.matchAll(/^enum\s+(\w+)\s*\{([\s\S]*?)^\}/gm)].map((m) => [
      m[1],
      m[2]
        .split("\n")
        .map((x) => x.trim())
        .filter((x) => x && !x.startsWith("//") && !x.startsWith("@@"))
        .map((x) => x.split(/\s/)[0]),
    ]),
  );
  const tables = [];
  for (const m of text.matchAll(/^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm)) {
    const model = m[1],
      body = m[2],
      fields = [],
      indexes = [];
    let docs = [];
    for (const raw of body.split("\n")) {
      const line = raw.trim();
      if (!line) continue;
      if (line.startsWith("///")) {
        docs.push(line.slice(3).trim());
        continue;
      }
      if (line.startsWith("//")) continue;
      if (line.startsWith("@@")) {
        if (/^@@(?:id|index|unique)/.test(line)) indexes.push(line);
        continue;
      }
      const field = /^(\w+)\s+(\w+)(\[\]|\?)?\s*(.*)$/.exec(line);
      if (!field) throw Error("Unsupported Prisma field " + model + ": " + line);
      const [, name, type, modifier, attrs] = field;
      const relationArgs = attribute(attrs, "@relation");
      const relational = names.has(type);
      if (
        !relational &&
        !enums[type] &&
        ![
          "String",
          "Int",
          "BigInt",
          "Float",
          "Decimal",
          "Boolean",
          "DateTime",
          "Json",
          "Bytes",
        ].includes(type)
      )
        throw Error("Unsupported Prisma type " + model + "." + name + ": " + type);
      const description =
        docs.join(" ") ||
        (relational
          ? `Relacionamento com ${type}; não é coluna física.`
          : `${sensitive.test(name) ? "Metadado de campo protegido; conteúdo nunca incluído." : ({ id: "Identificador interno do registro.", tenantId: "Identificador da tenant usado no isolamento dos dados.", createdAt: "Data e hora de criação do registro.", updatedAt: "Data e hora da última atualização do registro.", archivedAt: "Data e hora do arquivamento lógico; nulo indica não arquivado.", name: "Nome de apresentação do registro.", status: "Situação do registro conforme o tipo enumerado declarado." }[name] ?? `Campo ${name} do modelo ${model}; sua regra física está descrita pelo tipo e pelos vínculos.`)}`);
      docs = [];
      const entry = {
        name,
        column: relational ? null : (unquote(attribute(attrs, "@map")) ?? name),
        type,
        required: modifier !== "?",
        list: modifier === "[]",
        id: /(?:^|\s)@id(?:\s|$|\()/.test(attrs),
        unique: /(?:^|\s)@unique(?:\s|$|\()/.test(attrs),
        default: sensitive.test(name) ? null : attribute(attrs, "@default"),
        description,
        kind: relational ? "relation" : "column",
      };
      if (enums[type]) entry.enumValues = enums[type];
      if (sensitive.test(name)) entry.sensitive = true;
      if (relational) {
        entry.relation = {
          model: type,
          fields: list(/fields\s*:\s*\[([^\]]*)\]/.exec(relationArgs ?? "")?.[1]),
          references: list(/references\s*:\s*\[([^\]]*)\]/.exec(relationArgs ?? "")?.[1]),
        };
        const del = /onDelete\s*:\s*(\w+)/.exec(relationArgs ?? "")?.[1];
        if (del) entry.relation.onDelete = del;
      }
      fields.push(entry);
    }
    tables.push({
      model,
      name: unquote(attribute(body, "@@map")) ?? model,
      schema: unquote(attribute(body, "@@schema")) ?? "public",
      description: `Modelo ${model} declarado no schema Prisma.`,
      technical: false,
      screenStatus: "unmapped",
      screens: [],
      fields,
      indexes,
      source: "backend/prisma/schema.prisma",
    });
  }
  if (tables.length !== names.size) throw Error("Prisma model coverage mismatch");
  for (const table of tables)
    for (const relation of table.fields.filter((f) => f.relation?.fields.length))
      for (let i = 0; i < relation.relation.fields.length; i++) {
        const field = table.fields.find((f) => f.name === relation.relation.fields[i]);
        if (!field) throw Error("Missing FK field");
        (field.foreignKeys ??= []).push({
          model: relation.relation.model,
          field: relation.relation.references[i],
          relation: relation.name,
        });
      }
  return tables;
}
// Explicit screen associations are reviewed separately from physical schema parsing.
// A technical table never gains a fictitious route through a name heuristic.
const screenGroups = [
  [
    ["Customer", "CustomerBranch", "CustomerDepartment"],
    [
      "cadastros_.clientes.tsx",
      "chamados_.clientes.tsx",
      "assinaturas_.clientes.tsx",
      "telemetria_.clientes.tsx",
    ],
  ],
  [
    ["Contact", "ContactDepartment", "ContactProfile", "ContactTag", "ContactMessagingPreference"],
    ["cadastros_.contatos.tsx"],
  ],
  [
    ["ContactCustomField", "ContactCustomFieldValue", "CustomerCustomFieldValue"],
    ["configuracoes.empresas-campos-adicionais.tsx"],
  ],
  [["TenantMembership", "User", "UserInvitation"], ["cadastros_.atendentes.tsx"]],
  [["Department", "DepartmentMembership"], ["cadastros_.departamentos.tsx"]],
  [["MembershipChatDepartmentPreference"], ["perfil.tsx"]],
  [["Role", "Permission", "RolePermission"], ["cadastros_.perfis-acesso.tsx"]],
  [["Tag"], ["cadastros_.etiquetas.tsx"]],
  [["QuickReply"], ["cadastros_.mensagens-rapidas.tsx"]],
  [
    ["Conversation", "Message", "ConversationParticipant", "MessageReaction", "Lead"],
    [
      "chat.index.tsx",
      "chat.historico-conversas.index.tsx",
      "chat.historico-conversas.$conversationId.tsx",
    ],
  ],
  [["MessagingConnection", "MessagingHistoryImport"], ["cadastros_.instancias.tsx"]],
  [
    ["Ticket", "TicketComment", "TicketApproval", "TicketHistory", "TicketAttachment"],
    ["chamados.tsx"],
  ],
  [["Campaign", "CampaignAttachment", "CampaignRecipient"], ["chat.campanhas.tsx"]],
  [["Schedule"], ["chat.agendamentos.tsx"]],
  [["AutomationRule"], ["cadastros_.automacoes.tsx"]],
  [["Tenant", "TenantUsageSnapshot"], ["assinaturas_.tenants.tsx"]],
  [["CatalogProduct", "CatalogProductItem"], ["cadastros_.assinaturas-produtos.tsx"]],
  [["TenantSubscription", "SubscriptionHistory", "SubscriptionRevision"], ["assinaturas.tsx"]],
  [["Invoice", "InvoiceCounter"], ["assinaturas_.financeiro.tsx"]],
  [
    ["TenantRegistrationCaseSettings", "TenantProtocolConfiguration"],
    ["configuracoes.controle-numeracao-chat.tsx", "configuracoes.controle-numeracao-chamados.tsx"],
  ],
  [["TenantMenuConfiguration"], ["configuracoes.empresas-menu.tsx"]],
  [["TenantChatFilterConfiguration"], ["configuracoes.filtros-chat.tsx"]],
  [["TenantDashboardConfiguration"], ["dashboard-chat.tsx"]],
  [["TicketDashboardConfiguration"], ["dashboard-chamados.tsx"]],
  [["SubscriptionDashboardConfiguration"], ["dashboard-assinaturas.tsx"]],
  [["Plan", "PlanVersion"], ["assinaturas_.planos.tsx"]],
  [["CommercialProduct"], ["cadastros_.assinaturas-produtos.tsx"]],
  [["CommercialPlan", "CommercialPlanVersion"], ["cadastros_.assinaturas-planos.tsx"]],
  [
    ["CommercialContract", "CommercialContractHistory", "CustomerCommercialProfile"],
    ["cadastros_.assinaturas-contratos.tsx"],
  ],
  [
    ["CommercialInvoice", "CommercialInvoiceHistory", "CommercialInvoiceCounter"],
    ["cadastros_.assinaturas-faturas.tsx"],
  ],
  [["AiConnection", "AiAgent", "AiAgentUsage", "AiExecution"], ["cadastros_.agentes-ia.tsx"]],
  [["Country", "AdministrativeDivision", "City"], ["cadastros_.clientes.tsx"]],
  [["CustomerPortalAccess"], ["chamados_.clientes.tsx"]],
];
const indirect = new Set([
  "CommercialPlanVersion",
  "CommercialContractHistory",
  "CommercialInvoiceHistory",
  "CommercialInvoiceCounter",
  "CustomerCommercialProfile",
  "AiAgentUsage",
  "AiExecution",
  "Country",
  "AdministrativeDivision",
  "City",
  "CustomerPortalAccess",
  "CustomerBranch",
  "CustomerDepartment",
  "ContactDepartment",
  "ContactProfile",
  "ContactTag",
  "ContactMessagingPreference",
  "ContactCustomFieldValue",
  "CustomerCustomFieldValue",
  "User",
  "UserInvitation",
  "MembershipChatDepartmentPreference",
  "DepartmentMembership",
  "Permission",
  "RolePermission",
  "Message",
  "ConversationParticipant",
  "MessageReaction",
  "Lead",
  "MessagingHistoryImport",
  "TicketComment",
  "TicketApproval",
  "TicketHistory",
  "TicketAttachment",
  "CampaignAttachment",
  "CampaignRecipient",
  "TenantUsageSnapshot",
  "CatalogProductItem",
  "PlanVersion",
  "SubscriptionHistory",
  "SubscriptionRevision",
  "InvoiceCounter",
  "TenantRegistrationCaseSettings",
]);
function screen(file) {
  const source = "src/routes/" + file;
  const text = read(source);
  const route = /createFileRoute\(\s*["']([^"']+)["']/.exec(text)?.[1];
  if (!route) throw Error("Route declaration required: " + source);
  if (/beforeLoad\s*:/.test(text) && /throw redirect/.test(text))
    throw Error("Redirect is not a screen: " + source);
  return { route: route.replace(/_(?=\/|$)/g, ""), source };
}
function associate(tables) {
  const models = new Map(tables.map((t) => [t.model, t]));
  for (const [names, files] of screenGroups) {
    const screens = files.map(screen);
    for (const name of names) {
      const table = models.get(name);
      if (!table) throw Error("Unknown model mapping " + name);
      table.screens = screens.map((s) => ({
        ...s,
        kind: indirect.has(name) ? "indirect" : "direct",
      }));
      table.screenStatus = indirect.has(name) ? "indirect" : "direct";
    }
  }
  const technical =
    /^(AuthSession|PasswordResetToken|ImpersonationSession|PlatformAuditLog|OutboxEvent|Processor|ReleaseExecutionGuard|LoginMetric|ProtocolSequenceCounter|ConversationProtocolCounter|TicketProtocolCounter|LocationCatalogVersion|ProductConnectionAccess|ProductMembershipAccess|AiAgentUsage|AiExecution|TaskDelivery|TaskHistory|CommercialOperation|CommercialAudit)/;
  for (const table of tables) {
    table.technical = technical.test(table.model);
    if (!table.screens.length) {
      table.screenStatus = table.technical ? "technical" : "unmapped";
      table.description += table.technical
        ? " Tabela técnica sem tela própria; relações listadas descrevem seu uso indireto."
        : " Sem tela própria comprovada neste inventário; verificar relacionamentos para uso indireto.";
    }
  }
}
function sqlColumn(segment, table) {
  const m = /^(\w+)\s+(text|jsonb|integer|bytea|timestamp(?:tz)?|boolean)\b([\s\S]*)$/i.exec(
    segment,
  );
  if (!m) return null;
  const [, name, type, attrs] = m;
  const field = {
    name,
    column: name,
    type,
    required: /NOT NULL|PRIMARY KEY/i.test(attrs),
    list: false,
    id: /PRIMARY KEY/i.test(attrs),
    unique: /UNIQUE/i.test(attrs),
    default: null,
    description: `Coluna física ${name} de ${table}.`,
    kind: "column",
  };
  const fk = /REFERENCES\s+([\w.]+)\s*\(([^)]+)\)/i.exec(attrs);
  if (fk) field.foreignKeys = [{ table: fk[1], field: unquote(fk[2]), relation: "SQL REFERENCES" }];
  return field;
}
function telemetryTables(migrations) {
  const tables = [];
  for (const [path, text] of migrations) {
    for (const m of text.matchAll(/CREATE TABLE trixus_telemetry\.(\w+)\s*\(([\s\S]*?)\);/g)) {
      const name = m[1],
        segments = splitTop(m[2]);
      const fields = segments.map((x) => sqlColumn(x, name)).filter(Boolean);
      const table = {
        model: "Telemetry_" + name,
        name,
        schema: "trixus_telemetry",
        description:
          "Tabela física de Telemetria; atributos do documento JSON são indicados separadamente.",
        technical: ["events", "history", "configuration_history"].includes(name),
        screenStatus: "unmapped",
        screens: [],
        fields,
        indexes: [],
        source: path,
      };
      for (const segment of segments) {
        const pk = /^PRIMARY KEY\s*\(([^)]+)\)/i.exec(segment);
        if (pk)
          for (const field of fields.filter((f) => list(pk[1]).includes(f.name))) field.id = true;
        const fk = /^FOREIGN KEY\s*\(([^)]+)\)\s+REFERENCES\s+([\w.]+)\s*\(([^)]+)\)/i.exec(
          segment,
        );
        if (fk)
          list(fk[1]).forEach((col, i) => {
            const field = fields.find((f) => f.name === col);
            if (field)
              (field.foreignKeys ??= []).push({
                table: fk[2],
                field: list(fk[3])[i],
                relation: "SQL FOREIGN KEY",
              });
          });
      }
      tables.push(table);
    }
    for (const m of text.matchAll(
      /ALTER TABLE trixus_telemetry\.(\w+) ADD COLUMN (\w+\s+\w+[^;]*);/g,
    )) {
      const table = tables.find((t) => t.name === m[1]);
      if (!table) throw Error("Unknown telemetry ALTER");
      table.fields.push(sqlColumn(m[2], table.name));
    }
    for (const m of text.matchAll(
      /ALTER TABLE trixus_telemetry\.(\w+) ALTER COLUMN (\w+) (SET|DROP) NOT NULL/g,
    )) {
      const field = tables.find((t) => t.name === m[1])?.fields.find((f) => f.name === m[2]);
      if (!field) throw Error("Unknown nullable alteration");
      field.required = m[3] === "SET";
    }
    for (const m of text.matchAll(
      /ALTER TABLE trixus_telemetry\.(\w+) ADD PRIMARY KEY\(([^)]+)\)/g,
    )) {
      const table = tables.find((t) => t.name === m[1]);
      for (const field of table.fields) field.id = list(m[2]).includes(field.name);
    }
  }
  if (tables.length !== 8) throw Error("Review telemetry table coverage");
  return tables;
}
function logicalTelemetry(tables, domainText, catalogText) {
  const ast = ts.createSourceFile("telemetry-domain.ts", domainText, ts.ScriptTarget.Latest, true);
  const types = new Map(
    ast.statements.filter(ts.isTypeAliasDeclaration).map((n) => [n.name.text, n]),
  );
  const typeByTable = {
    events: "TelemetryEvent",
    rules: "EventRule",
    vehicle_bindings: "VehicleBinding",
    occurrences: "Occurrence",
    history: "TimelineEntry",
  };
  for (const table of tables) {
    const alias = types.get(typeByTable[table.name]);
    if (!alias || !ts.isTypeLiteralNode(alias.type)) continue;
    const container = table.name === "events" ? "event_data" : "data";
    for (const prop of alias.type.members) {
      if (!ts.isPropertySignature(prop) || !prop.name || !prop.type) continue;
      const name = prop.name.getText(ast);
      table.fields.push({
        name: container + "." + name,
        column: null,
        type: prop.type.getText(ast),
        required: !prop.questionToken,
        list: ts.isArrayTypeNode(prop.type),
        id: false,
        unique: false,
        default: null,
        description: `Atributo lógico ${name} do JSON ${container}; contrato ${alias.name.text}. Não é coluna física independente.`,
        kind: "json-property",
        jsonColumn: container,
        source: "backend/src/telemetry/telemetry-domain.ts",
      });
    }
  }
  // Form metadata comes from its actual allowlist. Unknown requirements/types stay
  // explicitly unknown rather than being presented as database constraints.
  const catalogAst = ts.createSourceFile(
    "telemetry-catalog.ts",
    catalogText,
    ts.ScriptTarget.Latest,
    true,
  );
  const allowed = new Map();
  function visit(node) {
    if (
      ts.isVariableDeclaration(node) &&
      node.name.getText(catalogAst) === "allowed" &&
      node.initializer &&
      ts.isElementAccessExpression(node.initializer) &&
      ts.isObjectLiteralExpression(node.initializer.expression)
    ) {
      for (const prop of node.initializer.expression.properties) {
        if (ts.isPropertyAssignment(prop) && ts.isArrayLiteralExpression(prop.initializer))
          allowed.set(
            prop.name.getText(catalogAst),
            prop.initializer.elements.map((e) => {
              if (!ts.isStringLiteral(e)) throw Error("Review telemetry allowlist");
              return e.text;
            }),
          );
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(catalogAst);
  for (const [resource, tableName] of [
    ["integrations", "integrations"],
    ["vehicles", "vehicle_bindings"],
    ["rules", "rules"],
  ]) {
    const table = tables.find((t) => t.name === tableName);
    if (!allowed.has(resource)) throw Error("Telemetry form allowlist missing");
    for (const name of allowed.get(resource)) {
      if (table.fields.some((f) => f.name === "data." + name)) continue;
      table.fields.push({
        name: "data." + name,
        column: null,
        type: "JSON (validado pelo formulário)",
        required: null,
        list: false,
        id: false,
        unique: false,
        default: null,
        description: `Campo lógico permitido pelo validador ${resource}; tipo e obrigatoriedade específicos ficam no validador. Não é coluna física.`,
        kind: "json-property",
        jsonColumn: "data",
        source: "backend/src/telemetry/telemetry-catalog.ts",
      });
    }
  }
  const map = {
    integrations: ["configuracoes_.integracoes-telemetria.tsx"],
    vehicle_bindings: ["telemetria_.veiculos.tsx"],
    rules: ["configuracoes_.eventos-telemetria.tsx"],
    events: ["telemetria.tsx"],
    occurrences: ["telemetria.tsx", "telemetria_.relatorios.tsx"],
    history: ["telemetria.tsx"],
    configuration_history: [
      "configuracoes_.integracoes-telemetria.tsx",
      "configuracoes_.eventos-telemetria.tsx",
    ],
    dashboard_configurations: ["dashboard-telemetria.tsx"],
  };
  for (const table of tables) {
    const kind = [
      "events",
      "history",
      "configuration_history",
      "dashboard_configurations",
    ].includes(table.name)
      ? "indirect"
      : "direct";
    table.screens = map[table.name].map((file) => ({ ...screen(file), kind }));
    table.screenStatus = kind;
  }
}
export function generateCatalog() {
  sources.clear();
  read("scripts/generate-table-dictionary.mjs");
  const tables = parsePrisma(read("backend/prisma/schema.prisma"));
  associate(tables);
  const migrations = readdirSync(resolve(root, "backend/prisma/migrations"))
    .filter((name) => /telemetry/.test(name))
    .sort()
    .map((name) => {
      const path = `backend/prisma/migrations/${name}/migration.sql`;
      return [path, read(path)];
    });
  const telemetry = telemetryTables(migrations);
  logicalTelemetry(
    telemetry,
    read("backend/src/telemetry/telemetry-domain.ts"),
    read("backend/src/telemetry/telemetry-catalog.ts"),
  );
  return {
    schemaVersion: 1,
    scope: "ROOT_METADATA_ONLY",
    description:
      "Dicionário do schema declarado e rotas verificadas em código. Não consulta banco nem contém valores de registros. Campos JSON são lógicos e não colunas físicas; relações indiretas não representam telas próprias.",
    generatedFrom: [...sources]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([path, sha256]) => ({ path, sha256 })),
    tables: [...tables, ...telemetry],
  };
}
function render(catalog) {
  return (
    "// Generated by scripts/generate-table-dictionary.mjs. Do not edit manually.\n// Static schema metadata only; no database access, environment variables or record values.\nexport const TABLE_DICTIONARY_CATALOG = " +
    JSON.stringify(catalog, null, 2) +
    " as const;\n"
  );
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { format, resolveConfig } = await import("prettier");
  const outputPath = resolve(root, target);
  const output = await format(render(generateCatalog()), {
    ...(await resolveConfig(outputPath)),
    filepath: outputPath,
  });
  if (process.argv.includes("--check")) {
    if (readFileSync(resolve(root, target), "utf8") !== output)
      throw Error("TABLE_DICTIONARY_STALE: run node scripts/generate-table-dictionary.mjs");
    console.log("TABLE_DICTIONARY_CURRENT");
  } else {
    writeFileSync(resolve(root, target), output);
    console.log("TABLE_DICTIONARY_GENERATED");
  }
}
