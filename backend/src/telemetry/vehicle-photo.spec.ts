import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { decodeVehiclePhoto, VEHICLE_PHOTO_MAX_BYTES } from "./vehicle-photo";
const bytes = readFileSync("src/telemetry/__fixtures__/vehicle-photo.jpg");
const photo = { mimeType: "image/jpeg", base64: bytes.toString("base64") };
describe("vehicle thumbnail admission", () => {
  it("accepts a real bounded JPEG and distinguishes keep/remove actions", () => {
    expect(decodeVehiclePhoto(photo)).toEqual(bytes);
    expect(decodeVehiclePhoto(undefined)).toBeUndefined();
    expect(decodeVehiclePhoto(null)).toBeNull();
  });
  it.each([
    "https://example.invalid/photo.jpg",
    "data:image/jpeg;base64,abc",
    { ...photo, mimeType: "image/svg+xml" },
    { ...photo, url: "https://example.invalid" },
    { ...photo, base64: "<script>" },
    { ...photo, base64: Buffer.alloc(VEHICLE_PHOTO_MAX_BYTES + 1).toString("base64") },
    { ...photo, base64: Buffer.from("not-a-jpeg").toString("base64") },
  ])("rejects URLs, active content, noncanonical data and oversize images", (value) =>
    expect(() => decodeVehiclePhoto(value)).toThrow(),
  );
  it("rejects oversized dimensions even with a JPEG signature", () => {
    const altered = Buffer.from(bytes);
    const at = altered.indexOf(Buffer.from([255, 192]));
    expect(at).toBeGreaterThan(0);
    altered.writeUInt16BE(2048, at + 7);
    expect(() => decodeVehiclePhoto({ ...photo, base64: altered.toString("base64") })).toThrow();
  });
  it("rejects incomplete JPEG segments", () => {
    expect(() =>
      decodeVehiclePhoto({
        ...photo,
        base64: Buffer.concat([bytes.subarray(0, 30), Buffer.from([255, 217])]).toString("base64"),
      }),
    ).toThrow();
  });
});
