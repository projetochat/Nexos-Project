import * as React from "react";

/** Local dataset, loaded only when opened. No emoji search or content leaves the app. */
export function EmojiLibrary({
  onSelect,
  disabled = false,
}: {
  onSelect: (emoji: string) => void;
  disabled?: boolean;
}) {
  const host = React.useRef<HTMLDivElement>(null);
  const callback = React.useRef(onSelect);
  callback.current = onSelect;
  const blocked = React.useRef(disabled);
  blocked.current = disabled;
  const [error, setError] = React.useState(false),
    [attempt, setAttempt] = React.useState(0),
    [loading, setLoading] = React.useState(true);
  React.useEffect(() => {
    let cancelled = false;
    let node: HTMLElement | undefined;
    setError(false);
    setLoading(true);
    void Promise.all([
      import("emoji-mart"),
      import("@emoji-mart/data/sets/15/native.json"),
      import("@emoji-mart/data/i18n/pt.json"),
      import("@/lib/emoji-search"),
    ])
      .then(([library, data, i18n, search]) => {
        if (cancelled || !host.current) return;
        search.configureEmojiSearch(library.SearchIndex, data.default);
        node = new library.Picker({
          data: search.bilingualEmojiData(data.default),
          i18n: i18n.default,
          locale: "pt",
          set: "native",
          autoFocus: false,
          theme: document.documentElement.classList.contains("dark") ? "dark" : "light",
          perLine: 8,
          previewPosition: "none",
          skinTonePosition: "search",
          maxFrequentRows: 2,
          onEmojiSelect: (emoji: { native?: string }) => {
            if (!blocked.current && emoji.native) callback.current(emoji.native);
          },
        }) as unknown as HTMLElement;
        node.style.maxWidth = "100%";
        const style = document.createElement("style");
        style.textContent = `
          .search input[type=search]{font-size:16px!important;transform:none!important;box-shadow:none!important;background:var(--control-background,#f7f7fb)!important;border:1px solid var(--border,#e5e7eb)!important;border-radius:8px!important}
          .search input:focus{outline:none!important;border-color:var(--primary,#6366f1)!important;box-shadow:none!important}
          .search button.delete{width:18px!important;height:18px!important;border-radius:999px!important;background:#fee2e2!important;color:#dc2626!important;opacity:1!important;display:flex!important;align-items:center!important;justify-content:center!important}
          .search button.delete:hover{background:#fecaca!important}
          .search button.delete svg{width:12px!important;height:12px!important}
        `;
        node.shadowRoot?.appendChild(style);
        host.current.appendChild(node);
        setLoading(false);
      })
      .catch(() => {
        if (!cancelled) {
          setError(true);
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
      node?.remove();
    };
  }, [attempt]);
  return (
    <div className="min-w-0 max-w-full" aria-busy={disabled || loading}>
      {loading && (
        <p role="status" className="p-3 text-xs text-muted-foreground">
          Carregando emojis...
        </p>
      )}
      {error && (
        <div role="alert" className="p-3 text-xs text-destructive">
          {"Não foi possível carregar os emojis. "}
          <button type="button" className="underline" onClick={() => setAttempt((n) => n + 1)}>
            Tentar novamente
          </button>
        </div>
      )}
      <div ref={host} className={disabled ? "pointer-events-none opacity-50" : ""} />
    </div>
  );
}
