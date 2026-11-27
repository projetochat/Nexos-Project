import { expectSourceContains } from "@/lib/testing/source-code-contract";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { sortAtendentes } from "@/lib/attendant-sort";

it("lists the administrator, active attendants and inactive attendants in that order", () => {
  const attendees = sortAtendentes([
    { nome: "Zilda", perfilKey: "agent", ativo: false },
    { nome: "Bruno", perfilKey: "agent", ativo: true },
    { nome: "Administrador", perfilKey: "tenant_admin", ativo: false },
    { nome: "Ana", perfilKey: "agent", ativo: true },
    { nome: "Caio", perfilKey: "agent", ativo: false },
  ]);

  expect(attendees.map((attendant) => attendant.nome)).toEqual([
    "Administrador",
    "Ana",
    "Bruno",
    "Caio",
    "Zilda",
  ]);
});

it("uses the official toggle to edit the attendant active status", () => {
  const source = readFileSync(new URL("./atendentes.tsx", import.meta.url), "utf8");

  expectSourceContains(source, 'import { Switch } from "@/components/ui/switch"');
  expectSourceContains(
    source,
    "onCheckedChange={(checked) => setForm({ ...form, ativo: checked })}",
  );
  expectSourceContains(source, 'membershipStatus: data.ativo === false ? "DISABLED" : "ACTIVE"');
  expectSourceContains(source, 'type="checkbox"', false);
});

it("sends the selected profile when creating an attendant without referencing an edit id", () => {
  const source = readFileSync(new URL("./atendentes.tsx", import.meta.url), "utf8");

  expectSourceContains(source, "roleId: data.perfilId");
  expectSourceContains(
    source,
    "atendentes.find((atendente) => atendente.id === id)?.perfilId",
    false,
  );
});

it("uses the standard grid header and compact integrated footer", () => {
  const source = readFileSync(new URL("./atendentes.tsx", import.meta.url), "utf8");

  expectSourceContains(
    source,
    'className={viewMode === "list" ? "hidden overflow-hidden p-0 md:block" : "hidden"}',
  );
  expectSourceContains(
    source,
    '<DataTableHead className="border-b border-border bg-surface-2 text-left text-xs uppercase tracking-widest text-muted-foreground">',
  );
  expectSourceContains(
    source,
    "<GridPaginationFooter visible={num(paginated.length)} total={num(filtered.length)}",
  );
  expectSourceContains(source, 'pageSizeLabel="Registros por página"');
  const footer = readFileSync(
    new URL("../components/grid-pagination-footer.tsx", import.meta.url),
    "utf8",
  );
  expectSourceContains(footer, "data-listing-footer");
  expectSourceContains(footer, "!h-6 !min-h-6 !w-full");
  expect(footer.match(/className="!h-7 !min-h-7 !w-7 !p-0"/g)).toHaveLength(2);
});

it("reserva espaço suficiente para todas as ações da grade", () => {
  const source = readFileSync(new URL("./atendentes.tsx", import.meta.url), "utf8");

  expectSourceContains(source, '<div className="overflow-x-auto">');
  expectSourceContains(source, 'className="w-full min-w-[1100px] table-fixed text-sm"');
  expectSourceContains(
    source,
    'className="w-[16%] rounded-tr-lg px-2 py-3 text-center font-medium"',
  );
  expectSourceContains(source, 'className="mx-auto flex w-full max-w-[156px] justify-end gap-1"');
  expectSourceContains(source, 'size="icon"');
  expectSourceContains(source, "<RecordActionGroup>");
});

it("alinha as ações sem oferecer bloqueio ou desbloqueio", () => {
  const source = readFileSync(new URL("./atendentes.tsx", import.meta.url), "utf8");

  expectSourceContains(source, 'className="mx-auto flex w-full max-w-[156px] justify-end gap-1"');
  expectSourceContains(source, 'title={a.ativo ? "Bloquear" : "Desbloquear"}', false);
  expectSourceContains(source, "Bloquear Atendente?", false);
  expectSourceContains(source, "ariaLabel={`Excluir ${a.nome}`}");
});

it("separa as ações por uma linha no card mobile", () => {
  const source = readFileSync(new URL("./atendentes.tsx", import.meta.url), "utf8");
  const cardStart = source.indexOf("const renderAttendantCard = (a: Atendente) =>");
  const paginationStart = source.indexOf("const paginationControls =", cardStart);
  const attendantCard = source.slice(cardStart, paginationStart);

  expectSourceContains(
    attendantCard,
    '<RecordCard key={a.id} padding={false} className="overflow-hidden">',
  );
  expectSourceContains(
    attendantCard,
    '<RecordCardSection className="flex min-w-0 items-center gap-3 p-4">',
  );
  expectSourceContains(attendantCard, '<div className="ml-auto shrink-0 self-start">');
  expectSourceContains(attendantCard, '<Badge tone={a.ativo ? "success" : "destructive"}>');
  expectSourceContains(attendantCard, '{a.ativo ? "Ativo" : "Inativo"}');
  expectSourceContains(
    attendantCard,
    '<RecordCardFooter data-record-actions className="mx-4 flex justify-end gap-1 border-t border-border py-2">',
  );
  expectSourceContains(source, '<div className="space-y-3 md:hidden">');
  expectSourceContains(source, "{!isLoading && paginated.map(renderAttendantCard)}");
});

it("alterna entre cards e lista de atendentes no desktop", () => {
  const source = readFileSync(new URL("./atendentes.tsx", import.meta.url), "utf8");

  expectSourceContains(source, 'useState<AttendantViewMode>("list")');
  expectSourceContains(source, 'aria-label="Visualização de atendentes"');
  expectSourceContains(source, 'aria-label="Visualizar atendentes em cards"');
  expectSourceContains(source, 'aria-label="Visualizar atendentes em lista"');
  expectSourceContains(source, '<PresentationToggleButton mode="cards"');
  expectSourceContains(source, '<PresentationToggleButton mode="list"');
  expectSourceContains(source, '{viewMode === "cards" && (');
  expectSourceContains(source, 'className="grid gap-3 md:grid-cols-3 2xl:grid-cols-4"');
  expectSourceContains(
    source,
    'className={viewMode === "list" ? "hidden overflow-hidden p-0 md:block" : "hidden"}',
  );
  expect(source.match(/\{paginationControls\}/g)).toHaveLength(3);
  expectSourceContains(source, "<GridPaginationFooter");
});
