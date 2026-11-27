import type { TelemetryResource } from "./api";
export function vehicleDuplicateDraft(row: TelemetryResource) {
  // Never duplicate protected origin/identity, plate, tracker identity or photo metadata.
  return {
    identification: "",
    withoutPlate: row.withoutPlate === true,
    category: row.category ?? "",
    customerId: row.customerId ?? "",
    driver: row.driver ?? "",
    tracker: "",
    chassis: "",
    active: true,
  };
}
