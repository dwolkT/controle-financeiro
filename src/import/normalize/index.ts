import type { Source } from '../readers';
import type { Normalizer, NormalizeCtx, Parsed } from './types';
import { itauCcTxt, itauFaturaPdf } from './itau';
import { freeText, headerTable, positionalTable } from './generic';

/** Ordem de preferência: formatos de emissor primeiro, genéricos depois. Para plugar outro banco, acrescente aqui. */
export const NORMALIZERS: Normalizer[] = [itauCcTxt, itauFaturaPdf, headerTable, positionalTable, freeText];

export function normalize(src: Source, ctx: NormalizeCtx): Parsed {
  let best: Normalizer | null = null, score = 0;
  for (const n of NORMALIZERS) { const s = n.detect(src.rows, src.text); if (s > score) { best = n; score = s; } }
  if (!best) return { format: 'desconhecido', lines: [], skipped: [{ raw: src.name, reason: 'formato não reconhecido' }] };
  const res = best.parse(src.rows, src.text, ctx);
  // se o melhor não achou nada, tenta os outros
  if (!res.lines.length) for (const n of NORMALIZERS) if (n !== best && n.detect(src.rows, src.text) > 0) {
    const r = n.parse(src.rows, src.text, ctx);
    if (r.lines.length) return r;
  }
  return res;
}
export type { Parsed, RawLine, Skipped } from './types';
