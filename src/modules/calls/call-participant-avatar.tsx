import { useEffect, useState } from "react";
/** A participant's missing photo must never fall back to another participant's branding. */
export function CallParticipantAvatar({ name, src }: { name: string; src?: string | null }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  return src && !failed ? (
    <img
      src={src}
      referrerPolicy="no-referrer"
      alt={`Foto de ${name}`}
      className="size-14 rounded-full object-cover"
      onError={() => setFailed(true)}
    />
  ) : (
    <span
      aria-label={`Sem foto de ${name}`}
      className="flex size-14 items-center justify-center rounded-full bg-surface-1 text-xl font-semibold"
    >
      {name
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((word) => word[0])
        .join("")
        .toUpperCase() || "?"}
    </span>
  );
}
