// Armazenamento remoto da sincronização: a pasta do app no OneDrive da própria pessoa.
// GraphDrive (graph.ts) fala com o OneDrive; MemoryDrive serve para testes.

export interface Stored<T> { data: T; etag: string }

export class ConflictError extends Error {
  constructor(path: string) { super(`Conflito ao gravar ${path}: o arquivo mudou em outro aparelho.`); }
}

export interface Drive {
  read<T>(path: string): Promise<Stored<T> | null>;
  /** etag = null → o arquivo não pode existir (criação). Lança ConflictError se a versão mudou. */
  write<T>(path: string, data: T, etag: string | null): Promise<string>;
  /** Arquivos de uma pasta ('' = raiz) com seus eTags. Pasta inexistente = {}. */
  list(dir: string): Promise<Record<string, string>>;
}

export class MemoryDrive implements Drive {
  files = new Map<string, { data: string; etag: string }>();
  private n = 0;
  /** Para testes: chamada antes de cada gravação (permite simular outro aparelho gravando no meio). */
  beforeWrite?: (path: string) => void;
  writes: string[] = [];
  async read<T>(path: string) {
    const f = this.files.get(path);
    return f ? { data: JSON.parse(f.data) as T, etag: f.etag } : null;
  }
  async write<T>(path: string, data: T, etag: string | null) {
    this.beforeWrite?.(path);
    const cur = this.files.get(path);
    if ((cur?.etag ?? null) !== etag) throw new ConflictError(path);
    const next = `"m${++this.n}"`;
    this.files.set(path, { data: JSON.stringify(data), etag: next });
    this.writes.push(path);
    return next;
  }
  async list(dir: string) {
    const pre = dir ? `${dir}/` : '';
    const out: Record<string, string> = {};
    for (const [k, v] of this.files) {
      if (!k.startsWith(pre)) continue;
      const rest = k.slice(pre.length);
      if (!rest.includes('/')) out[rest] = v.etag;
    }
    return out;
  }
}
