import { Play, PauseCircle, Clock, UserPlus } from "lucide-react";
import { NOTIFICATION_QUEUES } from "@/lib/inbox-notification-sound";
import type { QueueId } from "@/lib/queue-prefs";
import { Switch } from "./ui/switch";

const queueIcons = { ativas: Play, standby: PauseCircle, fila: Clock, leads: UserPlus };

export function NotificationQueueToggles({
  enabled,
  selected,
  onChange,
}: {
  enabled: boolean;
  selected: QueueId[];
  onChange: (queues: QueueId[]) => void;
}) {
  return (
    <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
      {[...NOTIFICATION_QUEUES]
        .sort((a, b) => {
          const order = ["ativas", "standby", "fila", "leads"];
          return order.indexOf(a.id) - order.indexOf(b.id);
        })
        .map(({ id, label }) => {
          const Icon = queueIcons[id];
          return (
            <label
              key={id}
              className="flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-lg border border-border bg-control px-3 py-2 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50"
            >
              <span className="flex items-center gap-2 text-sm">
                <Icon aria-hidden="true" className="h-4 w-4 shrink-0" />
                {label}
              </span>
              <Switch
                checked={selected.includes(id)}
                disabled={!enabled}
                aria-label={`Receber avisos em ${label}`}
                onCheckedChange={(checked) =>
                  onChange(checked ? [...selected, id] : selected.filter((queue) => queue !== id))
                }
              />
            </label>
          );
        })}
    </div>
  );
}
