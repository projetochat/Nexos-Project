import * as React from "react";
import { toast } from "sonner";
export const MANUAL_REFRESH_FEEDBACK_MS = 500;
export function completeManualRefreshFeedback(
  started: number,
  feedbackMs = MANUAL_REFRESH_FEEDBACK_MS,
) {
  const remaining = feedbackMs - (Date.now() - started);
  return remaining > 0
    ? new Promise<void>((resolve) => setTimeout(resolve, remaining))
    : Promise.resolve();
}
/** Manual actions only: do not delay polling, repeat requests, or replace the operation. */
export function useManualRefresh(
  errorMessage:
    | string
    | ((error: unknown) => string)
    | null = "Não foi possível atualizar. Tente novamente.",
  feedbackMs = MANUAL_REFRESH_FEEDBACK_MS,
) {
  const [refreshing, setRefreshing] = React.useState(false);
  const inFlight = React.useRef(false),
    mounted = React.useRef(true);
  React.useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const run = React.useCallback(
    async (operation: () => unknown | Promise<unknown>) => {
      if (inFlight.current) return false;
      inFlight.current = true;
      const started = Date.now();
      setRefreshing(true);
      let failed = false;
      try {
        await operation();
      } catch (error) {
        failed = true;
        if (mounted.current && errorMessage)
          toast.error(typeof errorMessage === "function" ? errorMessage(error) : errorMessage);
      } finally {
        await completeManualRefreshFeedback(started, feedbackMs);
        inFlight.current = false;
        if (mounted.current) setRefreshing(false);
      }
      return !failed;
    },
    [errorMessage, feedbackMs],
  );
  return { refreshing, run };
}
export type ManualRefreshController = ReturnType<typeof useManualRefresh>;
