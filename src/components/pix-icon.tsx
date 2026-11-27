import type { SVGProps } from "react";

/** Símbolo PIX vetorial, reutilizável nos meios de pagamento. */
export function PixIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg width="16" height="16" viewBox="0 0 512 512" fill="#77B6A8"
      aria-hidden="true" {...props}>
      <path d="M103 120 197 24C229-8 280-8 313 24l95 96h-15c-24 0-42 10-59 27l-70 70c-7 7-16 8-23 1l-72-72c-17-17-35-26-58-26Z" />
      <path d="m103 392 94 96c32 32 83 32 116 0l95-96h-15c-24 0-42-10-59-27l-70-70c-7-7-16-8-23-1l-72 72c-17 17-35 26-58 26Z" />
      <path d="M81 143h30c18 0 31 7 44 20l71 71c16 16 39 16 55 0l71-71c13-13 26-20 44-20h34l58 58c32 32 32 78 0 110l-58 58h-34c-18 0-31-7-44-20l-71-71c-16-16-39-16-55 0l-71 71c-13 13-26 20-44 20H81l-57-58c-32-32-32-78 0-110Z" />
    </svg>
  );
}
