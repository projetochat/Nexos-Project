import { ValidationPipe, type Type } from "@nestjs/common";
/** Explicit DTO metadata keeps validation identical in compiled builds and development runners. */
export function strictDto(expectedType: Type<unknown>) {
  return new ValidationPipe({
    expectedType,
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  });
}
