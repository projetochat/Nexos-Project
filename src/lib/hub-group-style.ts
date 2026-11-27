/** Colors are scoped to grouping icons in the registrations/settings hubs. */
export function hubGroupIconColor(group: string): string {
  return (
    (
      {
        general: "text-gray-500",
        chat: "text-blue-500",
        tickets: "text-green-600",
        telemetry: "text-red-500",
        subscriptions: "text-blue-900",
      } as Record<string, string>
    )[group] ?? "text-gray-500"
  );
}
