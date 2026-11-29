// @vitest-environment jsdom
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { WhatsAppMessageText } from "./whatsapp-message-text";
it("preserves the complete short invitation token before processing italic markers", () => {
  const url = "https://hom.trixus.com.br/c#abcd_efgh_ijklmnopqrstuvxyz0123456789ABCDEFG";
  const html = renderToStaticMarkup(<WhatsAppMessageText text={"Entrar: " + url} />);
  const host = document.createElement("div");
  host.innerHTML = html;
  expect(host.querySelectorAll("a")).toHaveLength(1);
  expect(host.querySelector("a")?.getAttribute("href")).toBe(url);
  expect(host.querySelector("em")).toBeNull();
});
it("preserves ordinary formatting and legacy invitation URLs", () => {
  const url =
    "https://hom.trixus.com.br/chamada/11111111-1111-4111-8111-111111111111#convite=abc_def_ghi";
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(
    <WhatsAppMessageText text={"*Negrito* _itálico_ " + url} />,
  );
  expect(host.querySelector("strong")?.textContent).toBe("Negrito");
  expect(host.querySelector("em")?.textContent).toBe("itálico");
  expect(host.querySelector("a")?.getAttribute("href")).toBe(url);
});
