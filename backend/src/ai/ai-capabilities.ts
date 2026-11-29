import { BadRequestException } from "@nestjs/common";

export const AI_FUNCTIONS = {
  CHAT: ["SUGGESTION", "COPILOT", "ATTENDANT", "SUMMARY"],
  TICKETS: ["SUMMARY"],
  TELEMETRY: [],
  SUBSCRIPTIONS: [],
} as const;
export type AiFunction = (typeof AI_FUNCTIONS.CHAT)[number];
export function validateAiFunction(module: string, functionality: string): AiFunction {
  const available: readonly string[] = AI_FUNCTIONS[module as keyof typeof AI_FUNCTIONS] ?? [];
  if (!available.includes(functionality))
    throw new BadRequestException("Selecione uma funcionalidade de IA válida para o módulo.");
  return functionality as AiFunction;
}
export type AiSettings = {
  departmentId: string | null;
  automaticEnabled: boolean;
  inactivityMinutes: number;
  automaticInstructions: string;
  connectionIds: string[];
  summaryOnClose: boolean;
  suggestionEnabled: boolean;
  summaryEnabled: boolean;
  summaryBlocks: string[];
};
const BLOCKS = ["reason", "situation", "sentiment", "pending", "quality"];
export function normalizeAiSettings(value: unknown): AiSettings {
  const v =
    value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  const minutes = v.inactivityMinutes ?? 5;
  if (!Number.isInteger(minutes) || Number(minutes) < 1 || Number(minutes) > 1440)
    throw new BadRequestException("Informe um prazo entre 1 e 1440 minutos.");
  const ids = v.connectionIds ?? [];
  if (
    !Array.isArray(ids) ||
    ids.length > 100 ||
    ids.some((id) => typeof id !== "string" || !/^[a-f0-9-]{36}$/i.test(id))
  )
    throw new BadRequestException("Instâncias de atuação inválidas.");
  const blocks = v.summaryBlocks ?? BLOCKS.slice(0, 4);
  if (
    !Array.isArray(blocks) ||
    !blocks.length ||
    blocks.some((b) => typeof b !== "string" || !BLOCKS.includes(b))
  )
    throw new BadRequestException("Selecione os blocos válidos do resumo.");
  if (
    typeof (v.automaticInstructions ?? "") !== "string" ||
    String(v.automaticInstructions ?? "").length > 15000
  )
    throw new BadRequestException("Instruções automáticas inválidas.");
  for (const key of ["automaticEnabled", "summaryOnClose", "suggestionEnabled", "summaryEnabled"])
    if (v[key] !== undefined && typeof v[key] !== "boolean")
      throw new BadRequestException("Configuração de IA inválida.");
  if (
    v.departmentId != null &&
    (typeof v.departmentId !== "string" || !/^[a-f0-9-]{36}$/i.test(v.departmentId))
  )
    throw new BadRequestException("Departamento de atuação inválido.");
  return {
    departmentId: typeof v.departmentId === "string" ? v.departmentId : null,
    automaticEnabled: v.automaticEnabled === true,
    inactivityMinutes: Number(minutes),
    automaticInstructions: String(v.automaticInstructions ?? ""),
    connectionIds: [...new Set(ids as string[])],
    summaryOnClose: v.summaryOnClose === true,
    suggestionEnabled: v.suggestionEnabled === true,
    summaryEnabled: v.summaryEnabled === true,
    summaryBlocks: [...new Set(blocks as string[])],
  };
}

// Legacy single-function agents retain their capability without rewriting stored records.
export function aiFunctionEnabled(
  agent: { functionality: string; settingsJson?: unknown },
  functionality: string,
): boolean {
  if (agent.functionality === functionality) return true;
  if (!["COPILOT", "ATTENDANT"].includes(agent.functionality)) return false;
  const settings = normalizeAiSettings(agent.settingsJson);
  return functionality === "SUMMARY"
    ? settings.summaryEnabled
    : functionality === "SUGGESTION"
      ? settings.suggestionEnabled
      : false;
}
