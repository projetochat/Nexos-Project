/** Standard screen subtitle; pagination and KPI labels have their own contracts. */
export function recordCountLabel(total: number) {
  return `${new Intl.NumberFormat("pt-BR").format(total)} ${total === 1 ? "registro" : "registros"}.`;
}
