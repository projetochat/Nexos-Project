export type StoredZipEntry = { name: string; data: Uint8Array<ArrayBuffer>; date?: Date };

/** Builds a standards-compliant ZIP with no compression, suitable for already-compressed media. */
export function createStoredZip(entries: StoredZipEntry[]) {
  if (entries.length > 0xffff)
    throw new Error("A conversa tem anexos demais para um único arquivo ZIP.");
  const encoder = new TextEncoder();
  const names = new Map<string, number>();
  const localParts: BlobPart[] = [];
  const centralParts: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameCount = names.get(entry.name) ?? 0;
    names.set(entry.name, nameCount + 1);
    const name = nameCount === 0 ? entry.name : duplicateName(entry.name, nameCount + 1);
    const nameBytes = encoder.encode(name);
    if (nameBytes.length > 0xffff)
      throw new Error("Um nome de anexo excede o limite suportado pelo arquivo ZIP.");
    const data = entry.data;
    const checksum = crc32(data);
    const { dosDate, dosTime } = toDosDateTime(entry.date ?? new Date());
    const local = new Uint8Array(30 + nameBytes.length);
    const localView = new DataView(local.buffer);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(4, 20, true);
    localView.setUint16(6, 0x0800, true);
    localView.setUint16(10, dosTime, true);
    localView.setUint16(12, dosDate, true);
    localView.setUint32(14, checksum, true);
    localView.setUint32(18, data.length, true);
    localView.setUint32(22, data.length, true);
    localView.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);

    const central = new Uint8Array(46 + nameBytes.length);
    const centralView = new DataView(central.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(4, 20, true);
    centralView.setUint16(6, 20, true);
    centralView.setUint16(8, 0x0800, true);
    centralView.setUint16(12, dosTime, true);
    centralView.setUint16(14, dosDate, true);
    centralView.setUint32(16, checksum, true);
    centralView.setUint32(20, data.length, true);
    centralView.setUint32(24, data.length, true);
    centralView.setUint16(28, nameBytes.length, true);
    centralView.setUint32(42, offset, true);
    central.set(nameBytes, 46);
    localParts.push(local, data);
    centralParts.push(central);
    offset += local.length + data.length;
    if (offset > 0xffffffff)
      throw new Error("A exportação ultrapassa o limite de tamanho do arquivo ZIP.");
  }

  const centralSize = centralParts.reduce((size, part) => size + part.length, 0);
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(8, entries.length, true);
  endView.setUint16(10, entries.length, true);
  endView.setUint32(12, centralSize, true);
  endView.setUint32(16, offset, true);
  return new Blob([...localParts, ...centralParts, end], { type: "application/zip" });
}

function duplicateName(name: string, occurrence: number) {
  const dot = name.lastIndexOf(".");
  return dot <= 0
    ? `${name} (${occurrence})`
    : `${name.slice(0, dot)} (${occurrence})${name.slice(dot)}`;
}

function toDosDateTime(value: Date) {
  const date = Number.isNaN(value.getTime()) ? new Date() : value;
  const year = Math.min(2107, Math.max(1980, date.getFullYear()));
  return {
    dosDate: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
    dosTime: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
  };
}

function crc32(data: Uint8Array) {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
