import { useEffect, useRef, useState } from 'preact/hooks';
import { FREE_TRIES } from '../../security/lock';
import { fails, forgetEverything, lockConfig, tryUnlock, unlockBiometric } from '../lock';
import { ask, ConfirmHost } from './Confirm';
import { t } from '../../i18n/pt-BR';

/** Tela de senha: nada dos dados aparece enquanto o app está travado. */
export function LockScreen() {
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [until, setUntil] = useState(() => fails().until);
  const [now, setNow] = useState(Date.now());
  const input = useRef<HTMLInputElement>(null);
  const bio = !!lockConfig.value?.webauthn;
  const waiting = until > now;

  useEffect(() => {
    if (!waiting) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [waiting]);
  useEffect(() => { if (!waiting) input.current?.focus(); }, [waiting]);

  async function submit(e: Event) {
    e.preventDefault();
    if (busy || waiting || !pw) return;
    setBusy(true);
    const r = await tryUnlock(pw);
    setBusy(false);
    if (r.ok) return;
    setPw('');
    if (r.waitMs) { setUntil(Date.now() + r.waitMs); setNow(Date.now()); setMsg(''); }
    else { setMsg(t.lock.wrong(FREE_TRIES - r.count)); input.current?.focus(); }
  }
  async function useBio() {
    setMsg('');
    try { if (!(await unlockBiometric())) setMsg(t.lock.biometricFailed); }
    catch (e) { console.warn(e); setMsg(t.lock.biometricFailed); }
  }
  async function forgot() {
    if (await ask(t.lock.forgotConfirm, { title: t.lock.forgot, ok: t.lock.forgotOk, danger: true })) await forgetEverything();
  }

  return (
    <main class="lock-screen" data-testid="lock-screen">
      <form class="card lock-card" onSubmit={submit} aria-labelledby="lk-h">
        <img src={`${import.meta.env.BASE_URL}icons/favicon.svg`} alt="" width={48} height={48} />
        <h1 id="lk-h">{t.app.name}</h1>
        <p class="muted" style={{ margin: 0 }}>{t.lock.prompt}</p>
        {/* campo de usuário escondido: ajuda o gerenciador de senhas do aparelho a reconhecer o app */}
        <input type="text" name="username" autoComplete="username" value="Controle Financeiro" readOnly hidden />
        <input ref={input} class="input" type="password" name="password" autoComplete="current-password" aria-label={t.lock.password}
          placeholder={t.lock.password} value={pw} disabled={waiting} onInput={e => setPw(e.currentTarget.value)} />
        <button type="submit" class="btn primary" disabled={busy || waiting || !pw}>{busy ? t.lock.checking : t.lock.enter}</button>
        {bio && <button type="button" class="btn" onClick={useBio} disabled={waiting}>{t.lock.biometric}</button>}
        {waiting && <p class="err" role="alert" style={{ margin: 0 }}>{t.lock.wait(Math.ceil((until - now) / 1000))}</p>}
        {msg && <p class="err" role="alert" style={{ margin: 0 }}>{msg}</p>}
        <button type="button" class="link" onClick={forgot}>{t.lock.forgot}</button>
      </form>
      <ConfirmHost />
    </main>
  );
}
