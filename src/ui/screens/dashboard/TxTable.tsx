import { useMemo, useState } from 'preact/hooks';
import type { Id, Transaction } from '../../../domain/types';
import { bulkDelete, bulkMove, bulkShared, filterTx, setCategory, sortTx, undelete, type SortKey } from '../../../domain/transactions';
import { isShared, subcategoriesOf, topCategories } from '../../../domain/categories';
import { fmtDayMonth } from '../../../domain/dates';
import { fmtMoney } from '../../../domain/money';
import { nowIso } from '../../../domain/ids';
import { accName, calendar, catIndex, liveAccounts, liveCategories, save, toast, wipeAll } from '../../state';
import { ask } from '../../components/Confirm';
import { afterWipe, syncState } from '../../sync';
import { t } from '../../../i18n/pt-BR';

const PAGE = 200;

/** Lançamentos do período: busca, filtros, ordenação, edição de categoria na linha e ações em lote. */
export function TxTable({ periodTxs, onEdit, onAdd }: { periodTxs: Transaction[]; onEdit: (t: Transaction) => void; onAdd: () => void }) {
  const idx = catIndex.value;
  const cats = liveCategories.value;
  const accs = liveAccounts.value;
  const names = accName.value;
  const [search, setSearch] = useState('');
  const [catF, setCatF] = useState('');
  const [accF, setAccF] = useState('');
  const [onlyShared, setOnlyShared] = useState(false);
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' }>({ key: 'date', dir: 'desc' });
  const [limit, setLimit] = useState(PAGE);
  const [sel, setSel] = useState<Set<Id>>(new Set());
  const [moveTo, setMoveTo] = useState('');

  const rows = useMemo(() => sortTx(
    filterTx(periodTxs, { search, categoryId: catF || undefined, accountId: accF || undefined, onlyShared }, idx, calendar.value),
    sort.key, sort.dir, idx), [periodTxs, search, catF, accF, onlyShared, sort, idx]);
  const shown = rows.slice(0, limit);
  const selIds = new Set([...sel].filter(id => rows.some(r => r.id === id)));
  const allShown = shown.length > 0 && shown.every(r => selIds.has(r.id));
  const filtering = !!(search || catF || accF || onlyShared);

  const toggle = (id: Id) => setSel(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const toggleAll = () => setSel(allShown ? new Set() : new Set(shown.map(r => r.id)));
  const by = (key: SortKey) => setSort(s => ({ key, dir: s.key === key && s.dir === 'desc' ? 'asc' : 'desc' }));
  const ariaSort = (key: SortKey) => sort.key === key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined;
  const all = periodTxs;   // os registros completos (para pegar a versão anterior no Desfazer)
  const prevOf = (changed: Transaction[]) => {
    const byId = new Map(all.map(x => [x.id, x]));
    return changed.map(c => ({ ...byId.get(c.id)!, updated_at: nowIso() }));
  };

  async function editCat(tx: Transaction, catId: Id, subId: Id | null) {
    await save('transactions', [setCategory(tx, catId, subId, idx, nowIso())]);
  }
  async function doMove() {
    if (!moveTo) return;
    const changed = bulkMove(all, selIds, moveTo, nowIso());
    const before = prevOf(changed);
    if (await save('transactions', changed)) {
      setSel(new Set()); setMoveTo('');
      toast(t.tx.moved(changed.length), { undo: () => { save('transactions', before); } });
    }
  }
  async function doDelete(ids = selIds) {
    if (!(await ask(t.tx.confirmDelete(ids.size), { title: t.tx.delete, ok: t.tx.delete, danger: true }))) return;
    const changed = bulkDelete(all, ids, nowIso());
    if (await save('transactions', changed)) {
      setSel(new Set());
      toast(t.tx.deleted(changed.length), { undo: () => { save('transactions', changed.map(c => undelete(c, nowIso()))); } });
    }
  }
  async function doShared(v: boolean) {
    const changed = bulkShared(all, selIds, v, nowIso());
    const before = prevOf(changed);
    if (await save('transactions', changed)) {
      setSel(new Set());
      toast(t.tx.sharedSet(changed.length, v), { undo: () => { save('transactions', before); } });
    }
  }
  async function doClearAll() {
    const synced = !!syncState.value.user;
    if (!(await ask(synced ? `${t.tx.confirmClearAll} ${t.sync.wipeNote}` : t.tx.confirmClearAll, { title: t.tx.clearAll, ok: t.tx.clearAll, danger: true }))) return;
    await wipeAll();
    await afterWipe();
    toast(t.tx.cleared);
  }

  const Th = ({ k, label, cls = '' }: { k: SortKey; label: string; cls?: string }) => (
    <th class={cls} aria-sort={ariaSort(k)}><button type="button" onClick={() => by(k)} aria-label={t.tx.sortBy(label)}>{label}{sort.key === k ? (sort.dir === 'asc' ? ' ↑' : ' ↓') : ''}</button></th>
  );

  return (
    <section class="card" aria-labelledby="tx-h">
      <div class="card-head">
        <h2 id="tx-h">{t.tx.title} <span class="muted num" style={{ fontSize: '.85rem' }}>{t.tx.count(shown.length, rows.length)}</span></h2>
        <button type="button" class="btn primary" onClick={onAdd}>{t.tx.add}</button>
      </div>
      <div class="filters">
        <input class="input" type="search" placeholder={t.tx.search} aria-label={t.tx.search} value={search} onInput={e => { setSearch(e.currentTarget.value); setLimit(PAGE); }} />
        <select class="input" aria-label={t.tx.category} value={catF} onChange={e => setCatF(e.currentTarget.value)}>
          <option value="">{t.tx.allCategories}</option>
          {topCategories(cats).map(c => [<option value={c.id}>{c.name}</option>, ...subcategoriesOf(cats, c.id).map(s => <option value={s.id}>{'  '}{s.name}</option>)])}
        </select>
        <select class="input" aria-label={t.tx.account} value={accF} onChange={e => setAccF(e.currentTarget.value)}>
          <option value="">{t.tx.allAccounts}</option>
          {accs.map(a => <option value={a.id}>{a.name}</option>)}
        </select>
        <label class="check"><input type="checkbox" checked={onlyShared} onChange={e => setOnlyShared(e.currentTarget.checked)} />{t.tx.onlyShared}</label>
      </div>

      {!rows.length ? <p class="empty">{filtering ? t.tx.emptyFilter : t.tx.empty}</p> : (
        <div class="tx-wrap">
          <table class="tx" data-testid="tx-table">
            <thead><tr>
              <th class="sel"><input type="checkbox" aria-label={t.tx.selectAll} checked={allShown} onChange={toggleAll} /></th>
              <Th k="date" label={t.tx.date} />
              <Th k="description" label={t.tx.description} />
              <Th k="category" label={t.tx.category} />
              <th>{t.tx.account}</th>
              <Th k="amount" label={t.tx.amount} cls="amt" />
            </tr></thead>
            <tbody>
              {shown.map(r => {
                const subs = subcategoriesOf(cats, r.category_id);
                const shared = isShared(r, idx);
                return (
                  <tr key={r.id} data-id={r.id} aria-selected={selIds.has(r.id)}>
                    <td class="sel"><input type="checkbox" aria-label={t.tx.select(r.description)} checked={selIds.has(r.id)} onChange={() => toggle(r.id)} /></td>
                    <td class="c-date num">{fmtDayMonth(r.posted_date)}</td>
                    <td class="c-desc">
                      <button type="button" class="desc-btn" aria-label={t.tx.edit(r.description)} onClick={() => onEdit(r)}>{r.description}</button>
                      {(r.status === 'planned' || shared || r.excluded) && (
                        <div class="tags">
                          {r.status === 'planned' && <span class="tag planned">{t.tx.planned}</span>}
                          {shared && <span class="tag shared">{t.tx.shared}</span>}
                          {r.excluded && <span class="tag">{t.tx.excluded}</span>}
                        </div>
                      )}
                    </td>
                    <td class="c-cat"><div class="cat-cells">
                      <select class="input" aria-label={`${t.tx.category}: ${r.description}`} value={r.category_id} onChange={e => editCat(r, e.currentTarget.value, null)}>
                        {topCategories(cats).map(c => <option value={c.id}>{c.name}</option>)}
                        {!idx.get(r.category_id) && <option value={r.category_id}>{r.category_id}</option>}
                      </select>
                      <select class="input" aria-label={`${t.tx.subcategory}: ${r.description}`} value={r.subcategory_id ?? ''} disabled={!subs.length} onChange={e => editCat(r, r.category_id, e.currentTarget.value || null)}>
                        <option value="">{t.tx.none}</option>
                        {subs.map(s => <option value={s.id}>{s.name}</option>)}
                      </select>
                    </div></td>
                    <td class="c-acc">{names.get(r.account_id) ?? t.tx.none}</td>
                    <td class={`amt ${r.amount_minor < 0 ? 'exp' : 'inc'}`}>{fmtMoney(r.amount_minor)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <div class="list-foot">
        {rows.length > limit
          ? <button type="button" class="btn" onClick={() => setLimit(l => l + PAGE)}>{t.tx.showMore(Math.min(PAGE, rows.length - limit))}</button>
          : <span />}
        <button type="button" class="btn danger sm" onClick={doClearAll}>{t.tx.clearAll}</button>
      </div>

      {selIds.size > 0 && (
        <div class="bulk" role="region" aria-label="Ações em lote" data-testid="bulk-bar">
          <strong>{t.tx.selected(selIds.size)}</strong>
          <select class="input" aria-label={t.tx.moveTo} value={moveTo} onChange={e => setMoveTo(e.currentTarget.value)}>
            <option value="">{t.tx.moveTo}</option>
            {accs.map(a => <option value={a.id}>{a.name}</option>)}
          </select>
          <button type="button" class="btn sm" disabled={!moveTo} onClick={doMove}>{t.tx.move}</button>
          <button type="button" class="btn sm" onClick={() => doShared(true)}>{t.tx.markShared}</button>
          <button type="button" class="btn sm" onClick={() => doShared(false)}>{t.tx.unmarkShared}</button>
          <button type="button" class="btn sm" onClick={() => doDelete()}>{t.tx.delete}</button>
          <button type="button" class="btn sm" onClick={() => setSel(new Set())}>{t.tx.clearSel}</button>
        </div>
      )}
    </section>
  );
}

