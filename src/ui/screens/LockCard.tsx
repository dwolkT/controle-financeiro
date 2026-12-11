import { useState } from 'preact/hooks';
import { AUTO_LOCK_OPTIONS, MIN_LENGTH } from '../../security/lock';
import { biometricAvailable, changePassword, createPassword, disableBiometric, enableBiometric, lockConfig, lockNow, removePassword, setAutoLock } from '../lock';
import { Modal } from '../components/Modal';
import { toast } from '../state';
import { t } from '../../i18n/pt-BR';

function check(pw: string, again: string): string {
  if (pw.length < MIN_LENGTH) return t.lock.short(MIN_LENGTH);
  if (pw !== again) return t.lock.mismatch;
  return '';
}

/** Seção "Senha do app" (aba Exportar): criar, trocar, tirar, bloqueio automático e Face ID. */
export function LockCard() {
  const cfg = lockConfig.value;
  const [pw, setPw] = useState('');
  const [again, setAgain] = useState('');
  const [err, setErr] = useState('');
  const [dialog, setDialog] = useState<'change' | 'remove' | null>(null);
  const [busy, setBusy] = useState(false);

  async function create(e: Event) {
    e.preventDefault();
    const m = check(pw, again);
    setErr(m);
    if (m) return;
    setBusy(true);
    try { await createPassword(pw); setPw(''); setAgain(''); toast(t.lock.created); } finally { setBusy(false); }
  }
  async function toggleBio() {
    if (cfg?.webauthn) { disableBiometric(); toast(t.lock.bioDisabled); return; }
    try { await enableBiometric(); toast(t.lock.bioEnabled); }
    catch (e) { console.warn(e); toast(t.lock.bioError); }
  }

  return (
    <section class="card" aria-labelledby="lk-sec-h" data-testid="lock-card">
      <div class="card-head"><h2 id="lk-sec-h">{t.lock.section}</h2></div>
      {!cfg ? <>
        <p style={{ marginTop: 0 }}>{t.lock.off}</p>
        <form class="pw-form two" onSubmit={create}>
          <label class="field"><span>{t.lock.newPw}</span>
            <input class="input" type="password" autoComplete="new-password" value={pw} onInput={e => setPw(e.currentTarget.value)} /></label>
          <label class="field"><span>{t.lock.confirmPw}</span>
            <input class="input" type="password" autoComplete="new-password" value={again} onInput={e => setAgain(e.currentTarget.value)} /></label>
          {err && <p class="err" role="alert">{err}</p>}
          <div class="row"><button type="submit" class="btn primary" disabled={busy}>{t.lock.create}</button></div>
        </form>
      </> : <>
        <p style={{ marginTop: 0 }} data-testid="lock-on">{t.lock.on}</p>
        <label class="field" style={{ maxWidth: '360px' }}><span>{t.lock.autoLock}</span>
          <select class="input" value={String(cfg.autoLockMin)} onChange={e => setAutoLock(Number(e.currentTarget.value))}>
            {AUTO_LOCK_OPTIONS.map(m => <option key={m} value={String(m)}>{m === 0 ? t.lock.autoNow : t.lock.autoMin(m)}</option>)}
          </select>
        </label>
        {cfg.webauthn && <p class="hint">{t.lock.bioActive}</p>}
        <div class="row" style={{ marginTop: '12px' }}>
          <button type="button" class="btn" onClick={lockNow}>{t.lock.lockNow}</button>
          {(biometricAvailable.value || cfg.webauthn) && <button type="button" class="btn" onClick={toggleBio}>{cfg.webauthn ? t.lock.bioOff : t.lock.bioOn}</button>}
          <button type="button" class="btn" onClick={() => setDialog('change')}>{t.lock.change}</button>
          <button type="button" class="btn danger" onClick={() => setDialog('remove')}>{t.lock.remove}</button>
        </div>
      </>}
      <p class="hint">{t.lock.note}</p>
      {dialog && <PwDialog mode={dialog} onClose={() => setDialog(null)} />}
    </section>
  );
}

function PwDialog({ mode, onClose }: { mode: 'change' | 'remove'; onClose: () => void }) {
  const [cur, setCur] = useState('');
  const [pw, setPw] = useState('');
  const [again, setAgain] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const title = mode === 'change' ? t.lock.change : t.lock.remove;

  async function submit(e?: Event) {
    e?.preventDefault();
    if (mode === 'change') { const m = check(pw, again); if (m) { setErr(m); return; } }
    setBusy(true);
    try {
      const ok = mode === 'change' ? await changePassword(cur, pw) : await removePassword(cur);
      if (!ok) { setErr(t.lock.badCurrent); return; }
      toast(mode === 'change' ? t.lock.changed : t.lock.removed);
      onClose();
    } finally { setBusy(false); }
  }

  return (
    <Modal title={title} onClose={onClose} footer={<>
      <button type="button" class="btn" onClick={onClose}>{t.common.cancel}</button>
      <button type="button" class={`btn ${mode === 'remove' ? 'danger solid' : 'primary'}`} disabled={busy} onClick={() => submit()}>{title}</button>
    </>}>
      <form class="pw-form" onSubmit={submit}>
        <label class="field"><span>{t.lock.currentPw}</span>
          <input class="input" type="password" autoComplete="current-password" value={cur} onInput={e => setCur(e.currentTarget.value)} /></label>
        {mode === 'change' && <>
          <label class="field"><span>{t.lock.newPw}</span>
            <input class="input" type="password" autoComplete="new-password" value={pw} onInput={e => setPw(e.currentTarget.value)} /></label>
          <label class="field"><span>{t.lock.confirmPw}</span>
            <input class="input" type="password" autoComplete="new-password" value={again} onInput={e => setAgain(e.currentTarget.value)} /></label>
        </>}
        {err && <p class="err" role="alert">{err}</p>}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
