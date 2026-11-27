import { expect, it } from "vitest";
import { formatPrintedMessage } from "./print-message-format";

it("prints the signature and WhatsApp formatting without literal markers", () => {
  expect(formatPrintedMessage("*Gabriel Damacena:*\n\n_Itálico_ e ~riscado~ **negrito**")).toBe(
    "<strong>Gabriel Damacena:</strong><br><br><em>Itálico</em> e <del>riscado</del> <strong>negrito</strong>",
  );
  expect(formatPrintedMessage("*_Nome:_*")).toBe("<strong><em>Nome:</em></strong>");
});
it("escapes HTML and keeps code content literal", () => {
  expect(formatPrintedMessage('<img src=x onerror="alert(1)">')).toBe(
    "&lt;img src=x onerror=&quot;alert(1)&quot;&gt;",
  );
  expect(formatPrintedMessage("`*literal*`\n```<script>```")).toBe(
    "<code>*literal*</code><br><pre><code>&lt;script&gt;</code></pre>",
  );
  expect(formatPrintedMessage(null)).toBe("");
});
