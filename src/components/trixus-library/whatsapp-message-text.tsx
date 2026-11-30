import * as React from "react";
export function WhatsAppMessageText({ text }: { text: string }) {
  const parts = text.split(
    /(https?:\/\/[^\s<>]+|\*\*[^*\n](?:[\s\S]*?[^*\n])?\*\*|\*[^*\n]+?\*|_[^_\n]+?_|~[^~\n]+?~|```[\s\S]*?```|`[^`\n]+`)/gi,
  );
  return (
    <>
      {parts.map((part, index) => {
        if (!part) return null;
        if (/^https?:\/\//i.test(part))
          return (
            <a
              key={index}
              href={part}
              target="_blank"
              rel="noopener noreferrer"
              className="underline underline-offset-2"
            >
              {part}
            </a>
          );
        if (part.startsWith("**") && part.endsWith("**")) {
          return (
            <strong key={index}>
              <WhatsAppMessageText text={part.slice(2, -2)} />
            </strong>
          );
        }
        if (part.startsWith("*") && part.endsWith("*")) {
          return (
            <strong key={index}>
              <WhatsAppMessageText text={part.slice(1, -1)} />
            </strong>
          );
        }
        if (part.startsWith("_") && part.endsWith("_")) {
          return (
            <em key={index}>
              <WhatsAppMessageText text={part.slice(1, -1)} />
            </em>
          );
        }
        if (part.startsWith("~") && part.endsWith("~")) {
          return (
            <del key={index}>
              <WhatsAppMessageText text={part.slice(1, -1)} />
            </del>
          );
        }
        if (part.startsWith("```") && part.endsWith("```")) {
          return <code key={index}>{part.slice(3, -3)}</code>;
        }
        if (part.startsWith("`") && part.endsWith("`")) {
          return <code key={index}>{part.slice(1, -1)}</code>;
        }
        const linkParts = part.split(/(https?:\/\/[^\s<>]+)/gi);
        return (
          <React.Fragment key={index}>
            {linkParts.map((linkPart, linkIndex) =>
              /^https?:\/\//i.test(linkPart) ? (
                <a
                  key={linkIndex}
                  href={linkPart}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline underline-offset-2"
                >
                  {linkPart}
                </a>
              ) : (
                <React.Fragment key={linkIndex}>{linkPart}</React.Fragment>
              ),
            )}
          </React.Fragment>
        );
      })}
    </>
  );
}
