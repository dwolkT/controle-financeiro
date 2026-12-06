import { useState } from 'preact/hooks';
import type { BreakdownLine } from '../../../domain/dashboard';
import { fmtMoney } from '../../../domain/money';
import { t } from '../../../i18n/pt-BR';

type Blocks = Record<'income' | 'expense' | 'investment', BreakdownLine[]>;
const TONE = { income: 'inc', expense: 'exp', investment: 'inv' } as const;
const TITLE = { income: t.breakdown.income, expense: t.breakdown.expense, investment: t.breakdown.investment } as const;

/** "Por categoria": três blocos, cada categoria com barra proporcional e subcategorias recolhíveis. */
export function Breakdown({ blocks }: { blocks: Blocks }) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (id: string) => setOpen(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const kinds = (Object.keys(blocks) as (keyof Blocks)[]).filter(k => blocks[k].length);
  return (
    <section class="card" aria-labelledby="bd-h">
      <div class="card-head"><h2 id="bd-h">{t.breakdown.title}</h2></div>
      {!kinds.length && <p class="empty">{t.breakdown.empty}</p>}
      {kinds.map(k => {
        const lines = blocks[k];
        const total = lines.reduce((s, l) => s + l.actual, 0);
        const max = Math.max(1, ...lines.map(l => Math.abs(l.actual)));
        return (
          <div class="bd-block" key={k} data-testid={`bd-${k}`}>
            <h3><span>{TITLE[k]}</span><span class={`num ${TONE[k]}`}>{fmtMoney(total)}</span></h3>
            {lines.map(l => {
              const isOpen = open.has(l.id);
              return (
                <div key={l.id}>
                  <div class="bd-line">
                    {l.subs.length ? (
                      <button type="button" class="toggle" aria-expanded={isOpen} aria-label={`${isOpen ? t.breakdown.collapse : t.breakdown.expand}: ${l.name}`} onClick={() => toggle(l.id)}>{isOpen ? '▾' : '▸'}</button>
                    ) : <span />}
                    <span class="name"><span class="dot" style={{ background: l.color }} /><span>{l.name}</span></span>
                    <span class="num">{fmtMoney(l.actual)}{l.plannedOnly ? <span class="muted"> *</span> : null}</span>
                    <div class="bar" aria-hidden="true"><i style={{ width: `${Math.round(Math.abs(l.actual) / max * 100)}%`, background: l.color ?? 'var(--text-3)' }} /></div>
                  </div>
                  {isOpen && (
                    <div class="bd-sub">
                      {l.subs.map(s => (
                        <div class="bd-line" key={s.id}><span>{s.name}</span><span class="num">{fmtMoney(s.actual)}</span></div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        );
      })}
      {kinds.some(k => blocks[k].some(l => l.plannedOnly)) && <p class="hint">{t.breakdown.plannedNote}</p>}
    </section>
  );
}
