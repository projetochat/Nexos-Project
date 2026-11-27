import test from "node:test";
import assert from "node:assert/strict";
import { collectRequiredHostExports } from "./ui-shared-bindings.mjs";
import { assertRequiredHostExports } from "./ui-shared-export-contract.mjs";

test("collects named/default imports and reexports from every emitted chunk without executing them", () => {
  const result = collectRequiredHostExports(
    [
      {
        path: "workspace.js",
        code: 'import React,{useState as state} from "react"; export { QueryClient as Client } from "@tanstack/react-query"; import "./part.js";',
      },
      {
        path: "part.js",
        code: 'import {getProfile} from "@/lib/api"; /* import {fake} from "react" */ const example="import nope";',
      },
    ],
    ["react", "@tanstack/react-query", "@/lib/api"],
  );
  assert.deepEqual(result, {
    "@/lib/api": ["getProfile"],
    "@tanstack/react-query": ["QueryClient"],
    react: ["default", "useState"],
  });
});
test("records namespace and dynamic imports explicitly and checks known static namespace members", () => {
  assert.deepEqual(
    collectRequiredHostExports(
      [
        {
          path: "part.js",
          code: 'import * as sdk from "@/lib/api"; sdk.getProfile(); sdk["list"](); sdk[variable](); import("react");',
        },
      ],
      ["@/lib/api", "react"],
    ),
    { "@/lib/api": ["*", "getProfile", "list"], react: ["*"] },
  );
});
test("rejects missing named/default exports and incomplete adopted contracts", () => {
  const module = {
    id: "chat",
    sharedImports: ["react"],
    requiredHostExportsContract: 1,
    requiredHostExports: { react: ["useState", "default"] },
  };
  const host = { sharedExportsContract: 1, sharedExports: { react: ["useState", "default"] } };
  assert.doesNotThrow(() => assertRequiredHostExports(module, host));
  assert.throws(
    () =>
      assertRequiredHostExports({ ...module, requiredHostExports: { react: ["newHook"] } }, host),
    /UI_HOST_EXPORT_MISSING:chat:react:newHook/,
  );
  assert.throws(
    () => assertRequiredHostExports(module, { ...host, sharedExports: { react: ["useState"] } }),
    /UI_HOST_EXPORT_MISSING:chat:react:default/,
  );
  assert.throws(() => assertRequiredHostExports(module, {}), /UI_SHARED_EXPORT_CONTRACT_REQUIRED/);
  assert.throws(
    () => assertRequiredHostExports({ ...module, requiredHostExportsContract: undefined }, host),
    /UI_SHARED_EXPORT_CONTRACT_REQUIRED/,
  );
});

test("minified nested locals cannot masquerade as a host namespace import", () => {
  const result = collectRequiredHostExports(
    [
      {
        path: "minified.js",
        code: 'import * as r from "react"; function list(r){return r.length+r.target.value}; function inner(){const r={local:1};return r.local};r.useState(0);',
      },
    ],
    ["react"],
  );
  assert.deepEqual(result, { react: ["*", "useState"] });
});

test("unknown shared export contract versions fail closed", () => {
  assert.throws(
    () =>
      assertRequiredHostExports(
        { id: "chat", sharedImports: [], requiredHostExportsContract: 2 },
        { sharedExportsContract: 2 },
      ),
    /UI_SHARED_EXPORT_CONTRACT_REQUIRED/,
  );
});
