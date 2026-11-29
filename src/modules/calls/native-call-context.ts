import { createContext, useContext } from "react";
export type PreparedCallInvitation = { mode: "AUDIO" | "VIDEO"; requestToken: string };
export type CreatedCallInvitation = {
  id: string;
  inviteToken: string;
  inviteUrl: string;
  inviteStatus?: string;
  inviteError?: string | null;
};
export const NativeCallContext = createContext<{
  available: boolean;
  send: (conversationId: string, draft: PreparedCallInvitation) => Promise<void>;
  mount: (
    conversationId: string,
    node: HTMLElement,
    contactAvatarUrl?: string | null,
  ) => () => void;
}>({
  available: false,
  send: async () => {
    throw new Error("Chamadas indisponíveis.");
  },
  mount: () => () => {},
});
export function useNativeCallHost() {
  return useContext(NativeCallContext);
}
export function prepareCallInvitation(): PreparedCallInvitation {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return {
    mode: "VIDEO",
    requestToken: btoa(String.fromCharCode(...bytes))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, ""),
  };
}
