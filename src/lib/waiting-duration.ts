/** Human-readable elapsed waiting time, retaining remaining hours and minutes. */
export function formatWaitingDuration(minutes: number): string {
  const total = Number.isFinite(minutes) ? Math.max(0, Math.floor(minutes)) : 0;
  const days = Math.floor(total / 1440);
  const hours = Math.floor((total % 1440) / 60);
  const rest = total % 60;
  const time = [hours ? `${hours}h` : "", rest ? `${rest} min` : ""].filter(Boolean).join(" e ");
  if (days) return `${days} ${days === 1 ? "dia" : "dias"}${time ? `, ${time}` : ""}`;
  return time || "0 min";
}
