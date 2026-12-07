// Controle da sincronização na interface: quando roda, estado para o indicador, login e saída.
import { signal } from '@preact/signals';
import { getToken, initAuth, login, LoginRequired, logout, syncAvailable, type SignedIn } from '../sync/auth';
import { GraphDrive, GraphError } from '../sync/graph';
import { AccountLocked, adoptIdentity, pendingCount, syncOnce } from '../sync/engine';
import { afterWrite, profile, reload, repo, toast, wipeAll } from './state';
import { t } from '../i18n/pt-BR';

export type SyncStatus = 'off' | 'signedOut' | 'idle' | 'syncing' | 'offline' | 'error' | 'locked';
export interface FolderInfo { name: string; path: string; webUrl: string }
export const syncState = signal<{ status: SyncStatus; lastAt?: string; error?: string; pending: number; user?: SignedIn; folder?: FolderInfo; lockedBy?: string }>({ status: 'off', pending: 0 });

let running = false, again = false, timer: ReturnType<typeof setTimeout> | undefined;
const drive = new GraphDrive(getToken);
const set = (p: Partial<typeof syncState.value>) => { syncState.value = { ...syncState.value, ...p }; };

export async function initSync() {
  if (!syncAvailable()) return;
  let user: SignedIn | null = null;
  try { user = await initAuth(); } catch (e) { console.error(e); set({ status: 'error', error: t.sync.loginFailed }); return; }
  if (!user) { set({ status: 'signedOut' }); return; }
  set({ user, status: 'idle' });
  if (!(await adopt(user))) return;
  start();
  await runSync({ first: true });
}

/** Vincula o aparelho à conta; se ele já é de outra pessoa, bloqueia (nada sai deste aparelho). */
async function adopt(user: SignedIn): Promise<boolean> {
  try {
    if (await adoptIdentity(repo, user.owner, undefined, user.username)) await reload();
    return true;
  } catch (e) {
    if (!(e instanceof AccountLocked)) throw e;
    set({ status: 'locked', lockedBy: e.linkedName });
    return false;
  }
}

let started = false;
function start() {
  if (started) return;
  started = true;
  afterWrite.fn = () => schedule();
  addEventListener('online', () => runSync());
  addEventListener('offline', () => refreshPending());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') runSync(); });
}

/** Aparelho bloqueado por outra conta: apaga os dados locais e entra com a conta conectada. */
export async function wipeAndEnter() {
  const user = syncState.value.user;
  if (!user) return;
  await wipeAll();
  set({ status: 'idle', lockedBy: undefined });
  if (!(await adopt(user))) return;
  start();
  await runSync({ first: true });
}

/** Depois de uma gravação local: espera 3 s (junta várias edições seguidas) e sincroniza. */
export function schedule(ms = 3000) {
  clearTimeout(timer);
  refreshPending();
  timer = setTimeout(() => runSync(), ms);
}

async function refreshPending() {
  const pending = await pendingCount(repo);
  set({ pending, ...(navigator.onLine ? {} : { status: 'offline' as const }) });
}

export async function runSync(opts: { manual?: boolean; first?: boolean } = {}) {
  const user = syncState.value.user;
  if (!user || syncState.value.status === 'locked') return;
  if (running) { again = true; return; }
  if (!navigator.onLine) { await refreshPending(); set({ status: 'offline' }); if (opts.manual) toast(t.sync.offline, { kind: 'error' }); return; }
  running = true;
  set({ status: 'syncing', error: undefined });
  try {
    const owner = { ...user.owner, display_name: profile.value.display_name || user.owner.display_name };
    const res = await syncOnce({ repo, drive, owner, appVersion: __APP_VERSION__ });
    if (res.received) await reload();
    set({ status: 'idle', lastAt: new Date().toISOString(), pending: await pendingCount(repo) });
    if (!syncState.value.folder) drive.folderInfo().then(folder => set({ folder }), () => {});   // só informativo
    if (opts.manual || ((opts.first) && (res.received || res.sent))) toast(t.sync.done(res.received, res.sent));
  } catch (e) {
    console.warn('sincronização', e);
    const offline = !navigator.onLine || (e instanceof TypeError && /fetch|network|load/i.test(e.message));
    const msg = e instanceof LoginRequired || (e instanceof GraphError && e.status === 401) ? t.sync.relogin
      : offline ? t.sync.offline : (e as Error).message || t.err.generic;
    set({ status: offline ? 'offline' : 'error', error: msg, pending: await pendingCount(repo).catch(() => syncState.value.pending) });
    if (opts.manual) toast(msg, { kind: 'error' });
  } finally {
    running = false;
    if (again) { again = false; schedule(500); }
  }
}

export const signIn = () => login();

/** Depois de "Limpar todos os dados": este aparelho volta a ser da conta conectada e baixa tudo de novo. */
export async function afterWipe() {
  const user = syncState.value.user;
  if (!user) return;
  set({ status: 'idle', lockedBy: undefined });
  if (!(await adopt(user))) return;
  start();
  await runSync();
}
export const signOut = () => logout();
