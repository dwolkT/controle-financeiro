import { fmtMoney } from '../../domain/money';

/** Valor em reais com números tabulares. `tone` colore pelo fluxo; `signed` mostra o sinal. */
export function Money({ v, tone, class: cls = '' }: { v: number; tone?: 'inc' | 'exp' | 'inv' | 'auto'; class?: string }) {
  const c = tone === 'auto' ? (v < 0 ? 'exp' : v > 0 ? 'inc' : '') : tone ?? '';
  return <span class={`num ${c} ${cls}`}>{fmtMoney(v)}</span>;
}
