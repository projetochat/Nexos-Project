import { it, expect, vi } from "vitest";
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: (path: string) => (options: unknown) => ({ path, options }),
  redirect: (options: unknown) => ({ options }),
}));
import { Route as legacy } from "./chat.inbox";
import { Route as conversation } from "./chat.inbox.$conversationId";
import { groupedRoutePath } from "@/lib/grouped-route-paths";
it.each(["/chat/inbox", "/chat/inbox/conversation-123"])(
  "preserva conversa e busca no redirecionamento %s",
  (path) => {
    try {
      (
        legacy.options as unknown as {
          beforeLoad: (input: { location: { pathname: string; searchStr: string } }) => void;
        }
      ).beforeLoad({ location: { pathname: path, searchStr: "?locate=ativas&tab=fila" } });
      throw new Error("redirect expected");
    } catch (error: unknown) {
      expect((error as { options: unknown }).options).toEqual({
        href: path.replace("/chat/inbox", "/chat") + "?locate=ativas&tab=fila",
        replace: true,
      });
    }
  },
);
it("preserva ID codificado no alias de conversa e normaliza links antigos", () => {
  try {
    (
      conversation.options as unknown as {
        beforeLoad: (input: {
          params: { conversationId: string };
          location: { searchStr: string };
        }) => void;
      }
    ).beforeLoad({
      params: { conversationId: "conversation/123" },
      location: { searchStr: "?locate=ativas" },
    });
    throw new Error("redirect expected");
  } catch (error: unknown) {
    expect((error as { options: { href: string } }).options.href).toBe(
      "/chat/conversation%2F123?locate=ativas",
    );
  }
  expect(groupedRoutePath("/chat/inbox/id")).toBe("/chat/id");
  expect(groupedRoutePath("/inbox/id")).toBe("/chat/id");
  expect(groupedRoutePath("/chat/historico-conversas")).toBe("/chat/historico-conversas");
});
