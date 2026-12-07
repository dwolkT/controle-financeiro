// Ids estáveis: prefixo do tipo + ULID (princípio 1 do padrão). Nunca derivados do conteúdo.
const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export function ulid(now = Date.now()): string {
  let t = '';
  for (let i = 0, n = now; i < 10; i++, n = Math.floor(n / 32)) t = B32[n % 32] + t;
  const rnd = crypto.getRandomValues(new Uint8Array(16));
  let r = '';
  for (let i = 0; i < 16; i++) r += B32[rnd[i] % 32];
  return t + r;
}

export type IdPrefix = 'tx' | 'acc' | 'cat' | 'inv' | 'mov' | 'ivc' | 'bud' | 'plan' | 'pit' | 'bat' | 'usr' | 'hh';
export const newId = (prefix: IdPrefix) => `${prefix}_${ulid()}`;
/** Com milissegundos: a sincronização compara horários de edição e de sincronização. */
export const nowIso = () => new Date().toISOString();
