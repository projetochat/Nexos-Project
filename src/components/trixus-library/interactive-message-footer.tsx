import type { ReactNode } from "react";

/** Shared presentation for old and new messages; contains no transport or selection rules. */
export function InteractiveMessageFooter({
  timestamp,
  leading,
  actions,
}: {
  timestamp: ReactNode;
  leading?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <>
      <div
        data-message-timestamp
        className={`mt-1 flex gap-x-3 gap-y-1 [&:has([data-transcription-ready])]:flex-wrap [&:has([data-transcription-ready])>span]:ml-auto ${leading ? "items-end justify-between border-t border-current/10 pt-2" : "items-center justify-end"}`}
      >
        {leading}
        {timestamp}
      </div>
      {actions && (
        <div
          data-message-action-footer
          className="-mx-3 -mb-2 mt-1 overflow-hidden rounded-b-2xl border-t border-border"
        >
          {actions}
        </div>
      )}
    </>
  );
}

/** Links and reply buttons share dimensions, separators and interaction presentation. */
export const interactiveMessageActionClassName =
  "flex min-h-11 w-full items-center justify-center gap-2 border-b border-border px-3 py-2 text-sm font-medium text-primary transition last:border-b-0 hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary";
