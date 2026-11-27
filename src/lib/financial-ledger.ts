import { apiRequest, type PlatformInvoice } from "./trixus-api";
export type FinancialCatalog = {
  id: string;
  kind: "CATEGORY" | "COST_CENTER" | "PAYMENT_METHOD";
  name: string;
  nature?: string | null;
};
export type FinancialCustomer = {
  id: string;
  name: string;
  isCustomer: boolean;
  isSupplier: boolean;
};
export type FinancialEntry = {
  id: string;
  requestId: string;
  number: string;
  documentNumber?: string | null;
  nature: "RECEIPT" | "EXPENSE";
  customerId: string;
  customerNameSnapshot: string;
  categoryId: string;
  categorySnapshot: string;
  costCenterId: string;
  costCenterSnapshot: string;
  paymentMethodId: string;
  paymentMethodSnapshot: string;
  subscriptionId?: string | null;
  currency: string;
  issuedAt: string;
  dueAt: string;
  competence: string;
  recurring: boolean;
  subtotalCents: number;
  discountCents: number;
  interestCents: number;
  fineCents: number;
  totalCents: number;
  paidCents?: number;
  status: string;
  notes?: string | null;
  revision: number;
  createdAt: string;
  updatedAt?: string;
  audit?: {
    createdAt: string;
    updatedAt?: string;
    createdBy?: string | null;
    updatedBy?: string | null;
  };
  history?: Array<{
    id: string;
    action: string;
    actorUserId: string;
    actorName?: string | null;
    createdAt: string;
  }>;
  attachments?: Array<{ id: string; originalName: string; mimeType: string; sizeBytes: number }>;
};
const base = "/platform/financial-ledger";
export const financialLedgerApi = {
  list: (page = 1) => apiRequest<FinancialEntry[]>(`${base}/entries?page=${page}`),
  detail: (id: string) => apiRequest<FinancialEntry>(`${base}/entries/${id}`),
  catalogs: () => apiRequest<FinancialCatalog[]>(`${base}/catalogs`),
  customers: () => apiRequest<FinancialCustomer[]>(`${base}/customers`),
  catalog: (data: Pick<FinancialCatalog, "kind" | "name"> & { nature?: string }) =>
    apiRequest<FinancialCatalog>(`${base}/catalogs`, {
      method: "POST",
      body: JSON.stringify(data),
    }),
  updateCatalog: (
    id: string,
    data: Pick<FinancialCatalog, "kind" | "name"> & { nature?: string },
  ) =>
    apiRequest<FinancialCatalog>(`${base}/catalogs/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
  save: (id: string | null, data: Record<string, unknown>) =>
    apiRequest<FinancialEntry>(`${base}/entries${id ? `/${id}` : ""}`, {
      method: id ? "PATCH" : "POST",
      body: JSON.stringify(data),
    }),
  saveInvoice: (id: string, data: Record<string, unknown>) =>
    apiRequest<PlatformInvoice>(`${base}/invoices/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
  attachInvoice: (id: string, data: { name: string; mimeType: string; base64: string }) =>
    apiRequest(`${base}/invoices/${id}/attachments`, {
      method: "POST",
      body: JSON.stringify(data),
    }),
  remove: (id: string) => apiRequest(`${base}/entries/${id}`, { method: "DELETE" }),
  attach: (id: string, data: { name: string; mimeType: string; base64: string }) =>
    apiRequest(`${base}/entries/${id}/attachments`, { method: "POST", body: JSON.stringify(data) }),
};
export type LedgerRow = {
  id: string;
  source: "entry" | "invoice";
  currency: string;
  number: string;
  name: string;
  nature: string;
  category: string;
  payment: string;
  issuedAt: string;
  dueAt: string;
  subtotalCents: number;
  discountCents: number;
  totalCents: number;
  paidCents: number;
  status: string;
  entry?: FinancialEntry;
  invoice?: PlatformInvoice;
};
export function ledgerEntryRow(entry: FinancialEntry): LedgerRow {
  return {
    id: entry.id,
    source: "entry",
    currency: entry.currency,
    number: entry.documentNumber || "Não informado",
    name: entry.customerNameSnapshot,
    nature: entry.nature,
    category: entry.categorySnapshot,
    payment: entry.paymentMethodSnapshot,
    issuedAt: entry.issuedAt,
    dueAt: entry.dueAt,
    subtotalCents: entry.subtotalCents,
    discountCents: entry.discountCents,
    totalCents: entry.totalCents,
    paidCents: entry.status === "PAID" ? entry.totalCents : (entry.paidCents ?? 0),
    status: entry.status === "OVERDUE" ? "OPEN" : entry.status,
    entry,
  };
}
export function ledgerInvoiceRow(invoice: PlatformInvoice): LedgerRow {
  const details = (invoice.financialDetails ?? {}) as Partial<FinancialEntry>;
  return {
    id: invoice.id,
    source: "invoice",
    currency: invoice.currency,
    number: details.documentNumber || invoice.number,
    name:
      details.customerNameSnapshot ??
      invoice.client?.name ??
      invoice.subscription?.client?.name ??
      invoice.tenant?.name ??
      "Não informado",
    nature: details.nature ?? "RECEIPT",
    category: details.categorySnapshot ?? "Mensalidade",
    payment: details.paymentMethodSnapshot ?? "Não informado",
    issuedAt: details.issuedAt ?? invoice.createdAt,
    dueAt: invoice.dueAt,
    subtotalCents: invoice.subtotalCents,
    discountCents: invoice.discountCents,
    totalCents: invoice.totalCents,
    paidCents: invoice.paidCents ?? 0,
    status: invoice.status === "OVERDUE" ? "OPEN" : invoice.status,
    invoice,
  };
}
