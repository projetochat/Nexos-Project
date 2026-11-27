import { BadRequestException } from "@nestjs/common";
export const VEHICLE_PHOTO_MAX_BYTES = 256 * 1024;
/** Only the bounded JPEG thumbnail produced by the shared photo cropper is admitted. */
export function decodeVehiclePhoto(value: unknown): Buffer | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const fail = () => {
    throw new BadRequestException("Envie uma foto JPG válida de até 256 KB e 1024 × 1024 pixels.");
  };
  if (!value || typeof value !== "object" || Array.isArray(value)) return fail();
  const row = value as Record<string, unknown>;
  if (
    Object.keys(row).sort().join(",") !== "base64,mimeType" ||
    row.mimeType !== "image/jpeg" ||
    typeof row.base64 !== "string" ||
    row.base64.length > 4 * Math.ceil(VEHICLE_PHOTO_MAX_BYTES / 3) ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(row.base64)
  )
    return fail();
  const bytes = Buffer.from(row.base64, "base64");
  if (
    bytes.length < 16 ||
    bytes.length > VEHICLE_PHOTO_MAX_BYTES ||
    bytes.toString("base64") !== row.base64 ||
    bytes.readUInt16BE(0) !== 0xffd8 ||
    bytes.readUInt16BE(bytes.length - 2) !== 0xffd9
  )
    return fail();
  let offset = 2,
    dimensions = false,
    scan = false;
  while (offset < bytes.length - 2) {
    if (bytes[offset++] !== 0xff) return fail();
    while (bytes[offset] === 0xff) offset++;
    const marker = bytes[offset++];
    if (marker === 0xda) {
      if (offset + 2 > bytes.length) return fail();
      const size = bytes.readUInt16BE(offset);
      if (size < 6 || offset + size >= bytes.length - 2) return fail();
      scan = true;
      break;
    }
    if (marker === 0xd9 || marker === 0x00 || marker === 0xd8 || marker === undefined)
      return fail();
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 2 > bytes.length) return fail();
    const size = bytes.readUInt16BE(offset);
    if (size < 2 || offset + size > bytes.length) return fail();
    if ([0xc0, 0xc1, 0xc2].includes(marker)) {
      if (size < 8) return fail();
      const height = bytes.readUInt16BE(offset + 3),
        width = bytes.readUInt16BE(offset + 5);
      if (!height || !width || height > 1024 || width > 1024) return fail();
      dimensions = true;
    }
    offset += size;
  }
  if (!dimensions || !scan) return fail();
  return bytes;
}
