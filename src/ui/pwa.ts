// PWA: aviso de nova versão, pronto offline, botão Instalar (Android/desktop) e instrução no iPhone.
import { signal } from '@preact/signals';
import { registerSW } from 'virtual:pwa-register';
import { t } from '../i18n/pt-BR';
import { toast } from './state';

export const needRefresh = signal(false);
export const canInstall = signal(false);
export const persisted = signal<boolean | null>(null);
let updateSW: ((reload?: boolean) => Promise<void>) | null = null;
let deferred: (Event & { prompt: () => Promise<void>; userChoice: Promise<unknown> }) | null = null;

export const isStandalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
export const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export function setupPwa() {
  if ('serviceWorker' in navigator && import.meta.env.PROD) {
    updateSW = registerSW({
      onNeedRefresh() { needRefresh.value = true; },
      onOfflineReady() { toast(t.pwa.offline); },
    });
  }
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e as typeof deferred; canInstall.value = true; });
  addEventListener('appinstalled', () => { canInstall.value = false; deferred = null; });
  // Pede ao navegador para não apagar os dados locais (no iPhone vale mais com o app instalado).
  navigator.storage?.persisted?.().then(async p => {
    persisted.value = p || (await navigator.storage.persist?.().catch(() => false)) || false;
  }).catch(() => { persisted.value = false; });
}

export async function install() {
  if (!deferred) return;
  await deferred.prompt();
  await deferred.userChoice;
  deferred = null; canInstall.value = false;
}
export const applyUpdate = () => updateSW?.(true);
