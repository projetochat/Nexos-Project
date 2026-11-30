import "reflect-metadata";
import { expect, it, vi } from "vitest";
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

it("opens a prepared room without sending an invitation until explicitly requested", async () => {
  const calls = {
    create: vi.fn(async () => ({ id: "room" })),
    createAndInvite: vi.fn(),
    invite: vi.fn(),
  };
  const group = { capabilities: () => ({ groupEnabled: false }), create: vi.fn() };
  const controller = new NativeCallController(calls as never, group as never);
  await controller.create(
    { conversationId: "conversation", mode: "VIDEO", sendInvite: false },
    {} as never,
  );
  expect(calls.create).toHaveBeenCalledOnce();
  expect(calls.createAndInvite).not.toHaveBeenCalled();
  expect(calls.invite).not.toHaveBeenCalled();
  group.capabilities = () => ({ groupEnabled: true });
  await controller.create(
    { conversationId: "conversation", mode: "VIDEO", requestToken: "token", sendInvite: false },
    {} as never,
  );
  expect(group.create).toHaveBeenCalledWith("conversation", "VIDEO", {}, "token", false);
});

it("returns no content when no current room exists instead of an empty JSON response", async () => {
  const response = { status: vi.fn() };
  const calls = { currentHostCall: vi.fn(async () => null) };
  const controller = new NativeCallController(calls as never, {} as never);
  expect(await controller.current(undefined, {} as never, response as never)).toBeNull();
  expect(response.status).toHaveBeenCalledWith(204);
});
