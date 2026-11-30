import "reflect-metadata";
import { expect, it } from "vitest";
import { NativeCallController, NativeCallPublicController } from "./native-call.controller";
import { GroupCallController, GroupCallPublicController } from "./group/group-call.controller";
import { CallTranscriptionController } from "./call-transcription.controller";
import { PERMISSIONS_KEY } from "../auth/permissions.decorator";
import {
  PERMISSIONS,
  AGENT_PERMISSIONS,
  SUPERVISOR_PERMISSIONS,
} from "../auth/permissions.constants";
import { chatModulePermissionAllowed } from "../auth/module-permissions";
it("requires an explicit call grant for every internal call controller", () => {
  for (const controller of [NativeCallController, GroupCallController, CallTranscriptionController])
    expect(Reflect.getMetadata(PERMISSIONS_KEY, controller)).toContain("chat.calls.create");
  expect(Reflect.getMetadata(PERMISSIONS_KEY, NativeCallPublicController)).toBeUndefined();
  expect(Reflect.getMetadata(PERMISSIONS_KEY, GroupCallPublicController)).toBeUndefined();
});
it("does not auto-grant ordinary profiles and masks calls without Chat", () => {
  expect(PERMISSIONS).toContain("chat.calls.create");
  expect(AGENT_PERMISSIONS).not.toContain("chat.calls.create");
  expect(SUPERVISOR_PERMISSIONS).not.toContain("chat.calls.create");
  expect(chatModulePermissionAllowed("chat.calls.create", { chat: false, campaigns: false })).toBe(
    false,
  );
});
