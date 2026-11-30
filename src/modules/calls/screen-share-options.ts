/** Prefer the entire-screen pane where supported; the browser still owns source selection. */
export const screenShareOptions: DisplayMediaStreamOptions = {
  video: { displaySurface: "monitor" },
  audio: false,
};
