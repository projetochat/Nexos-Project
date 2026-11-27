import { displayDateTime } from "@/lib/format";
import * as React from "react";
import {
  CalendarDays,
  FileText,
  UserRound,
  ArrowUp,
  ArrowDown,
  DollarSign,
  CreditCard,
  Clock3,
  Info,
  Building2,
} from "lucide-react";
import { Modal, Button } from "@/components/trixus-library";

export type FinancialDetailData = {
  number: string;
  audit?: {
    createdAt: string;
    updatedAt?: string;
    createdBy?: string | null;
    updatedBy?: string | null;
  };
  customer: string;
  nature: string;
  category: string;
  currency: string;
  issuedAt: string;
  dueAt: string;
  competence?: string | null;
  status: string;
  subtotal: number;
  discount: number;
  interest?: number;
  fine?: number;
  total: number;
  payment?: string;
  recurring?: boolean;
  costCenter?: string;
  notes?: string | null;
  project?: string | null;
  internalDescription?: string | null;
  tags?: string[];
  subscription?: string | null;
  paid?: number;
  coupon?: string | null;
  history: Array<{ id: string; label: string; at: string; actor?: string }>;
  attachments?: Array<{ id: string; originalName: string }>;
};
const statusLabels: Record<string, string> = {
  OPEN: "Pendente",
  PAID: "Paga",
  VOID: "Cancelada",
  OVERDUE: "Vencida",
  RELEASED: "Liberada",
  DRAFT: "Em cadastro",
};
const date = (v?: string | null) =>
  v ? v.slice(0, 10).split("-").reverse().join("/") : "Não informada";
const money = (n: number, currency: string) =>
  (n / 100).toLocaleString("pt-BR", { style: "currency", currency });
export function FinancialDetailView({
  value,
  onClose,
}: {
  value: FinancialDetailData | null;
  onClose: () => void;
  onDownload?: (id: string, name: string) => Promise<void>;
}) {
  return (
    <Modal
      open={!!value}
      onClose={onClose}
      title="Visualizar Lançamento Financeiro"
      size="md"
      className="!max-w-[38.5rem]"
      footer={
        <Button variant="secondary" size="sm" onClick={onClose}>
          Fechar
        </Button>
      }
    >
      {value && (
        <div className="financial-detail-view space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
            <span className="text-muted-foreground">
              <strong className="mr-2 text-base font-semibold text-foreground">Nro. Doc:</strong>
              {value.number}
            </span>
            <span className="ml-auto inline-flex shrink-0 items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-sm text-emerald-700">
              <span
                aria-hidden="true"
                className={`h-2.5 w-2.5 rounded-full ${value.status === "PAID" || value.status === "RELEASED" ? "bg-emerald-500" : value.status === "VOID" || value.status === "OVERDUE" ? "bg-rose-500" : "bg-amber-500"}`}
              />
              {statusLabels[value.status] ?? value.status}
            </span>
          </div>
          <div className="space-y-3">
            <DetailSection icon={FileText} title="Informações principais">
              <DetailValue label="Cliente / Fornecedor" icon={UserRound}>
                {value.customer}
              </DetailValue>
              <DetailValue
                label="Tipo de lançamento"
                mobileLabel="Tipo"
                icon={value.nature === "EXPENSE" ? ArrowDown : ArrowUp}
                iconClass={value.nature === "EXPENSE" ? "text-red-500" : "text-emerald-500"}
              >
                {value.nature === "EXPENSE" ? "Despesa" : "Receita"}
              </DetailValue>
              <DetailValue label="Natureza" icon={CalendarDays}>
                {value.category}
              </DetailValue>
              <DetailValue label="Centro de custo" icon={Building2}>
                {value.costCenter || "Não informado"}
              </DetailValue>
            </DetailSection>
            <DetailSection icon={DollarSign} title="Valores">
              {[
                ["Valor bruto", value.subtotal],
                ["Desconto", value.discount],
                ["Juros", value.interest ?? 0],
                ["Multa", value.fine ?? 0],
                ["Valor líquido", value.total],
                ["Valor pago", value.paid ?? 0],
              ].map(([label, n]) => (
                <DetailValue key={String(label)} label={String(label)}>
                  {n === undefined ? "Não informado" : money(Number(n), value.currency)}
                </DetailValue>
              ))}
            </DetailSection>
            <DetailSection icon={CalendarDays} title="Datas">
              <DetailValue label="Data de emissão" mobileLabel="Dt. Emissão">
                {date(value.issuedAt)}
              </DetailValue>
              <DetailValue label="Data de vencimento" mobileLabel="Dt. Vencimento">
                {date(value.dueAt)}
              </DetailValue>
              <DetailValue label="Competência">
                {value.competence
                  ? new Date(`${value.competence.slice(0, 7)}-15T12:00:00`).toLocaleDateString(
                      "pt-BR",
                      { month: "long", year: "numeric" },
                    )
                  : "Não informada"}
              </DetailValue>
            </DetailSection>
            <DetailSection icon={Info} title="Informações complementares">
              <DetailValue label="Forma de pagamento" icon={CreditCard}>
                {value.payment || "Não informada"}
              </DetailValue>
              <DetailValue label="Cupom">{value.coupon || "Não possui cupom"}</DetailValue>
              {value.recurring !== undefined && (
                <DetailValue label="Pagamento recorrente">
                  {value.recurring ? "Sim" : "Não"}
                </DetailValue>
              )}
              <DetailValue label="Projeto">{value.project || "Não informado"}</DetailValue>
              <DetailValue label="Tags">
                {value.tags?.length ? value.tags.join(", ") : "Não informadas"}
              </DetailValue>
              {value.subscription && (
                <DetailValue label="Assinatura">{value.subscription}</DetailValue>
              )}
            </DetailSection>
            <DetailSection icon={Clock3} title="Status e histórico">
              {value.audit && (
                <>
                  <DetailValue label="Criado em">
                    {displayDateTime(value.audit.createdAt)}
                  </DetailValue>
                  <DetailValue label="Criado por">
                    {value.audit.createdBy || "Não informado"}
                  </DetailValue>
                  <DetailValue label="Editado em">
                    {value.audit.updatedAt
                      ? displayDateTime(value.audit.updatedAt)
                      : "Não informado"}
                  </DetailValue>
                  <DetailValue label="Editado por">
                    {value.audit.updatedBy || "Não informado"}
                  </DetailValue>
                </>
              )}
              <DetailValue label="Status">{statusLabels[value.status] ?? value.status}</DetailValue>
              {[...value.history]
                .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
                .map((h) => (
                  <DetailValue key={h.id} label={h.label}>
                    <time>{displayDateTime(h.at)}</time>
                    {h.actor && <span className="ml-2">{h.actor}</span>}
                  </DetailValue>
                ))}
            </DetailSection>
            <DetailSection icon={FileText} title="Observações">
              <DetailValue label="Nota">{value.notes || "Sem observações"}</DetailValue>
            </DetailSection>
          </div>
        </div>
      )}
    </Modal>
  );
}
function DetailSection({
  icon: Icon,
  title,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="min-w-0 rounded-xl border border-border p-3">
      <h3 className="mb-3 flex items-center gap-2 !text-sm !leading-5 font-semibold">
        <Icon className="h-5 w-5 shrink-0 text-primary" />
        {title}
      </h3>
      <div className="space-y-1.5">{children}</div>
    </section>
  );
}
function DetailValue({
  label,
  mobileLabel,
  children,
  icon: Icon,
  iconClass = "",
}: {
  label: string;
  mobileLabel?: string;
  children: React.ReactNode;
  icon?: React.ComponentType<{ className?: string }>;
  iconClass?: string;
}) {
  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,42%)_minmax(0,1fr)] sm:grid-cols-[minmax(0,12.8rem)_minmax(0,1fr)] items-start gap-2 text-sm">
      <div className="flex min-w-0 items-center gap-2 py-1 text-muted-foreground">
        {Icon && <Icon className={`h-4 w-4 shrink-0 ${iconClass}`} />}
        <span>
          {mobileLabel ? (
            <>
              <span className="sm:hidden">{mobileLabel}</span>
              <span className="hidden sm:inline">{label}</span>
            </>
          ) : (
            label
          )}
        </span>
      </div>
      <div className="min-w-0 break-words rounded-md bg-control px-2 py-1 leading-5">
        {children}
      </div>
    </div>
  );
}
