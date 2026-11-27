export function displayDateValue(value: string, withTime: boolean) {
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(value);
  return match
    ? `${match[3]}/${match[2]}/${match[1]}${withTime ? ` ${match[4] ?? "00"}:${match[5] ?? "00"}` : ""}`
    : value;
}

export function maskDateValue(value: string, withTime: boolean) {
  const digits = value.replace(/\D/g, "").slice(0, withTime ? 12 : 8);
  return (
    digits.slice(0, 2) +
    (digits.length > 2 ? "/" + digits.slice(2, 4) : "") +
    (digits.length > 4 ? "/" + digits.slice(4, 8) : "") +
    (digits.length > 8 ? " " + digits.slice(8, 10) : "") +
    (digits.length > 10 ? ":" + digits.slice(10, 12) : "")
  );
}

export function parseDateValue(value: string, withTime: boolean) {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})(?: (\d{2}):(\d{2}))?$/.exec(value);
  if (!match || (withTime && !match[4])) return null;
  const [, d, m, y, h = "00", min = "00"] = match;
  if (+y < 1) return null;
  const date = new Date(0);
  date.setFullYear(+y, +m - 1, +d);
  date.setHours(+h, +min, 0, 0);
  if (
    date.getFullYear() !== +y ||
    date.getMonth() !== +m - 1 ||
    date.getDate() !== +d ||
    date.getHours() !== +h ||
    date.getMinutes() !== +min
  )
    return null;
  return `${y}-${m}-${d}${withTime ? `T${h}:${min}` : ""}`;
}
