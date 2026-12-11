import { useRef, useState } from 'preact/hooks';
import { makeBackup, restoreBackup } from '../../storage/backup';
import { today } from '../../domain/dates';
import { ask } from '../components/Confirm';
import { period, profile, reload, repo, saveProfile, settings, toast, toastError, calendar } from '../state';
import { currentPeriod } from '../../domain/periods';
import { canInstall, install, isIos, isStandalone, persisted } from '../pwa';
import { t } from '../../i18n/pt-BR';
import { afterWipe, runSync, signIn, signOut, syncState } from '../sync';
import { syncAvailable } from '../../sync/auth';
import { LockCard } from './LockCard';


/** Baixa um backup JSON de tudo o que está neste aparelho. */
export async function downloadBackup() {
  try {
    const b = await makeBackup(repo, __APP_VERSION__);
    const blob = new Blob([JSON.stringify(b, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `controle-financeiro-backup-${today()}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    return true;
  } catch (e) { toastError(e); return false; }
}

/** Backup e restauração (antecipados da fase 8: com os dados só no aparelho, o risco de perda é alto), nome e armazenamento. */
export function Export() {
  const [name, setName] = useState(profile.value.display_name);
  const file = useRef<HTMLInputElement>(null);

  const download = downloadBackup;
  async function restore(f: File) {
    try {
      const raw = JSON.parse(await f.text());
      if (!(await ask(t.exp.confirmRestore, { title: t.exp.restore.replace('…', ''), ok: 'Restaurar', danger: true }))) return;
      const res = await restoreBackup(repo, raw);
      await reload();
      period.value = currentPeriod(calendar.value);
      setName(profile.value.display_name);
      toast(t.exp.restored(res.records));
      await afterWipe();   // conectado: este aparelho volta a ser da conta e mescla com o OneDrive
    } catch (e) {
      toastError(e instanceof SyntaxError ? new Error('Este arquivo não é um JSON válido.') : e);
    } finally { if (file.current) file.current.value = ''; }
  }
  async function saveName(e: Event) {
    e.preventDefault();
    if (await saveProfile({ ...profile.value, display_name: name.trim() })) toast(t.exp.nameSaved);
  }

  return (
    <div class="stack">
      <LockCard />
      {syncAvailable() && <SyncCard />}

      <section class="card" aria-labelledby="bk-h">
        <div class="card-head"><h2 id="bk-h">{t.exp.backup}</h2></div>
        <p style={{ marginTop: 0 }}>{t.exp.backupHint}</p>
        <div class="row">
          <button type="button" class="btn primary" onClick={download}>{t.exp.download}</button>
          <button type="button" class="btn" onClick={() => file.current?.click()}>{t.exp.restore}</button>
          <input ref={file} type="file" accept="application/json,.json" class="sr-only" tabIndex={-1} aria-label={t.exp.restore} data-testid="restore-input"
            onChange={e => { const f = e.currentTarget.files?.[0]; if (f) restore(f); }} />
        </div>
      </section>

      <section class="card" aria-labelledby="pf-h">
        <div class="card-head"><h2 id="pf-h">{t.exp.profile}</h2></div>
        <form class="row" onSubmit={saveName}>
          <input class="input grow" style={{ maxWidth: '320px' }} aria-label={t.exp.profile} value={name} onInput={e => setName(e.currentTarget.value)} />
          <button type="submit" class="btn">{t.exp.saveName}</button>
        </form>
        <p class="hint">{t.exp.profileHint}</p>
      </section>

      <section class="card" aria-labelledby="st-h">
        <div class="card-head"><h2 id="st-h">{t.exp.storage}</h2></div>
        <p style={{ margin: 0 }} data-testid="persist-status">{persisted.value ? t.exp.persisted : t.exp.notPersisted}</p>
        {!isStandalone() && (canInstall.value
          ? <div class="row" style={{ marginTop: '12px' }}><button type="button" class="btn" onClick={install}>{t.top.install}</button></div>
          : isIos() && <p class="hint"><strong>{t.pwa.iosTitle}:</strong> {t.pwa.iosSteps}</p>)}
      </section>

      {(() => {
        const c = settings.value.lastCleanup;
        return c && Date.now() - Date.parse(c.at) < 7 * 86_400_000
          ? <p class="hint" data-testid="cleanup-note">{t.imp.cleanupNote(c.count, new Date(c.at).toLocaleDateString('pt-BR'))}</p> : null;
      })()}
      <p class="hint">{t.exp.soon}</p>
      <p class="hint">{t.exp.version(__APP_VERSION__)}</p>
    </div>
  );
}

function SyncCard() {
  const s = syncState.value;
  return (
    <section class="card" aria-labelledby="sy-h" data-testid="sync-card">
      <div class="card-head"><h2 id="sy-h">{t.sync.title}</h2></div>
      <p style={{ marginTop: 0 }}>{s.user ? t.sync.signedAs(s.user.username) : t.sync.signedOut}</p>
      <div class="row">
        {s.user && s.status !== 'locked' ? <>
          <button type="button" class="btn primary" disabled={s.status === 'syncing'} onClick={() => runSync({ manual: true })}>{s.status === 'syncing' ? t.sync.syncing : t.sync.now}</button>
          <button type="button" class="btn" onClick={signOut}>{t.sync.signOut}</button>
        </> : s.user ? <button type="button" class="btn" onClick={signOut}>{t.sync.signOut}</button>
          : <button type="button" class="btn primary" onClick={signIn}>{t.sync.signIn}</button>}
      </div>
      {s.status === 'locked' && <p class="err" role="alert" style={{ marginTop: '8px' }}>{t.sync.lock.title}. {t.sync.lock.body(s.lockedBy ?? '', s.user?.username ?? '')}</p>}
      {s.error && <p class="err" role="alert" style={{ marginTop: '8px' }}>{s.error}</p>}
      {s.folder && (
        <div data-testid="sync-folder" style={{ marginTop: '12px' }}>
          <p style={{ margin: 0 }}>{t.sync.folder}: <strong>{s.folder.path.split('/').join(' › ')}</strong></p>
          <a class="btn sm" style={{ marginTop: '8px', textDecoration: 'none' }} href={s.folder.webUrl} target="_blank" rel="noopener noreferrer">{t.sync.openFolder} ↗</a>
          <p class="hint">{t.sync.files}</p>
        </div>
      )}
      <p class="hint">{t.sync.hint}</p>
      {!s.user && <p class="hint">{t.sync.firstMerge}</p>}
    </section>
  );
}
