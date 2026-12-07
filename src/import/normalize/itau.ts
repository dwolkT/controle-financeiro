// Itaú: extrato da conta corrente em TXT/CSV ("dd/mm/aaaa;descrição;valor", sem cabeçalho, do mais novo para o mais antigo).
import type { Normalizer, RawLine } from './types';
import { parseAmount, parseDate } from '../table';

const CC_LINE = /^\d{2}\/\d{2}\/\d{4};.+;\s*-?[\d.]+,\d{2}\s*$/;

export const itauCcTxt: Normalizer = {
  id: 'itau-cc-txt',
  detect(_rows, text) {
    const lines = text.split('\n').filter(l => l.trim());
    if (!lines.length) return 0;
    const hit = lines.filter(l => CC_LINE.test(l.trim())).length / lines.length;
    return hit >= 0.8 ? 0.95 : 0;
  },
  parse(_rows, text) {
    const lines: RawLine[] = [], skipped = [];
    for (const l of text.split('\n')) {
      const raw = l.trim();
      if (!raw) continue;
      const parts = raw.split(';');
      const date = parseDate(parts[0]);
      const amount = parseAmount(parts[parts.length - 1]);
      const description = parts.slice(1, -1).join(';').replace(/\s+/g, ' ').trim();
      if (!date || amount == null || !description) { skipped.push({ raw, reason: 'linha fora do padrão' }); continue; }
      if (amount === 0) { skipped.push({ raw, reason: 'valor zero' }); continue; }
      lines.push({ date, description, amount_minor: amount, raw });
    }
    return { format: 'itau-cc-txt', lines, skipped };
  },
};
