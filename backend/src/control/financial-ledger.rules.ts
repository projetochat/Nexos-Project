import { BadRequestException } from "@nestjs/common";
import { createHash } from "node:crypto";
export function financialTotal(value: {
  subtotalCents: number;
  discountCents: number;
  interestCents: number;
  fineCents: number;
}) {
  const { subtotalCents: s, discountCents: d, interestCents: i, fineCents: f } = value;
  if (![s, d, i, f].every((v) => Number.isSafeInteger(v) && v >= 0) || s <= 0 || d > s)
    throw new BadRequestException("Valores financeiros inválidos.");
  const total = s - d + i + f;
  if (total > 2000000000) throw new BadRequestException("Valor excede o limite permitido.");
  return total;
}
export function financialFile(value: { name: string; mimeType: string; base64: string }) {
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(value.base64))
    throw new BadRequestException("Arquivo inválido.");
  const bytes = Buffer.from(value.base64, "base64");
  const valid =
    value.mimeType === "application/pdf"
      ? bytes.subarray(0, 5).toString() === "%PDF-"
      : value.mimeType === "image/png"
        ? bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
        : value.mimeType === "image/jpeg"
          ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
          : value.mimeType === "image/webp"
            ? bytes.subarray(0, 4).toString() === "RIFF" &&
              bytes.subarray(8, 12).toString() === "WEBP"
            : false;
  if (!valid || bytes.length === 0 || bytes.length > 10 * 1024 * 1024)
    throw new BadRequestException("Envie PDF, PNG, JPG ou WebP de até 10 MB.");
  const name = Array.from(value.name, (character) => {
    const code = character.charCodeAt(0);
    return code <= 31 || code === 127 || character === "/" || character === "\\" ? "_" : character;
  })
    .join("")
    .trim()
    .slice(0, 180);
  if (!name) throw new BadRequestException("Nome do arquivo inválido.");
  return { bytes, name, checksum: createHash("sha256").update(bytes).digest("hex") };
}
