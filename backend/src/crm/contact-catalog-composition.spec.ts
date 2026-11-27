import "reflect-metadata";
import { describe, it, expect } from "vitest";
import { PATH_METADATA, METHOD_METADATA, GUARDS_METADATA } from "@nestjs/common/constants";
import { CrmController } from "./crm.controller";
import { ContactCatalogController } from "./contact-catalog.controller";
import { ContactCatalogService } from "./contact-catalog.service";

const routes = [
  "listContactCustomFields",
  "createContactCustomField",
  "reorderContactCustomFields",
  "updateContactCustomField",
  "deleteContactCustomField",
  "customFieldDeletionPreview",
  "listContactDepartments",
  "createContactDepartment",
  "updateContactDepartment",
  "deleteContactDepartment",
  "listContactProfiles",
  "createContactProfile",
  "updateContactProfile",
  "deleteContactProfile",
] as const;
describe("contact catalogue independent composition", () => {
  it("preserves every legacy route, guard, permission and DTO metadata", () => {
    for (const key of [PATH_METADATA, GUARDS_METADATA])
      expect(Reflect.getMetadata(key, ContactCatalogController)).toEqual(
        Reflect.getMetadata(key, CrmController),
      );
    for (const name of routes) {
      const oldHandler = CrmController.prototype[name],
        handler = ContactCatalogController.prototype[name];
      for (const key of [PATH_METADATA, METHOD_METADATA, "permissions"])
        expect(Reflect.getMetadata(key, handler), name + ":" + key).toEqual(
          Reflect.getMetadata(key, oldHandler),
        );
      expect(
        Reflect.getMetadata("design:paramtypes", ContactCatalogController.prototype, name),
        name,
      ).toEqual(Reflect.getMetadata("design:paramtypes", CrmController.prototype, name));
    }
    expect(
      Object.getOwnPropertyNames(ContactCatalogService.prototype).filter((name) =>
        /^(onModule|onApplication)/.test(name),
      ),
    ).toEqual([]);
  });
});
