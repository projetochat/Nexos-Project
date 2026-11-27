import { expectSourceContains } from "@/lib/testing/source-code-contract";
import { readUiContractSource as readFileSync } from "@/lib/testing/read-ui-contract-source";
import { describe, expect, it } from "vitest";

const profilesSource = readFileSync(new URL("./perfis.tsx", import.meta.url), "utf8");
const departmentsSource = readFileSync(new URL("./departamentos.tsx", import.meta.url), "utf8");
const uiKitSource = readFileSync(new URL("../components/ui-kit.tsx", import.meta.url), "utf8");
const messageEditorSource = readFileSync(
  new URL("../components/greeting-message-editor.tsx", import.meta.url),
  "utf8",
);

describe("visualização protegida do perfil Administrador", () => {
  it("apresenta todo o catálogo e todos os escopos elegíveis como selecionados", () => {
    const administratorScopes = profilesSource.slice(
      profilesSource.indexOf("function administratorChatScopes"),
      profilesSource.indexOf("function duplicateRoleDraft"),
    );

    expectSourceContains(administratorScopes, 'connection.status === "connected"');
    expectSourceContains(administratorScopes, 'connection.status === "disconnected"');
    expectSourceContains(
      administratorScopes,
      "connection.departments.map((department) => department.id)",
    );
    expectSourceContains(profilesSource, "initial && !clone && isAdministratorRole(initial)");
    expectSourceContains(profilesSource, "permissionGroups.flatMap((group)");
    expectSourceContains(profilesSource, "chatScopes: visibleChatScopes");
    expectSourceContains(profilesSource, "active: isAdministrator || clone ? true");
  });
});

describe("encerramento por inatividade do Departamento", () => {
  it("usa o editor de mensagens, sinaliza a obrigatoriedade na borda e simplifica o texto", () => {
    expectSourceContains(departmentsSource, "<GreetingMessageEditor");
    expectSourceContains(departmentsSource, "showAttachment={false}");
    expectSourceContains(departmentsSource, "showEmoji");
    expectSourceContains(departmentsSource, "maxLength={4000}");
    expectSourceContains(
      departmentsSource,
      "Encerra o atendimento quando o cliente não responde ao atendente.",
      false,
    );

    const editorPosition = departmentsSource.indexOf("<GreetingMessageEditor");
    const invalidPosition = departmentsSource.indexOf(
      "invalid={inactivityErrors.message}",
      editorPosition,
    );
    expect(invalidPosition).toBeGreaterThan(editorPosition);
    expectSourceContains(departmentsSource, 'role="alert"', false);
  });

  it("mantém o relógio em azul escuro e o editor configurável sem alterar o padrão existente", () => {
    expectSourceContains(
      departmentsSource,
      '<Clock3 className="h-5 w-5 text-blue-700 dark:text-blue-300" />',
    );
    expectSourceContains(messageEditorSource, "maxLength = 1000");
    expectSourceContains(messageEditorSource, "rows = 6");
    expectSourceContains(messageEditorSource, "maxLength={maxLength}");
    expectSourceContains(messageEditorSource, "rows={rows}");
  });

  it("marca os campos condicionais como obrigatórios e mantém o aviso azul do prazo", () => {
    expectSourceContains(departmentsSource, '<Field label="Tempo sem resposta do cliente *">');
    expectSourceContains(departmentsSource, 'className="w-full"');
    expectSourceContains(departmentsSource, '<Field label="Mensagem *">');
    expectSourceContains(departmentsSource, "data-department-inactivity-notice");
    expectSourceContains(
      departmentsSource,
      "O prazo começa após a mensagem do atendente. Se o cliente responder, a contagem é",
    );
    expectSourceContains(departmentsSource, "bg-blue-50");
    expectSourceContains(departmentsSource, "px-3 py-2 text-xs text-blue-700");
  });
});

describe("padding dos cards", () => {
  it("usa 16px nos quatro lados e mantém as ações do Departamento acima do rodapé", () => {
    expectSourceContains(uiKitSource, '${padding ? "p-4" : ""}');
    expectSourceContains(uiKitSource, 'padding ? "p-4 sm:p-6"', false);
    expectSourceContains(
      departmentsSource,
      'className="mt-auto flex min-h-11 items-end justify-end border-t border-border pt-3"',
    );
  });
});
