import { createContext } from "react";
/** Maximization is bounded by the conversation; browser fullscreen remains separate. */
export const CallWindowMaximizeContext = createContext<(() => void) | null>(null);
