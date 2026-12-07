import { useState } from 'preact/hooks';
import { Modal } from './Modal';
import { ask } from './Confirm';
import { signOut, syncState, wipeAndEnter } from '../sync';
import { downloadBackup } from '../screens/Export';
import { toast } from '../state';
import { t } from '../../i18n/pt-BR';

/** Trava de conta: o aparelho tem dados de outra pessoa. Nada sincroniza até limpar ou sair. */
export function AccountLock() {
  const s = syncState.value;
  const [busy, setBusy] = useState(false);
  if (s.status !== 'locked' || !s.user) return null;
  const owner = s.lockedBy ?? '';
  const user = s.user.username;
  async function wipe() {
    if (!(await ask(t.sync.lock.confirm(owner), { title: t.sync.lock.wipe, ok: t.sync.lock.wipe, danger: true }))) return;
    setBusy(true);
    try { await wipeAndEnter(); toast(t.sync.lock.signedIn(user)); } finally { setBusy(false); }
  }
  return (
    <Modal title={t.sync.lock.title} role="alertdialog" onClose={signOut} initialFocus="[data-first]"
      footer={<>
        <button type="button" class="btn" onClick={signOut} disabled={busy}>{t.sync.lock.cancel}</button>
        <button type="button" class="btn danger" onClick={wipe} disabled={busy}>{t.sync.lock.wipe}</button>
      </>}>
      <p data-testid="lock-body">{t.sync.lock.body(owner, user)}</p>
      <button type="button" class="btn primary" data-first onClick={downloadBackup}>{t.sync.lock.backup}</button>
    </Modal>
  );
}
