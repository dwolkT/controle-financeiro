import { describe, expect, it } from 'vitest';
import { checkPassword, FREE_TRIES, fromB64, isLockConfig, makeLock, sameBytes, toB64, userVerified, waitAfter } from '../../src/security/lock';

describe('senha do app', () => {
  it('guarda só o resultado do PBKDF2 e confere a senha', async () => {
    const c = await makeLock('casa 2026', 5, 1000);
    expect(isLockConfig(c)).toBe(true);
    expect(JSON.stringify(c)).not.toContain('casa');
    expect(fromB64(c.hash)).toHaveLength(32);
    expect(fromB64(c.salt)).toHaveLength(16);
    expect(await checkPassword(c, 'casa 2026')).toBe(true);
    expect(await checkPassword(c, 'casa 2027')).toBe(false);
    expect(await checkPassword(c, '')).toBe(false);
  });
  it('sal diferente a cada senha', async () => {
    const [a, b] = await Promise.all([makeLock('1234', 5, 1000), makeLock('1234', 5, 1000)]);
    expect(a.salt).not.toBe(b.salt);
    expect(a.hash).not.toBe(b.hash);
  });
  it('acentos com composição diferente valem a mesma senha', async () => {
    const c = await makeLock('maçã', 0, 1000);
    expect(await checkPassword(c, 'maçã')).toBe(true);
  });
  it('recusa senha curta', async () => {
    await expect(makeLock('123')).rejects.toThrow(/pelo menos 4/);
  });
  it('comparação de bytes', () => {
    expect(sameBytes(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 3]))).toBe(true);
    expect(sameBytes(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 4]))).toBe(false);
    expect(sameBytes(new Uint8Array([1, 2]), new Uint8Array([1, 2, 0]))).toBe(false);
    expect(toB64(fromB64('AAEC/w=='))).toBe('AAEC/w==');
  });
  it('espera crescente depois de erros seguidos', () => {
    expect(waitAfter(FREE_TRIES - 1)).toBe(0);
    expect(waitAfter(FREE_TRIES)).toBe(30_000);
    expect(waitAfter(FREE_TRIES + 1)).toBe(60_000);
    expect(waitAfter(FREE_TRIES + 20)).toBe(15 * 60_000);
  });
  it('Face ID: exige usuário presente e verificado', () => {
    const ad = new Uint8Array(37);
    ad[32] = 0x01; expect(userVerified(ad)).toBe(false);
    ad[32] = 0x05; expect(userVerified(ad)).toBe(true);
    expect(userVerified(new Uint8Array(10))).toBe(false);
  });
  it('configuração inválida é ignorada', () => {
    expect(isLockConfig(null)).toBe(false);
    expect(isLockConfig({ v: 1, salt: 'x' })).toBe(false);
  });
});
