import { BadRequestException } from "@nestjs/common";
import type { PaginationDto } from "./dto/pagination.dto";

export function pagination(query: PaginationDto) {
  const page = Number(query.page ?? 1);
  const pageSize = Number(query.pageSize ?? 25);
  if (!Number.isInteger(page) || page < 1) throw new BadRequestException("Página invalida.");
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 10000) {
    throw new BadRequestException("Tamanho de página inválido.");
  }
  return { page, pageSize, skip: (page - 1) * pageSize };
}

export function paginated<T>(items: T[], total: number, page: number, pageSize: number) {
  return { items, total, page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)) };
}

export function cleanNullable(value?: string | null) {
  if (value === undefined || value === null) return null;
  return value.trim() || null;
}

export function normalizeNullableEmail(value?: string | null) {
  return cleanNullable(value)?.toLocaleLowerCase("en-US") ?? null;
}

export function nullableUpdate(value?: string | null) {
  if (value === undefined) return undefined;
  return cleanNullable(value);
}

export function normalizeEmailUpdate(value?: string | null) {
  if (value === undefined) return undefined;
  return normalizeNullableEmail(value);
}
