// Estado da senha do app na interface: travado ou não, tentativas, bloqueio automático e Face ID.
// A configuração fica no localStorage deste aparelho: fora do backup, da sincronização e do "Limpar todos os dados".
import { signal } from '@preact/signals';
import { checkPassword, fromB64, isLockConfig, makeLock, randomBytes, toB64, userVerified, waitAfter, type LockConfig } from '../security/lock';
import { IdbRepository } from '../storage/repository';
import { repo } from './state';

const KEY = 'cf.lock', FAILS = 'cf.lock.fails';

function read(): LockConfig | null {
  try { const c = JSON.parse(localStorage.getItem(KEY) ?? 'null'); return isLockConfig(c) ? c : null; } catch { return null; }
}
function write(c: LockConfig | null) {
  if (c) localStorage.setItem(KEY, JSON.stringify(c)); else localStorage.removeItem(KEY);
  lockConfig.value = c;
}

export const lockConfig = signal<LockConfig | null>(read());
/** Com senha, o app sempre abre travado. */
export const locked = signal(!!lockConfig.value);
export const biometricAvailable = signal(false);

interface Fails { count: number; until: number }
export function fails(): Fails {
  try { const f = JSON.parse(localStorage.getItem(FAILS) ?? 'null'); if (f && typeof f.count === 'number') return { count: f.count, until: f.until ?? 0 }; } catch { /* nada */ }
  return { count: 0, until: 0 };
}
const setFails = (f: Fails | null) => { if (f) localStorage.setItem(FAILS, JSON.stringify(f)); else localStorage.removeItem(FAILS); };

export function lockNow() { if (lockConfig.value) locked.value = true; }
function unlock() { setFails(null); locked.value = false; veil(false); }

export type UnlockResult = { ok: true } | { ok: false; waitMs: number; count: number };
export async function tryUnlock(password: string): Promise<UnlockResult> {
  const cfg = lockConfig.value;
  if (!cfg) { unlock(); return { ok: true }; }
  const f = fails();
  if (f.until > Date.now()) return { ok: false, waitMs: f.until - Date.now(), count: f.count };
  if (await checkPassword(cfg, password)) { unlock(); return { ok: true }; }
  const count = f.count + 1, wait = waitAfter(count);
  setFails({ count, until: wait ? Date.now() + wait : 0 });
  return { ok: false, waitMs: wait, count };
}

export async function createPassword(password: string, autoLockMin = 5) {
  write(await makeLock(password, autoLockMin));
  setFails(null);
}
/** Trocar e remover pedem a senha atual. */
export async function changePassword(current: string, next: string): Promise<boolean> {
  const cfg = lockConfig.value;
  if (!cfg || !(await checkPassword(cfg, current))) return false;
  write({ ...(await makeLock(next, cfg.autoLockMin)), ...(cfg.webauthn ? { webauthn: cfg.webauthn } : {}) });
  return true;
}
export async function removePassword(current: string): Promise<boolean> {
  const cfg = lockConfig.value;
  if (!cfg || !(await checkPassword(cfg, current))) return false;
  write(null); setFails(null); locked.value = false;
  return true;
}
export function setAutoLock(min: number) { const c = lockConfig.value; if (c) write({ ...c, autoLockMin: min }); }

// ---------- Face ID / Touch ID ----------

export async function checkBiometric() {
  try { biometricAvailable.value = !!window.PublicKeyCredential && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(); }
  catch { biometricAvailable.value = false; }
}

export async function enableBiometric(): Promise<void> {
  const c = lockConfig.value;
  if (!c) return;
  const cred = await navigator.credentials.create({ publicKey: {
    rp: { name: 'Controle Financeiro' },
    user: { id: randomBytes(16), name: 'Controle Financeiro', displayName: 'Controle Financeiro' },
    challenge: randomBytes(32),
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
    authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
    attestation: 'none', timeout: 60_000,
  } }) as PublicKeyCredential | null;
  if (!cred) throw new Error('cancelado');
  write({ ...c, webauthn: { id: toB64(new Uint8Array(cred.rawId)) } });
}
export function disableBiometric() { const c = lockConfig.value; if (c) { const { webauthn: _, ...rest } = c; write(rest); } }

/** Destrava se o aparelho confirmar a pessoa (Face ID, digital ou o código do aparelho). */
export async function unlockBiometric(): Promise<boolean> {
  const id = lockConfig.value?.webauthn?.id;
  if (!id) return false;
  const a = await navigator.credentials.get({ publicKey: {
    challenge: randomBytes(32), allowCredentials: [{ type: 'public-key', id: fromB64(id) }], userVerification: 'required', timeout: 60_000,
  } }) as PublicKeyCredential | null;
  if (!a || toB64(new Uint8Array(a.rawId)) !== id) return false;
  if (!userVerified(new Uint8Array((a.response as AuthenticatorAssertionResponse).authenticatorData))) return false;
  unlock();
  return true;
}

// ---------- Bloqueio automático ----------

/** Esconde o conteúdo na hora em que o app sai da tela (a miniatura do alternador de apps não mostra os valores). */
function veil(on: boolean) { document.documentElement.classList.toggle('veiled', on); }

let hiddenAt = 0;
export function setupAutoLock() {
  document.addEventListener('visibilitychange', () => {
    const cfg = lockConfig.value;
    if (!cfg) return;
    if (document.visibilityState === 'hidden') {
      hiddenAt = Date.now();
      veil(true);
      if (cfg.autoLockMin === 0) locked.value = true;
    } else {
      if (Date.now() - hiddenAt >= cfg.autoLockMin * 60_000) locked.value = true;
      veil(false);
    }
  });
  // Outra aba do app mudou a senha: segue a mesma configuração.
  addEventListener('storage', e => { if (e.key === KEY) { lockConfig.value = read(); if (lockConfig.value) locked.value = true; } });
}

/** Esqueci a senha: apaga os dados deste aparelho, a senha e o login da Microsoft guardado aqui. */
export async function forgetEverything() {
  try { await (repo ?? new IdbRepository()).clearAll(); } catch (e) { console.error(e); }
  const theme = localStorage.getItem('cf.theme');
  localStorage.clear(); sessionStorage.clear();
  if (theme) localStorage.setItem('cf.theme', theme);
  location.reload();
}
