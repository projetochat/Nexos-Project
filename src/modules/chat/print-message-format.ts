/** WhatsApp formatting for print HTML. User text is always escaped, never interpreted as HTML. */
export function formatPrintedMessage(value: string | null | undefined): string {
  const escape = (text: string) =>
    text.replace(
      /[&<>"']/g,
      (character) =>
        ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!,
    );
  const pattern = /```[\s\S]*?```|`[^`\n]+`|\*\*[^*\n]+\*\*|\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~/g;
  const render = (text: string, depth = 0): string => {
    if (depth > 8) return escape(text).replace(/\r?\n/g, "<br>");
    let result = "",
      cursor = 0;
    for (const match of text.matchAll(new RegExp(pattern.source, "g"))) {
      result += escape(text.slice(cursor, match.index)).replace(/\r?\n/g, "<br>");
      const token = match[0];
      if (token.startsWith("```"))
        result += `<pre><code>${escape(token.slice(3, -3))}</code></pre>`;
      else if (token.startsWith("`")) result += `<code>${escape(token.slice(1, -1))}</code>`;
      else {
        const double = token.startsWith("**");
        const tag = token.startsWith("*") ? "strong" : token.startsWith("_") ? "em" : "del";
        result += `<${tag}>${render(token.slice(double ? 2 : 1, double ? -2 : -1), depth + 1)}</${tag}>`;
      }
      cursor = match.index! + token.length;
    }
    return result + escape(text.slice(cursor)).replace(/\r?\n/g, "<br>");
  };
  return render(value ?? "");
}
