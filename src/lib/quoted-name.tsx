import * as React from "react";

/** Emphasize quoted labels without interpreting HTML or changing the message. */
export function emphasizeQuotedNames(text: React.ReactNode): React.ReactNode {
  if (typeof text !== "string") return text;
  const pattern = /"([^"\n]+)"|“([^”\n]+)”/g;
  const parts: React.ReactNode[] = [];
  let previous = 0;
  for (const match of text.matchAll(pattern)) {
    const index = match.index!;
    parts.push(text.slice(previous, index));
    parts.push(
      <React.Fragment key={index}>
        {match[0][0]}
        <strong>{match[1] ?? match[2]}</strong>
        {match[0].at(-1)}
      </React.Fragment>,
    );
    previous = index + match[0].length;
  }
  return parts.length ? [...parts, text.slice(previous)] : text;
}
