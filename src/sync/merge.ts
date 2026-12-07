// Mesclagem registro a registro: vence o updated_at mais recente (a exclusão lógica é só uma versão
// mais nova). Registro sem updated_at (categorias padrão) é o mais antigo. Empate: desempate
// determinístico pelo conteúdo, para todos os aparelhos chegarem ao mesmo resultado.

export interface Rec { id: string; updated_at?: string; [k: string]: unknown }

/** JSON com chaves ordenadas: igualdade de conteúdo independente da ordem dos campos. */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v).filter(k => (v as Record<string, unknown>)[k] !== undefined).sort()
      .map(k => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`).join(',')}}`;
  }
  return JSON.stringify(v);
}

/** a deve substituir b? */
/** Horário como número (comparar texto erra entre "…05Z" e "…05.123Z"); sem horário = o mais antigo. */
export const ts = (s?: string | null) => (s ? Date.parse(s) || 0 : 0);

export function newer(a: Rec, b: Rec): boolean {
  const ta = ts(a.updated_at), tb = ts(b.updated_at);
  if (ta !== tb) return ta > tb;
  return canonical(a) > canonical(b);
}

export const sameRecs = (a: Rec[], b: Rec[]) =>
  canonical([...a].sort((x, y) => x.id.localeCompare(y.id))) === canonical([...b].sort((x, y) => x.id.localeCompare(y.id)));
