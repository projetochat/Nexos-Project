import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createStageOneInventory } from "./stage-one-inventory.mjs";
function fixture() {
  const root = mkdtempSync(join(tmpdir(), "trixus-stage-one-"));
  for (const dir of ["backend/src", "backend/prisma", "src/routes"])
    mkdirSync(join(root, dir), { recursive: true });
  writeFileSync(
    join(root, "backend/prisma/schema.prisma"),
    'model Contact {\n id String @id\n tenantId String @map("tenant_id")\n @@map("contacts")\n}\n',
  );
  return root;
}
test("traces injected service calls and flags raw SQL without executing product code", () => {
  const root = fixture();
  try {
    writeFileSync(
      join(root, "backend/src/example.ts"),
      'throw new Error("must never evaluate");\nimport {Controller,Get} from "@nestjs/common";\nclass Service { read(){ return this.prisma.contact.findMany({select:{id:true},where:{tenantId:"synthetic"}}); } raw(){ return this.prisma.$queryRaw`SELECT id FROM contacts WHERE tenant_id = ${42}`; } }\n@Controller("contacts") class ControllerA { constructor(private service: Service){} @Get() list(){return this.service.read();} @Get("raw") raw(){return this.service.raw();} }',
    );
    const r = createStageOneInventory(root);
    assert.equal(r.commands.length, 2);
    const route = r.commands.find((x) => x.handler === "list");
    assert.deepEqual(route.tables, ["contacts"]);
    assert.ok(route.reachableMethods.some((x) => x.endsWith("Service.read")));
    assert.equal(
      r.operations.find((x) => x.operation === "findMany").columnsByClause.select[0],
      "id",
    );
    assert.ok(r.gaps.some((x) => x.kind === "raw-sql-columns-and-interpolation"));
    assert.equal(r.commands.find((x) => x.handler === "raw").gapIds.length > 0, true);
    assert.equal(r.commands[0].runtimeRegistrationProven, false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
test("uses generated public paths and includes ignored route helpers in action closure", () => {
  const root = fixture();
  try {
    writeFileSync(
      join(root, "src/routeTree.gen.ts"),
      `interface FileRoutesByPath {'/portal-cliente_/chamados':{fullPath:'/portal-cliente/chamados'}}`,
    );
    writeFileSync(
      join(root, "src/routes/portal.tsx"),
      `import {Workspace} from './-workspace'; import {createFileRoute} from '@tanstack/react-router'; export const Route=createFileRoute('/portal-cliente_/chamados')({component:Workspace});`,
    );
    writeFileSync(
      join(root, "src/routes/-workspace.tsx"),
      `export const Workspace=()=> <form onSubmit={save}><button type="submit" form={formId} onClick={()=>api.save()}>Synthetic</button></form>`,
    );
    const r = createStageOneInventory(root);
    assert.equal(r.ui.routes.length, 1);
    assert.equal(r.ui.routes[0].publicUrl, "/portal-cliente/chamados");
    assert.ok(r.ui.routes[0].importsClosure.includes("src/routes/-workspace.tsx"));
    assert.ok(r.ui.actions.some((x) => x.kind === "form-association"));
    assert.ok(r.ui.routes[0].forms.length);
    assert.equal(r.ui.routes[0].visualRuntimeProven, false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
test("does not silently omit top-level arrow SQL or unresolved public paths", () => {
  const root = fixture();
  try {
    writeFileSync(
      join(root, "backend/src/raw.ts"),
      "export const issue=()=> db.$executeRawUnsafe(statement);",
    );
    writeFileSync(
      join(root, "src/routes/dynamic.tsx"),
      `import {createFileRoute} from '@tanstack/react-router'; export const Route=createFileRoute(computed())({});`,
    );
    const r = createStageOneInventory(root);
    assert.ok(r.gaps.some((x) => x.kind === "unindexed-raw-callable"));
    assert.ok(r.operations.some((x) => x.certainty === "named-gap-unindexed-callable"));
    assert.equal(r.ui.routes[0].publicUrl, null);
    assert.ok(r.ui.routes[0].namedGaps.some((x) => x.startsWith("UI-INV-DYNAMIC-ROUTE")));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("includes namespace component closures and forms without attributes", () => {
  const root = fixture();
  try {
    writeFileSync(
      join(root, "src/routeTree.gen.ts"),
      "interface FileRoutesByPath {'/demo':{fullPath:'/demo'}}",
    );
    writeFileSync(
      join(root, "src/routes/demo.tsx"),
      "import * as W from './-workspace'; import {createFileRoute} from '@tanstack/react-router'; export const Route=createFileRoute('/demo')({component:W.Workspace});",
    );
    writeFileSync(
      join(root, "src/routes/-workspace.tsx"),
      "export const Workspace=()=> <form><input {...props}/></form>",
    );
    const result = createStageOneInventory(root);
    assert.ok(result.ui.routes[0].importsClosure.includes("src/routes/-workspace.tsx"));
    assert.ok(result.ui.routes[0].forms.length);
    assert.ok(result.ui.actions.every((a) => a.reviewId));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("follows a const alias of an injected participant and names unresolved dispatch", () => {
  const root = fixture();
  try {
    writeFileSync(
      join(root, "backend/src/alias.ts"),
      `import {Controller,Post} from '@nestjs/common'; class Messages { createSystemMessage(){return this.prisma.contact.create({data:{id:'x'}});} execute(){} } @Controller('departments') class Departments {constructor(private messages:Messages){} @Post() change(){const messages=this.messages;messages.createSystemMessage(); const participant=chooseRuntime();participant.execute();}}`,
    );
    const result = createStageOneInventory(root);
    const cmd = result.commands[0];
    assert.ok(cmd.reachableMethods.some((id) => id.endsWith("Messages.createSystemMessage")));
    assert.ok(cmd.tables.includes("contacts"));
    assert.ok(result.gaps.some((g) => g.target === "participant.execute"));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
test("includes custom callbacks and dynamic literal imports and names computed imports", () => {
  const root = fixture();
  try {
    writeFileSync(
      join(root, "src/routeTree.gen.ts"),
      "interface FileRoutesByPath {'/demo':{fullPath:'/demo'}}",
    );
    writeFileSync(
      join(root, "src/routes/demo.tsx"),
      "import {createFileRoute} from '@tanstack/react-router'; const load=()=>import('./-lazy'); const dynamic=()=>import(resolveUserChoice()); export const Route=createFileRoute('/demo')({component:()=> <Dialog onSave={save} onConfirm={()=>api.remove()} onValueChange={change}/>});",
    );
    writeFileSync(
      join(root, "src/routes/-lazy.tsx"),
      "export const Form=()=> <form onSubmit={work}/>",
    );
    const result = createStageOneInventory(root);
    assert.ok(result.ui.routes[0].importsClosure.includes("src/routes/-lazy.tsx"));
    assert.ok(result.ui.actions.some((a) => a.attribute === "onSave"));
    assert.ok(result.ui.actions.some((a) => a.attribute === "onConfirm"));
    assert.ok(result.gaps.some((g) => g.kind === "computed-dynamic-import"));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("does not duplicate chained API calls or export callback bodies as call targets", () => {
  const root = fixture();
  try {
    writeFileSync(
      join(root, "src/routeTree.gen.ts"),
      "interface FileRoutesByPath {'/demo':{fullPath:'/demo'}}",
    );
    writeFileSync(
      join(root, "src/routes/demo.tsx"),
      "import {createFileRoute} from '@tanstack/react-router'; const load=()=>crmApi.list().then(handle).catch(fail); const next=()=>window.location.assign(destination); export const Route=createFileRoute('/demo')({validateSearch:parseSearch,component:()=>null});",
    );
    const result = createStageOneInventory(root);
    const api = result.ui.actions.filter(
      (x) => x.kind === "api-or-query-call" && x.target === "crmApi.list",
    );
    assert.equal(api.length, 1);
    assert.equal(new Set(result.ui.actions.map((x) => x.reviewId)).size, result.ui.actions.length);
    assert.ok(result.ui.routes[0].routeOptionKeys.includes("validateSearch"));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
