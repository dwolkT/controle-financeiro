// Senha do app: guardamos só o resultado do PBKDF2-SHA256 (com sal aleatório), nunca a senha.
// É uma trava de tela: impede abrir o app no aparelho; não cifra os dados (o iOS já cifra o aparelho bloqueado).

export interface LockConfig {
  v: 1;
  salt: string;          // base64
  hash: string;          // base64, 32 bytes
  iterations: number;
  /** Minutos em segundo plano até travar de novo (0 = na hora). */
  autoLockMin: number;
  /** Face ID / Touch ID (WebAuthn, autenticador do próprio aparelho). */
  webauthn?: { id: string };
}

export const ITERATIONS = 210_000;
export const MIN_LENGTH = 4;
export const AUTO_LOCK_OPTIONS = [0, 1, 5, 15] as const;
/** Erros seguidos permitidos antes de começar a espera. */
export const FREE_TRIES = 5;

export const toB64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
export const fromB64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
export const randomBytes = (n: number) => crypto.getRandomValues(new Uint8Array(n));

async function derive(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations }, key, 256);
  return new Uint8Array(bits);
}

export async function makeLock(password: string, autoLockMin = 5, iterations = ITERATIONS): Promise<LockConfig> {
  if (password.length < MIN_LENGTH) throw new Error(`A senha precisa ter pelo menos ${MIN_LENGTH} caracteres.`);
  const salt = randomBytes(16);
  return { v: 1, salt: toB64(salt), hash: toB64(await derive(password, salt, iterations)), iterations, autoLockMin };
}

/** Comparação em tempo constante (não para no primeiro byte diferente). */
export function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  let d = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return d === 0;
}

export async function checkPassword(cfg: LockConfig, password: string): Promise<boolean> {
  return sameBytes(await derive(password, fromB64(cfg.salt), cfg.iterations), fromB64(cfg.hash));
}

/** Espera depois de erros seguidos: livre até FREE_TRIES, depois 30 s dobrando, no máximo 15 min. */
export function waitAfter(fails: number): number {
  if (fails < FREE_TRIES) return 0;
  return Math.min(30_000 * 2 ** (fails - FREE_TRIES), 15 * 60_000);
}

export function isLockConfig(x: unknown): x is LockConfig {
  const c = x as LockConfig;
  return !!c && c.v === 1 && typeof c.salt === 'string' && typeof c.hash === 'string' && Number.isInteger(c.iterations) && c.iterations > 0 && typeof c.autoLockMin === 'number';
}

/** Flags dos dados do autenticador (WebAuthn): bit 0 = usuário presente, bit 2 = usuário verificado (Face ID, digital ou código). */
export function userVerified(authData: Uint8Array): boolean {
  return authData.length > 32 && (authData[32] & 0x05) === 0x05;
}
