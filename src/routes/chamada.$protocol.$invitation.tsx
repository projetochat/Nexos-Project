import { createFileRoute } from "@tanstack/react-router";
import { ShortCallInvitation } from "./c";
export const Route = createFileRoute("/chamada/$protocol/$invitation")({
  head: () => ({
    meta: [
      { name: "referrer", content: "no-referrer" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: ProtocolCallInvitation,
});
function ProtocolCallInvitation() {
  const { invitation } = Route.useParams();
  return <ShortCallInvitation key={invitation} initialToken={invitation} />;
}
