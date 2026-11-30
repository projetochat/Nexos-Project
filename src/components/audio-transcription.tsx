import {
  automaticAudioTranscriptionEnabled,
  queueAutomaticAudioTranscription,
} from "@/lib/automatic-audio-transcription";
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
  const authorizationScope = conversationAuthorizationScope(user);
  const key = React.useMemo(
    () => ["audio-transcription", authorizationScope, conversationId, messageId],
    [authorizationScope, conversationId, messageId],
  );
  const query = useQuery({
    queryKey: key,
    queryFn: () => audioTranscriptionApi.status(conversationId, messageId),
    staleTime: 60000,
    retry: 1,
    refetchInterval: (query) => (query.state.data?.status === "processing" ? 2000 : false),
  });
  const [busy, setBusy] = React.useState(false),
    [error, setError] = React.useState("");
  const element = React.useRef<HTMLDivElement>(null);
  const [automatic, setAutomatic] = React.useState(() =>
    automaticAudioTranscriptionEnabled(user?.id),
  );
  const [visible, setVisible] = React.useState(false);
  const attempted = React.useRef("");
  const visibility = React.useRef(false);
  visibility.current = visible;
  const mounted = React.useRef(true);
  React.useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  React.useEffect(() => {
    const update = () => setAutomatic(automaticAudioTranscriptionEnabled(user?.id));
    update();
    window.addEventListener("trixus:automatic-audio-transcription-changed", update);
    window.addEventListener("storage", update);
    return () => {
      window.removeEventListener("trixus:automatic-audio-transcription-changed", update);
      window.removeEventListener("storage", update);
    };
  }, [user?.id]);
  React.useEffect(() => {
    if (!element.current || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    observer.observe(element.current);
    return () => observer.disconnect();
  }, []);
  React.useEffect(() => {
    const requestKey = JSON.stringify(key);
    if (
      !automatic ||
      !visible ||
      !query.isSuccess ||
      query.data !== null ||
      attempted.current === requestKey
    )
      return;
    attempted.current = requestKey;
    const guard = captureUnifiedSessionRequestGuard();
    setBusy(true);
    void queueAutomaticAudioTranscription(requestKey, async () => {
      guard();
      if (
        !mounted.current ||
        !visibility.current ||
        !automaticAudioTranscriptionEnabled(user?.id)
      ) {
        attempted.current = "";
        return null;
      }
      let result = await audioTranscriptionApi.start(conversationId, messageId);
      guard();
      qc.setQueryData(key, result);
      // Hold the queue until the local worker finishes, rather than only until POST returns.
      const deadline = Date.now() + 210000;
      while (result?.status === "processing" && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 3000));
        guard();
        try {
          const status = await audioTranscriptionApi.status(conversationId, messageId);
          guard();
          if (status) {
            result = status;
            qc.setQueryData(key, status);
          }
        } catch {
          guard();
        }
      }
      return result;
    })
      .then((result) => {
        guard();
        if (result) qc.setQueryData(key, result);
      })
      .catch((reason) => {
        try {
          guard();
          setError(reason instanceof Error ? reason.message : "Transcrição indisponível.");
        } catch {
          // Ignore completion from a session that is no longer authorized.
        }
      })
      .finally(() => setBusy(false));
  }, [
    automatic,
    visible,
    query.isSuccess,
    query.data,
    user?.id,
    conversationId,
    messageId,
    qc,
    key,
  ]);
  return (
    <div
      ref={element}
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
