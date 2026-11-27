import { unexpectedDependency } from "../../test-support/unexpected-dependency";
import { describe, expect, it } from "vitest";
import { ConversationsController } from "../conversations/conversations.controller";
import { ContactActionsController } from "../conversations/contact-actions.controller";
import { CrmController } from "../crm/crm.controller";
import { LeadsController } from "../leads/leads.controller";
import { MessagingConnectionsController } from "../messaging/messaging-connections.controller";
import { SchedulesController } from "../schedules/schedules.module";
import { ANY_PERMISSIONS_KEY, PERMISSIONS_KEY } from "./permissions.decorator";

function metadata(controller: object, method: string, key: string) {
  const handler = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(controller), method)?.value;
  return Reflect.getMetadata(key, handler) as string[] | undefined;
}

describe("chat permission alignment", () => {
  it("uses delete for disconnecting an instance", () => {
    const controller = new MessagingConnectionsController({} as never, {} as never);
    expect(metadata(controller, "logout", PERMISSIONS_KEY)).toEqual(["connections.delete"]);
  });

  it("separates message lifecycle actions from conversation transfers", () => {
    const controller = new ConversationsController(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    expect(metadata(controller, "create", PERMISSIONS_KEY)).toEqual(["messages.send"]);
    expect(metadata(controller, "bulkClose", PERMISSIONS_KEY)).toEqual([
      "chat.bulk_actions.execute",
    ]);
    expect(metadata(controller, "bulkStart", PERMISSIONS_KEY)).toEqual([
      "chat.bulk_actions.execute",
    ]);
    expect(metadata(controller, "bulkOptions", PERMISSIONS_KEY)).toEqual([
      "chat.bulk_actions.execute",
    ]);
    expect(metadata(controller, "bulkTransfer", PERMISSIONS_KEY)).toEqual([
      "chat.bulk_actions.execute",
    ]);
    expect(metadata(controller, "transferDepartment", PERMISSIONS_KEY)).toEqual([
      "conversations.assign",
    ]);
    expect(metadata(controller, "assign", ANY_PERMISSIONS_KEY)).toEqual([
      "messages.send",
      "conversations.assign",
    ]);
  });

  it("uses contact editing for customer linking and send permission for schedules", () => {
    const crm = new CrmController(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      unexpectedDependency<ConstructorParameters<typeof CrmController>[6]>(
        "CrmController.argument7",
      ),
    );
    const contactActions = new ContactActionsController({} as never, {} as never);
    const leads = new LeadsController({} as never, {} as never);
    const schedules = new SchedulesController({} as never, {} as never);
    expect(metadata(crm, "updateContactCustomer", PERMISSIONS_KEY)).toEqual(["contacts.update"]);
    expect(metadata(contactActions, "blockContact", PERMISSIONS_KEY)).toEqual([
      "conversations.read",
      "contacts.update",
    ]);
    expect(metadata(leads, "list", PERMISSIONS_KEY)).toEqual(["leads.read"]);
    expect(metadata(leads, "assign", PERMISSIONS_KEY)).toEqual([
      "leads.read",
      "conversations.assign",
    ]);
    expect(metadata(schedules, "save", PERMISSIONS_KEY)).toEqual(["messages.send"]);
  });
});
