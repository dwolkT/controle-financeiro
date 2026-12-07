import { runSync, syncState } from '../sync';
import { goTab } from '../state';
import { t } from '../../i18n/pt-BR';

const ago = (iso?: string) => {
  if (!iso) return t.sync.never;
  const s = Math.round((Date.now() - Date.parse(iso)) / 1000);
  return t.sync.synced(s < 60 ? 'agora' : s < 3600 ? `há ${Math.round(s / 60)} min` : `às ${new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`);
};

/** Indicador da barra superior: estado da sincronização; tocar sincroniza (ou leva ao login). */
export function SyncStatus() {
  const s = syncState.value;
  if (s.status === 'off') return null;
  const icon = { idle: '✓', syncing: '↻', offline: '⚠', error: '⚠', signedOut: '☁', locked: '🔒', off: '' }[s.status];
  const label = s.status === 'idle' ? ago(s.lastAt) : s.status === 'signedOut' ? t.sync.signIn : t.sync.status[s.status];
  const detail = [s.pending && s.status !== 'syncing' ? t.sync.pending(s.pending) : '', s.status === 'error' ? `${s.error ?? ''} ${t.sync.tapRetry}` : ''].filter(Boolean).join(' · ');
  return (
    <button type="button" class={`btn sm sync-chip ${s.status}`} data-testid="sync-status" aria-live="polite"
      title={detail || label} aria-label={`${label}${detail ? `. ${detail}` : ''}`}
      onClick={() => (s.status === 'signedOut' || s.status === 'locked' ? goTab('export') : runSync({ manual: true }))}>
      <span aria-hidden="true" class={s.status === 'syncing' ? 'spin' : ''}>{icon}</span>
      <span class="sync-label">{label}</span>
      {s.pending > 0 && s.status !== 'syncing' && <span class="badge" aria-hidden="true">{s.pending}</span>}
    </button>
  );
}
