import { ServiceUnavailableException } from "@nestjs/common";
export function localTranscriberUrl(raw = process.env.TRIXUS_LOCAL_TRANSCRIBER_URL) {
  let target: URL;
  try {
    target = new URL(raw ?? "");
  } catch {
    throw new ServiceUnavailableException(
      "Transcrição local indisponível. O áudio original continua disponível.",
    );
  }
  if (
    !["localhost", "127.0.0.1", "trixus-audio-transcriber"].includes(target.hostname) ||
    target.protocol !== "http:" ||
    target.username ||
    target.password ||
    target.pathname !== "/" ||
    target.search ||
    target.hash
  )
    throw new ServiceUnavailableException("Configuração do transcritor local inválida.");
  return target;
}
export async function transcribeLocalAudio(
  body: Uint8Array,
  mimeType: string,
  language = "auto",
  maxDurationSeconds = 900,
) {
  if (body.byteLength > 25 * 1024 * 1024)
    throw new Error("O áudio excede o limite de 25 MB para transcrição local.");
  const response = await fetch(new URL("transcribe", localTranscriberUrl()), {
    method: "POST",
    body: new Uint8Array(body),
    headers: {
      "Content-Type": mimeType,
      "X-Transcription-Language": language,
      "X-Max-Duration-Seconds": String(maxDurationSeconds),
    },
    signal: AbortSignal.timeout(120000),
    redirect: "error",
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(
      response.status === 429
        ? "O transcritor local está ocupado. Tente novamente em instantes."
        : "Não foi possível transcrever este áudio.",
    );
  }
  const reader = response.body?.getReader();
  if (!reader) throw new Error("A transcrição retornou um resultado inválido.");
  const parts: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const item = await reader.read();
    if (item.done) break;
    length += item.value.byteLength;
    if (length > 256000) {
      await reader.cancel();
      throw new Error("A transcrição retornou um resultado inválido.");
    }
    parts.push(item.value);
  }
  const result = JSON.parse(Buffer.concat(parts).toString("utf8")) as { text?: unknown };
  if (typeof result.text !== "string" || result.text.length > 100000)
    throw new Error("A transcrição retornou um resultado inválido.");
  return result.text.trim();
}
