/** Stable Chat-wizard baseline; ordinary screen button defaults do not change it. */
export const WIZARD_CARD_SURFACE =
  "rounded-lg border border-border bg-card shadow-card sm:rounded-xl";
export function wizardButtonClassName(variant: string, size: string) {
  const sizes: Record<string, string> = {
    sm: "min-h-8 px-2.5 py-1.5 text-xs",
    md: "min-h-10 px-3 py-2 text-sm sm:px-4",
    lg: "min-h-11 px-4 py-2.5 text-sm sm:px-5 sm:text-base",
    icon: "h-9 w-9 text-sm",
  };
  const variants: Record<string, string> = {
    primary: "bg-gradient-brand text-white shadow-glow hover:brightness-110 active:brightness-95",
    secondary: "bg-secondary text-secondary-foreground border border-border hover:bg-surface-3",
    ghost: "border border-border bg-surface-2 text-foreground hover:bg-surface-3",
    outline: "border border-border bg-transparent text-foreground hover:bg-surface-2",
    destructive: "bg-destructive text-destructive-foreground hover:brightness-110",
  };
  return `inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg font-medium transition-all disabled:cursor-not-allowed disabled:opacity-50 focus:outline-none focus-visible:border-primary ${sizes[size]} ${variants[variant]}`;
}

export const WIZARD_CLOSE_BUTTON =
  "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-surface-2 p-0 text-muted-foreground transition hover:bg-surface-3 hover:text-foreground focus:outline-none focus-visible:border-primary disabled:pointer-events-none disabled:opacity-50";
export const WIZARD_MODAL = {
  widths: { sm: "max-w-sm", md: "max-w-md", lg: "max-w-2xl", xl: "max-w-6xl" },
  frame:
    "relative z-10 flex max-h-[calc(100dvh-1rem)] min-w-0 w-full flex-col overflow-hidden rounded-xl border border-border bg-card shadow-2xl sm:max-h-[calc(100dvh-2rem)] sm:rounded-2xl",
  header:
    "flex shrink-0 items-start justify-between gap-4 border-b border-border px-4 py-3 sm:gap-4 sm:px-6 sm:py-4",
  body: "min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto px-4 py-4 sm:px-6 sm:py-5",
  footer:
    "flex shrink-0 items-center justify-end gap-2 border-t border-border bg-surface-1 px-4 py-3 sm:px-6",
};
