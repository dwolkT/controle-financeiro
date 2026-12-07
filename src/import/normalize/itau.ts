// Itaú: extrato da conta corrente em TXT/CSV ("dd/mm/aaaa;descrição;valor", sem cabeçalho, do mais novo para o mais antigo).
import type { Normalizer, RawLine } from './types';
import { detectDueDate, detectPrintedTotal, parseAmount, parseDate } from '../table';
import { parseInstallment } from './generic';
import { addDays } from '../../domain/dates';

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

// ---------- fatura do cartão em PDF ----------
// Depois do leitor de colunas (src/import/pdf.ts), cada compra vira "dd/mm<TAB>DESCRIÇÃO[<TAB>nn/nn]<TAB>valor" e, na
// linha de baixo, a categoria do Itaú com a cidade ("VESTUÁRIO .SAO PAULO"). Só as seções de lançamentos são lidas;
// simulações, limites e encargos ficam de fora.
const PDF_LINE = /^(\d{2}\/\d{2})\s+(.+?)\s+(-\s*)?(\d{1,3}(?:\.\d{3})*,\d{2})$/;
const START_NOW = /^lançamentos:\s*compras e saques/i;
const START_FUT = /^compras parceladas\s*-\s*próximas faturas/i;
const END = /total dos lançamentos atuais|^próxima fatura|^demais faturas|^total para próximas|^limites? (total )?de crédito|^encargos cobrados|^simulação/i;
const ISSUER_CATS = ['ALIMENTAÇÃO', 'VESTUÁRIO', 'SAÚDE', 'EDUCAÇÃO', 'VEÍCULOS', 'TURISMO E ENTRETENIM', 'HOBBY', 'MORADIA', 'DIVERSOS', 'SERVIÇOS', 'SUPERMERCADO', 'POSTO'];

export const itauFaturaPdf: Normalizer = {
  id: 'itau-fatura-pdf',
  detect(_rows, text) {
    return /lançamentos:\s*compras e saques/i.test(text) && /valor em r\$|total desta fatura/i.test(text) ? 0.97 : 0;
  },
  parse(_rows, text, ctx) {
    const lines: RawLine[] = [], skipped: { raw: string; reason: string }[] = [];
    const dueDate = detectDueDate(text) ?? undefined;
    const notAfter = ctx.notAfter ?? (dueDate ? addDays(dueDate, 5) : undefined);
    let section: 'now' | 'future' | null = null;
    let last: RawLine | null = null;
    for (const l of text.split('\n')) {
      const s = l.replace(/\t/g, ' ').replace(/\s+/g, ' ').trim();
      if (!s) continue;
      if (START_NOW.test(s)) { section = 'now'; last = null; continue; }
      if (START_FUT.test(s)) { section = 'future'; last = null; continue; }
      if (END.test(s)) { section = null; last = null; continue; }
      if (!section) continue;
      const m = s.match(PDF_LINE);
      if (m) {
        const date = parseDate(m[1], ctx.ref, notAfter);
        const amount = parseAmount(`${m[3] ? '-' : ''}${m[4]}`);
        let desc = m[2].trim();
        let installment: RawLine['installment'];
        const im = desc.match(/\s*(\d{2})\/(\d{2})$/);
        const inst = im && parseInstallment(`${im[1]}/${im[2]}`);
        if (inst && desc.length > im![0].length) { installment = inst; desc = desc.slice(0, im!.index).trim(); }
        if (!date || amount == null || amount === 0) { skipped.push({ raw: s, reason: 'linha fora do padrão' }); last = null; continue; }
        last = { date, description: desc, amount_minor: amount, ...(installment ? { installment } : {}), raw: s, ...(section === 'future' ? { future: true } : {}) };
        lines.push(last);
        continue;
      }
      // categoria do Itaú logo abaixo da compra
      if (last && !last.issuerCategory) {
        const up = s.toUpperCase();
        const cat = ISSUER_CATS.find(c => up.startsWith(c));
        if (cat) last.issuerCategory = cat;
      }
      if (!/^\d{2}\/\d{2}\s/.test(s)) continue;
      skipped.push({ raw: s, reason: 'linha fora do padrão' });
    }
    const printed = detectPrintedTotal(text);
    const last4 = text.match(/\d{4}[.\s]XXXX[.\s]XXXX[.\s](\d{4})/i)?.[1];
    return {
      format: 'itau-fatura-pdf', lines, skipped, cardHint: true,
      ...(dueDate ? { dueDate } : {}), ...(printed != null ? { printedTotal_minor: printed } : {}), ...(last4 ? { last4 } : {}),
    };
  },
};
