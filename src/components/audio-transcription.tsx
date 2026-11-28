import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { audioTranscriptionApi } from "@/lib/trixus-api";
import {
  captureUnifiedSessionRequestGuard,
  usePresentedSession,
} from "@/lib/unified-session-runtime";
import { conversationAuthorizationScope } from "@/lib/conversation-query-authorization";
export function AudioTranscription({
  conversationId,
  messageId,
}: {
  conversationId: string;
  messageId: string;
}) {
  const user = usePresentedSession((state) => state.user),
    qc = useQueryClient();
  const key = [
    "audio-transcription",
    conversationAuthorizationScope(user),
    conversationId,
    messageId,
  ];
  const query = useQuery({
    queryKey: key,
    queryFn: () => audioTranscriptionApi.status(conversationId, messageId),
    staleTime: 60000,
    retry: 1,
    refetchInterval: (query) => (query.state.data?.status === "processing" ? 2000 : false),
  });
  const [busy, setBusy] = React.useState(false),
    [error, setError] = React.useState("");
  return (
    <div
      data-transcription-ready={query.data?.status === "ready" ? "true" : undefined}
      className="min-w-0 flex-1 text-xs data-[transcription-ready]:basis-full"
    >
      {query.data?.status === "ready" ? (
        <div>
          <p className="mb-1 font-medium">Transcrição</p>
          <p className="whitespace-pre-wrap break-words">
            {query.data.content
              ? `“${query.data.content}”`
              : "Não foi identificada fala neste áudio."}
          </p>
        </div>
      ) : (
        <button
          type="button"
          className="cursor-pointer border-0 bg-transparent p-0 text-xs text-blue-600 hover:underline focus-visible:underline focus-visible:outline-none disabled:cursor-wait disabled:opacity-60 dark:text-blue-400"
          disabled={busy || query.data?.status === "processing"}
          onClick={async () => {
            const guard = captureUnifiedSessionRequestGuard();
            setBusy(true);
            setError("");
            try {
              const result = await audioTranscriptionApi.start(conversationId, messageId);
              guard();
              qc.setQueryData(key, result);
            } catch (reason) {
              try {
                guard();
                setError(reason instanceof Error ? reason.message : "Transcrição indisponível.");
              } catch {
                // A stale session must not publish transcription feedback.
              }
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy || query.data?.status === "processing" ? "Transcrevendo…" : "Transcrever"}
        </button>
      )}
      {(error || query.data?.error) && (
        <p role="status" className="mt-1 text-destructive">
          {error || query.data?.error} O áudio original continua disponível.
        </p>
      )}
    </div>
  );
}
