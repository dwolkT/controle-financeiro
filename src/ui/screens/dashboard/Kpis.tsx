import type { Totals } from '../../../domain/flows';
import { fmtMoney } from '../../../domain/money';
import { t } from '../../../i18n/pt-BR';

/** Faixa de KPIs (6.2): Receitas, Despesas, Investido líquido e Saldo (preenchido com a cor de destaque). */
export function Kpis({ tot }: { tot: Totals }) {
  const item = (k: string, v: number, cls: string, sub?: string) => (
    <div class={`kpi ${cls}`} data-testid={`kpi-${cls}`}>
      <div class="k">{k}</div>
      <div class="v" title={fmtMoney(v)}>{fmtMoney(v)}</div>
      <div class="s">{sub ?? ' '}</div>
    </div>
  );
  const planned = tot.plannedCount ? t.kpi.plannedIncluded(tot.plannedCount) : undefined;
  return (
    <section class="kpis" aria-label="Resumo do período">
      {item(t.kpi.income, tot.income, 'income')}
      {item(t.kpi.expense, tot.expense, 'expense')}
      {item(t.kpi.invested, tot.investedNet, 'invested')}
      {item(t.kpi.balance, tot.balance, 'balance', planned)}
    </section>
  );
}
