/** Pointer-only detents keep common chart angles easy to select. */
export function snapDashboardAngle(value: number): number {
  const bounded = Math.max(-90, Math.min(90, Math.round(value)));
  return [-90, -45, 0, 45, 90].find((point) => Math.abs(point - bounded) <= 4) ?? bounded;
}
