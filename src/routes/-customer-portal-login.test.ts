import { expectSourceContains } from "@/lib/testing/source-code-contract";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const portalSource = readFileSync(new URL("./login_.portal-cliente.tsx", import.meta.url), "utf8");
const internalSource = readFileSync(new URL("./login.tsx", import.meta.url), "utf8");
const routeTreeSource = readFileSync(new URL("../routeTree.gen.ts", import.meta.url), "utf8");
const portalTicketsSource = readFileSync(
  new URL("./portal-cliente_.chamados.tsx", import.meta.url),
  "utf8",
);

describe("login exclusivo do Portal do Cliente", () => {
  it("possui rota, conteúdo e campos próprios do portal", () => {
    expectSourceContains(portalSource, 'createFileRoute("/login_/portal-cliente")');
    expectSourceContains(routeTreeSource, "path: '/login/portal-cliente'");
    expectSourceContains(portalSource, "Bem-vindo ao");
    expectSourceContains(portalSource, "Portal do Cliente");
    expectSourceContains(portalSource, '<PortalField label="Login" htmlFor="portal-login">');
    expectSourceContains(portalSource, 'placeholder="Informe seu usuário"');
    expectSourceContains(portalSource, "Entrar no Portal");
    expectSourceContains(portalSource, "V 1.0");
    expectSourceContains(portalSource, "Ambiente seguro e exclusivo para clientes TRIXUS.", false);
    expectSourceContains(portalSource, "signInCustomerPortal");
    expectSourceContains(portalSource, "selectCustomerPortal");
    expectSourceContains(portalSource, "setError(message);");
    expectSourceContains(portalSource, "toast.error(message);", false);
  });

  it("usa apresentação própria, responsiva e ícones Lucide", () => {
    expectSourceContains(portalSource, "lg:grid-cols-");
    expectSourceContains(portalSource, "min-h-dvh");
    expectSourceContains(portalSource, "Headphones");
    expectSourceContains(portalSource, "ClipboardList");
    expectSourceContains(portalSource, "BarChart3");
    expectSourceContains(portalSource, "EyeOff");
    expectSourceContains(
      portalSource,
      'className="mt-3 hidden max-w-xl text-base leading-relaxed text-slate-600 sm:block sm:text-lg"',
    );
    expectSourceContains(
      portalSource,
      'className="mx-auto mb-6 h-auto w-44 object-contain sm:w-52 lg:mx-0 lg:mb-10 lg:w-64"',
    );
    expectSourceContains(
      portalSource,
      'className="mt-7 hidden max-w-xl grid-cols-3 gap-3 sm:grid sm:gap-5 lg:mt-10"',
    );
    expectSourceContains(portalSource, "content-start items-start gap-3 px-5 pb-8 pt-20");
    expectSourceContains(
      portalSource,
      "Entre com as credenciais vinculadas ao seu acesso externo.",
      false,
    );
  });

  it("usa no convite a tela centralizada de ativação aprovada", () => {
    expectSourceContains(portalSource, "function CustomerPortalActivationPage(");
    expectSourceContains(portalSource, "Ativar meu acesso");
    expectSourceContains(portalSource, "Você recebeu um convite para o portal da");
    expectSourceContains(portalSource, '<ActivationInfoRow icon={UserRound} label="Nome"');
    expectSourceContains(portalSource, '<ActivationInfoRow icon={AtSign} label="Login"');
    expectSourceContains(portalSource, "value={activationLogin(preview)}");
    expectSourceContains(portalSource, "icon={BadgeCheck}");
    expectSourceContains(portalSource, 'label="Perfil"');
    expectSourceContains(portalSource, "value={activationProfileLabel(preview.profile)}");
    expectSourceContains(portalSource, 'COLLABORATOR: "Colaborador"');
    expectSourceContains(portalSource, 'MANAGER: "Gerente"');
    expectSourceContains(portalSource, 'FULL_ACCESS: "Acesso Full"');
    expectSourceContains(portalSource, 'label="Departamento"');
    expectSourceContains(portalSource, 'label="Filial"');
    expectSourceContains(
      portalSource,
      "Após ativar, você poderá abrir e acompanhar seus chamados.",
    );
    expectSourceContains(
      portalSource,
      'className="relative flex min-h-dvh items-center justify-center overflow-hidden bg-white',
    );
    expectSourceContains(portalSource, "max-w-[466px]");
  });

  it("mantém o login administrativo sem conteúdo ou credenciais do portal", () => {
    expectSourceContains(internalSource, 'createFileRoute("/login")');
    expectSourceContains(
      internalSource,
      ">\n                    E-mail\n                  </label>",
    );
    expectSourceContains(internalSource, 'placeholder="email@exemplo.com"');
    expectSourceContains(internalSource, "signInCustomerPortal", false);
    expectSourceContains(internalSource, "Entrar no Portal", false);
  });

  it("direciona o portal para uma rota exclusiva que reutiliza a tela de chamados", () => {
    expectSourceContains(portalSource, "CUSTOMER_PORTAL_TICKETS_PATH");
    expectSourceContains(portalSource, 'to: "/chamados"', false);
    expectSourceContains(portalTicketsSource, 'createFileRoute("/portal-cliente_/chamados")');
    expectSourceContains(
      portalTicketsSource,
      '<ChamadosPage mode="customer_portal" search={Route.useSearch()} />',
    );
    expectSourceContains(routeTreeSource, "path: '/portal-cliente/chamados'");
  });
});
