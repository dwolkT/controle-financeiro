import { ConflictError, type Drive } from './drive';

// OneDrive pelo Microsoft Graph, na pasta do app (Aplicativos/Controle Financeiro),
// com a permissão Files.ReadWrite.AppFolder. Gravação com If-Match: nunca sobrescreve
// uma versão que outro aparelho gravou no meio (vira ConflictError e o motor mescla de novo).

export const GRAPH = 'https://graph.microsoft.com/v1.0';
const ROOT = `${GRAPH}/me/drive/special/approot`;
type TokenFn = () => Promise<string>;
const enc = (p: string) => p.split('/').map(encodeURIComponent).join('/');

export class GraphError extends Error {
  constructor(msg: string, public status: number) { super(msg); }
}

export class GraphDrive implements Drive {
  constructor(private token: TokenFn, private f: typeof fetch = (...a) => fetch(...a)) {}

  private async call(url: string, init: RequestInit = {}) {
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${await this.token()}`);
    const r = await this.f(url, { ...init, headers, cache: 'no-store' });
    if (r.status === 401) throw new GraphError('A sessão da conta Microsoft expirou. Entre de novo.', 401);
    if (r.status === 429 || r.status === 503) throw new GraphError('O OneDrive pediu para esperar um pouco. Tente de novo em instantes.', r.status);
    return r;
  }

  async read<T>(path: string) {
    const meta = await this.call(`${ROOT}:/${enc(path)}`);
    if (meta.status === 404) return null;
    if (!meta.ok) throw new GraphError(`Erro ao ler ${path} no OneDrive (${meta.status}).`, meta.status);
    const item = await meta.json();
    // URL de download pré-assinada: não leva token.
    const body = await this.f(item['@microsoft.graph.downloadUrl'], { cache: 'no-store' });
    if (!body.ok) throw new GraphError(`Erro ao baixar ${path} (${body.status}).`, body.status);
    return { data: (await body.json()) as T, etag: item.eTag as string };
  }

  async write<T>(path: string, data: T, etag: string | null) {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    let url = `${ROOT}:/${enc(path)}:/content`;
    if (etag) headers['If-Match'] = etag;
    else url += '?@microsoft.graph.conflictBehavior=fail';
    const r = await this.call(url, { method: 'PUT', headers, body: JSON.stringify(data) });
    if (r.status === 412 || r.status === 409) throw new ConflictError(path);
    if (!r.ok) throw new GraphError(`Erro ao gravar ${path} no OneDrive (${r.status}).`, r.status);
    return (await r.json()).eTag as string;
  }

  /** Onde fica a pasta do app no OneDrive (nome real, caminho e link para abrir no navegador). */
  async folderInfo(): Promise<{ name: string; path: string; webUrl: string }> {
    const r = await this.call(`${ROOT}?$select=name,webUrl,parentReference`);
    if (!r.ok) throw new GraphError(`Erro ao consultar a pasta do app (${r.status}).`, r.status);
    const j = await r.json() as { name: string; webUrl: string; parentReference?: { path?: string } };
    const parent = decodeURIComponent((j.parentReference?.path ?? '').replace(/^\/drive\/root:\/?/, ''));
    return { name: j.name, path: [parent, j.name].filter(Boolean).join('/'), webUrl: j.webUrl };
  }

  async list(dir: string) {
    const out: Record<string, string> = {};
    let url: string | undefined = `${dir ? `${ROOT}:/${enc(dir)}:` : ROOT}/children?$select=name,eTag,file&$top=999`;
    while (url) {
      const r = await this.call(url);
      if (r.status === 404) return {};
      if (!r.ok) throw new GraphError(`Erro ao listar a pasta do app no OneDrive (${r.status}).`, r.status);
      const j = await r.json() as { value: { name: string; eTag: string; file?: unknown }[]; '@odata.nextLink'?: string };
      for (const it of j.value) if (it.file) out[it.name] = it.eTag;
      url = j['@odata.nextLink'];
    }
    return out;
  }
}
