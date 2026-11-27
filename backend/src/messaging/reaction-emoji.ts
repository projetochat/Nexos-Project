import { BadRequestException } from "@nestjs/common";
import emojiRegex from "emoji-regex";
export function sanitizeReaction(value: string | null) {
  if (value === null) return null;
  const clean = value.trim();
  if (!clean) return null;
  if (clean.length > 128) throw new BadRequestException("Reação inválida.");
  const match = emojiRegex().exec(clean);
  if (!match || match.index !== 0 || match[0] !== clean)
    throw new BadRequestException("Selecione um único emoji.");
  return clean;
}
