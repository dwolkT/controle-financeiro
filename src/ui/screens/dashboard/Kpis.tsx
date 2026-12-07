import type { Totals } from '../../../domain/flows';
import type { PlannedTotals } from '../../../domain/budget';
import { fmtMoney } from '../../../domain/money';
import { t } from '../../../i18n/pt-BR';

/** Faixa de KPIs (6.2): Receitas, Despesas, Investido líquido e Saldo (preenchido com a cor de destaque). */
export function Kpis({ tot, plan }: { tot: Totals; plan: PlannedTotals | null }) {
  const item = (k: string, v: number, cls: string, sub?: string) => (
    <div class={`kpi ${cls}`} data-testid={`kpi-${cls}`}>
      <div class="k">{k}</div>
      <div class="v" title={fmtMoney(v)}>{fmtMoney(v)}</div>
      <div class="s">{sub ?? ' '}</div>
    </div>
  );
  const pl = (v: number | undefined) => (plan ? `${t.kpi.planned.toLowerCase()} ${fmtMoney(v ?? 0)}` : t.kpi.noBudget);
  const planned = [plan ? pl(plan.balance) : '', tot.plannedCount ? t.kpi.plannedIncluded(tot.plannedCount) : ''].filter(Boolean).join(' · ') || undefined;
  return (
    <section class="kpis" aria-label="Resumo do período">
      {item(t.kpi.income, tot.income, 'income', pl(plan?.income))}
      {item(t.kpi.expense, tot.expense, 'expense', pl(plan?.expense))}
      {item(t.kpi.invested, tot.investedNet, 'invested', pl(plan?.investment))}
      {item(t.kpi.balance, tot.balance, 'balance', planned)}
    </section>
  );
}
