import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/licencas")({
  beforeLoad: ({ search, location }) => {
    throw redirect({
      href: "/configuracoes/licencas" + location.pathname.slice(9) + location.searchStr,
      replace: true,
    });
  },
});
