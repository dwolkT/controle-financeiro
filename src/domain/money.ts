// Dinheiro sempre em centavos inteiros (amount_minor). Nunca ponto flutuante em cálculo.

/** "1.234,56", "1234,56", "-15", "R$ 10,5", "1234.56" → centavos. null se inválido. */
export function parseMoney(txt: string): number | null {
  let s = txt.trim().replace(/\s|R\$/g, '');
  if (!s) return null;
  const neg = s.startsWith('-') || s.startsWith('−');
  s = s.replace(/^[-−+]/, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if ((s.match(/\./g) ?? []).length > 1) s = s.replace(/\./g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const [int, dec = ''] = s.split('.');
  const v = Number(int) * 100 + Number(dec.padEnd(2, '0'));
  return neg ? -v : v;
}

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
export const fmtMoney = (minor: number) => BRL.format(minor / 100).replace(/ /g, ' ');
/** Valor para campo de edição: 123456 → "1234,56". */
export const toInput = (minor: number) => (Math.abs(minor) / 100).toFixed(2).replace('.', ',');
