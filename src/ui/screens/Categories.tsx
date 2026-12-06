import { useState } from 'preact/hooks';
import type { Category, Transaction } from '../../domain/types';
import { alive } from '../../domain/types';
import { FALLBACK_CATEGORY, kindOf, slugKey, subcategoriesOf, topCategories, type CategoryKind } from '../../domain/categories';
import { newId, nowIso } from '../../domain/ids';
import { Modal } from '../components/Modal';
import { ask } from '../components/Confirm';
import { catIndex, categories, liveCategories, save, toast, transactions } from '../state';
import { t } from '../../i18n/pt-BR';

const COLORS = ['#2455C3', '#237A55', '#B5392F', '#9A6A12', '#7A4FB5', '#0E7C86', '#C2577A', '#5B6B2E', '#B8641E', '#687083'];
const KINDS: CategoryKind[] = ['expense', 'income', 'investment', 'transfer'];
type Draft = { cat?: Category; parent?: Category };

export function Categories() {
  const cats = liveCategories.value;
  const idx = catIndex.value;
  const [draft, setDraft] = useState<Draft | null>(null);
  const uses = new Map<string, number>();
  for (const x of transactions.value) if (alive(x)) {
    uses.set(x.category_id, (uses.get(x.category_id) ?? 0) + 1);
    if (x.subcategory_id) uses.set(x.subcategory_id, (uses.get(x.subcategory_id) ?? 0) + 1);
  }

  async function remove(c: Category) {
    const n = uses.get(c.id) ?? 0;
    if (!(await ask(t.cat.confirmDelete(c.name, n), { title: t.cat.delete, ok: t.cat.delete, danger: true }))) return;
    const now = nowIso();
    const subs = c.parent_id ? [] : subcategoriesOf(cats, c.id);
    const gone = new Set([c.id, ...subs.map(s => s.id)]);
    // lançamentos: categoria apagada vai para "Outros"; subcategoria apagada sai do lançamento
    const moved: Transaction[] = transactions.value.filter(x => alive(x) && (gone.has(x.category_id) || (x.subcategory_id && gone.has(x.subcategory_id)))).map(x => {
      const out: Transaction = { ...x, updated_at: now };
      if (gone.has(x.category_id)) out.category_id = FALLBACK_CATEGORY;
      delete out.subcategory_id;
      return out;
    });
    const before = transactions.value.filter(x => moved.some(m => m.id === x.id));
    const delCats = [c, ...subs].map(x => ({ ...x, deleted_at: now, updated_at: now }));
    if (await save('transactions', moved) && await save('categories', delCats)) {
      toast(`“${c.name}” excluída.`, { undo: async () => {
        const u = nowIso();
        await save('categories', delCats.map(x => ({ ...x, deleted_at: null, updated_at: u })));
        await save('transactions', before.map(x => ({ ...x, updated_at: u })));
      } });
    }
  }

  return (
    <section class="card" aria-labelledby="cat-h">
      <div class="card-head">
        <h2 id="cat-h">{t.cat.title}</h2>
        <button type="button" class="btn primary" onClick={() => setDraft({})}>{t.cat.add}</button>
      </div>
      <p class="hint" style={{ marginTop: 0 }}>{t.cat.hint}</p>
      <ul class="list" data-testid="cat-list">
        {topCategories(cats).map(c => [
          <li key={c.id}>
            <span class="dot" style={{ background: c.color }} />
            <div class="grow">
              <strong>{c.name}</strong>
              <div class="meta">
                {t.cat.kinds[kindOf(c.id, idx)]}
                {c.shared_by_default ? ` · ${t.tx.shared}` : ''}
                {uses.get(c.id) ? ` · ${t.cat.inUse(uses.get(c.id)!)}` : ''}
                {c.scope === 'system' ? ` · ${t.cat.system}` : ''}
              </div>
            </div>
            <button type="button" class="btn sm" onClick={() => setDraft({ parent: c })} aria-label={`${t.cat.addSub} em ${c.name}`}>{t.cat.addSub}</button>
            <button type="button" class="btn sm" onClick={() => setDraft({ cat: c })} aria-label={`${t.common.edit} ${c.name}`}>{t.common.edit}</button>
          </li>,
          ...subcategoriesOf(cats, c.id).map(s => (
            <li key={s.id} class="sub">
              <div class="grow">
                {s.name}
                <div class="meta">
                  {s.shared_by_default === true ? t.tx.shared : s.shared_by_default === false && c.shared_by_default ? 'não é despesa comum' : ''}
                  {uses.get(s.id) ? `${s.shared_by_default !== undefined ? ' · ' : ''}${t.cat.inUse(uses.get(s.id)!)}` : ''}
                </div>
              </div>
              <button type="button" class="btn sm" onClick={() => setDraft({ cat: s, parent: c })} aria-label={`${t.common.edit} ${s.name}`}>{t.common.edit}</button>
            </li>
          )),
        ])}
      </ul>
      {draft && <CatForm draft={draft} onClose={() => setDraft(null)} onDelete={draft.cat && draft.cat.id !== FALLBACK_CATEGORY ? c => { setDraft(null); remove(c); } : undefined} />}
    </section>
  );
}

function CatForm({ draft, onClose, onDelete }: { draft: Draft; onClose: () => void; onDelete?: (c: Category) => void }) {
  const { cat, parent } = draft;
  const isSub = !!parent;
  const [name, setName] = useState(cat?.name ?? '');
  const [kind, setKind] = useState<CategoryKind>(cat?.kind ?? 'expense');
  const [color, setColor] = useState(cat?.color ?? COLORS[0]);
  const [shared, setShared] = useState<'inherit' | 'yes' | 'no'>(cat?.shared_by_default === undefined ? (isSub ? 'inherit' : 'no') : cat.shared_by_default ? 'yes' : 'no');
  const [err, setErr] = useState('');

  async function submit(e: Event) {
    e.preventDefault();
    const n = name.trim();
    if (!n) return setErr(t.cat.errName);
    const siblings = categories.value.filter(c => alive(c) && c.id !== cat?.id && c.parent_id === (parent?.id ?? null));
    if (siblings.some(c => c.name.toLocaleLowerCase('pt-BR') === n.toLocaleLowerCase('pt-BR'))) return setErr(t.cat.errDuplicate);
    const now = nowIso();
    let key = cat?.key ?? slugKey(n);
    if (!cat) { const used = new Set(categories.value.map(c => c.key)); let i = 2; const base = key; while (used.has(key)) key = `${base}_${i++}`; }
    const rec: Category = {
      ...(cat ?? { id: newId('cat'), scope: 'user', created_at: now }),
      key, name: n, parent_id: parent?.id ?? null, updated_at: now,
    };
    if (isSub) delete rec.kind; else { rec.kind = kind; rec.color = color; }
    if (shared === 'inherit') delete rec.shared_by_default; else rec.shared_by_default = shared === 'yes';
    if (await save('categories', [rec])) { toast(t.cat.saved); onClose(); }
  }

  const title = cat ? t.cat.edit : isSub ? `${t.cat.new} em ${parent!.name}` : t.cat.new;
  return (
    <Modal title={title} onClose={onClose}
      footer={<>
        {onDelete && cat && <button type="button" class="btn danger left" onClick={() => onDelete(cat)}>{t.cat.delete}</button>}
        <button type="button" class="btn" onClick={onClose}>{t.common.cancel}</button>
        <button type="submit" form="cat-form" class="btn primary">{t.common.save}</button>
      </>}>
      <form id="cat-form" class="form" onSubmit={submit} noValidate>
        <label class="field full"><span>{t.cat.name}</span>
          <input aria-label={t.cat.name} class="input" value={name} aria-invalid={!!err} onInput={e => { setName(e.currentTarget.value); setErr(''); }} />
          {err && <p class="err">{err}</p>}
        </label>
        {!isSub && (
          <label class="field full"><span>{t.cat.kind}</span>
            <select aria-label={t.cat.kind} class="input" value={kind} onChange={e => setKind(e.currentTarget.value as CategoryKind)}>
              {KINDS.map(k => <option value={k}>{t.cat.kinds[k]}</option>)}
            </select>
          </label>
        )}
        <label class="field full"><span>{t.cat.shared}</span>
          <select aria-label={t.cat.shared} class="input" value={shared} onChange={e => setShared(e.currentTarget.value as typeof shared)}>
            {isSub && <option value="inherit">{t.cat.sharedInherit}</option>}
            <option value="yes">{t.common.yes}</option>
            <option value="no">{t.common.no}</option>
          </select>
        </label>
        {!isSub && (
          <div class="field full"><span>{t.cat.color}</span>
            <div class="swatches" role="group" aria-label={t.cat.color}>
              {COLORS.map(c => <button type="button" class="swatch" style={{ background: c }} aria-label={c} aria-pressed={color === c} onClick={() => setColor(c)} />)}
            </div>
          </div>
        )}
      </form>
    </Modal>
  );
}
