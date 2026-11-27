/** Keep the Header outside the content scroller, including after modal focus changes.
 * overflow-clip prevents the frame becoming a programmatically scrollable ancestor.
 * The main content owns scrolling and must be allowed to shrink in the flex column.
 */
export const SHELL_COLUMN_CLASS = "flex min-h-0 min-w-0 flex-1 flex-col overflow-clip";
export const SHELL_SCROLL_CONTENT_CLASS =
  "min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain animate-fade-in-soft";
export const SHELL_FULL_CONTENT_CLASS =
  "min-h-0 min-w-0 flex-1 overflow-hidden animate-fade-in-soft";
