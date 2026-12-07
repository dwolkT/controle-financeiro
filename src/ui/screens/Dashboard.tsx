import { useMemo, useState } from 'preact/hooks';
import type { Transaction } from '../../domain/types';
import { totals } from '../../domain/flows';
import { breakdown, trend } from '../../domain/dashboard';
import { bulkDelete, filterTx, undelete } from '../../domain/transactions';
import { nowIso } from '../../domain/ids';
import { calendar, catIndex, categories, liveAccounts, period, periodBudget, save, toast, transactions } from '../state';
import { budgeted, plannedTotals } from '../../domain/budget';
import { ask } from '../components/Confirm';
import { PeriodBar } from '../components/PeriodBar';
import { Kpis } from './dashboard/Kpis';
import { Breakdown } from './dashboard/Breakdown';
import { Trend } from './dashboard/Trend';
import { TxTable } from './dashboard/TxTable';
import { TxForm } from './dashboard/TxForm';
import { t } from '../../i18n/pt-BR';

export function Dashboard() {
  const idx = catIndex.value, cal = calendar.value, key = period.value, all = transactions.value;
  const periodTxs = useMemo(() => filterTx(all, { period: key }, idx, cal), [all, key, idx, cal]);
  const tot = useMemo(() => totals(periodTxs, idx), [periodTxs, idx]);
  const bud = periodBudget.value;
  const blocks = useMemo(() => breakdown(periodTxs, categories.value, idx, budgeted(bud, key)), [periodTxs, categories.value, idx, bud, key]);
  const plan = useMemo(() => plannedTotals(bud, key, idx), [bud, key, idx]);
  const points = useMemo(() => trend(all, idx, cal, key), [all, idx, cal, key]);
  const [editing, setEditing] = useState<Transaction | 'new' | null>(null);

  const add = () => { if (!liveAccounts.value.length) toast(t.tx.noAccounts, { kind: 'error' }); else setEditing('new'); };
  async function remove(tx: Transaction) {
    if (!(await ask(t.tx.confirmDelete(1), { title: t.tx.delete, ok: t.tx.delete, danger: true }))) return;
    const changed = bulkDelete([tx], new Set([tx.id]), nowIso());
    if (await save('transactions', changed)) {
      setEditing(null);
      toast(t.tx.deleted(1), { undo: () => { save('transactions', changed.map(c => undelete(c, nowIso()))); } });
    }
  }

  return (
    <div class="stack">
      <PeriodBar />
      <Kpis tot={tot} plan={plan} />
      <div class="grid2">
        <Breakdown blocks={blocks} />
        <Trend points={points} />
      </div>
      <TxTable periodTxs={periodTxs} onEdit={setEditing} onAdd={add} />
      {editing && <TxForm tx={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} onDelete={remove} />}
    </div>
  );
}
