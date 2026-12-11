import { useState } from 'preact/hooks';
import { goTab, loadError, profile, ready, saveSettings, setTheme, settings, SOON_TABS, tab, TABS, theme, type Tab } from './state';
import { applyUpdate, canInstall, install, isIos, isStandalone, needRefresh } from './pwa';
import { Toasts } from './components/Toasts';
import { ConfirmHost } from './components/Confirm';
import { Modal } from './components/Modal';
import { Soon } from './components/Soon';
import { SyncStatus } from './components/SyncStatus';
import { AccountLock } from './components/AccountLock';
import { ImportScreen, openImport } from './screens/Import';
import { syncState } from './sync';
import { Dashboard } from './screens/Dashboard';
import { Categories } from './screens/Categories';
import { Accounts } from './screens/Accounts';
import { Periods } from './screens/Periods';
import { Reconcile } from './screens/Reconcile';
import { Planning } from './screens/Planning';
import { Compare } from './screens/Compare';
import { Common } from './screens/Common';
import { Export } from './screens/Export';
import { LockScreen } from './components/LockScreen';
import { lockConfig, locked, lockNow } from './lock';
import { t } from '../i18n/pt-BR';

const SOON_TEXT: Partial<Record<Tab, string>> = {};

function Screen({ which }: { which: Tab }) {
  switch (which) {
    case 'dashboard': return <Dashboard />;
    case 'categories': return <Categories />;
    case 'accounts': return <Accounts />;
    case 'periods': return <Periods />;
    case 'reconcile': return <Reconcile />;
    case 'planning': return <Planning />;
    case 'compare': return <Compare />;
    case 'common': return <Common />;
    case 'export': return <Export />;
    default: return <Soon text={SOON_TEXT[which]!} />;
  }
}

function Tabs() {
  const onKey = (e: KeyboardEvent) => {
    const i = TABS.indexOf(tab.value);
    const next = e.key === 'ArrowRight' ? TABS[(i + 1) % TABS.length] : e.key === 'ArrowLeft' ? TABS[(i - 1 + TABS.length) % TABS.length]
      : e.key === 'Home' ? TABS[0] : e.key === 'End' ? TABS[TABS.length - 1] : null;
    if (!next) return;
    e.preventDefault(); goTab(next);
    document.getElementById(`tab-${next}`)?.focus();
  };
  return (
    <nav class="tabs" role="tablist" aria-label="Seções" onKeyDown={onKey}>
      {TABS.map(k => (
        <button key={k} id={`tab-${k}`} type="button" role="tab" class="tab" aria-selected={tab.value === k} aria-controls="painel"
          tabIndex={tab.value === k ? 0 : -1} onClick={() => goTab(k)}>
          {t.tabs[k]}{SOON_TABS[k] && <span class="soon">fase {SOON_TABS[k]}</span>}
        </button>
      ))}
    </nav>
  );
}

function TopBar() {
  const [iosHelp, setIosHelp] = useState(false);
  const dark = theme.value === 'dark';
  const showIos = !canInstall.value && isIos() && !isStandalone();
  return (
    <header class="top">
      <div class="brand">
        <img src={`${import.meta.env.BASE_URL}icons/favicon.svg`} alt="" width={28} height={28} />
        <div style={{ minWidth: 0 }}>
          <h1>{t.app.name}</h1>
          <div class="who" data-testid="who">{t.app.myData}{profile.value.display_name ? ` · ${profile.value.display_name}` : ''}</div>
        </div>
      </div>
      <div class="top-actions">
        <SyncStatus />
        <button type="button" class="btn sm" onClick={openImport}>{t.top.newStatement}</button>
        {canInstall.value && <button type="button" class="btn sm" onClick={install}>{t.top.install}</button>}
        {showIos && <button type="button" class="btn sm" onClick={() => setIosHelp(true)}>{t.top.install}</button>}
        {lockConfig.value && <button type="button" class="btn icon" data-testid="lock-now" aria-label={t.lock.lockNow} title={t.lock.lockNow} onClick={lockNow}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>
        </button>}
        <button type="button" class="btn icon" data-testid="theme-toggle" aria-label={dark ? t.top.themeLight : t.top.themeDark} title={dark ? t.top.themeLight : t.top.themeDark}
          onClick={() => setTheme(dark ? 'light' : 'dark')}>{dark ? '☀' : '☾'}</button>
      </div>
      {iosHelp && <Modal title={t.pwa.iosTitle} onClose={() => setIosHelp(false)} footer={<button type="button" class="btn primary" onClick={() => setIosHelp(false)}>{t.common.ok}</button>}>
        <p style={{ margin: 0 }}>{t.pwa.iosSteps}</p>
      </Modal>}
    </header>
  );
}

export function App() {
  if (locked.value) return <LockScreen />;
  if (loadError.value) return <main><p class="card err" role="alert">{loadError.value}</p></main>;
  if (!ready.value) return <main aria-busy="true"><p class="muted">…</p></main>;
  return (
    <>
      <TopBar />
      {needRefresh.value && (
        <div class="banner" role="status"><span>{t.pwa.update}</span><button type="button" class="btn sm primary" onClick={applyUpdate}>{t.pwa.reload}</button></div>
      )}
      {!settings.value.onboarded && !syncState.value.user && (
        <div class="banner" role="note"><span>{t.pwa.deviceNotice}</span>
          <button type="button" class="btn sm" onClick={() => saveSettings({ ...settings.value, onboarded: true })}>{t.common.ok}</button></div>
      )}
      {settings.value.onboarded && !lockConfig.value && !settings.value.lockHintDismissed && (
        <div class="banner" role="note" data-testid="lock-banner"><span>{t.lock.banner}</span>
          <button type="button" class="btn sm primary" onClick={() => goTab('export')}>{t.lock.bannerGo}</button>
          <button type="button" class="btn sm" onClick={() => saveSettings({ ...settings.value, lockHintDismissed: true })}>{t.lock.bannerLater}</button></div>
      )}
      <Tabs />
      <main>
        <div id="painel" role="tabpanel" aria-labelledby={`tab-${tab.value}`}>
          <Screen which={tab.value} />
        </div>
      </main>
      <ImportScreen />
      <AccountLock />
      <Toasts />
      <ConfirmHost />
    </>
  );
}
