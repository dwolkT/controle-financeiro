import { signal } from '@preact/signals';
import { Modal } from './Modal';
import { t } from '../../i18n/pt-BR';

// Confirmação sem window.confirm(): `await ask(...)` devolve true/false.
interface Ask { text: string; title: string; ok: string; danger: boolean; resolve: (v: boolean) => void }
const current = signal<Ask | null>(null);

export function ask(text: string, opts: { title?: string; ok?: string; danger?: boolean } = {}): Promise<boolean> {
  current.value?.resolve(false);
  return new Promise(resolve => {
    current.value = { text, title: opts.title ?? t.common.confirm, ok: opts.ok ?? t.common.confirm, danger: opts.danger ?? false, resolve };
  });
}

export function ConfirmHost() {
  const a = current.value;
  if (!a) return null;
  const done = (v: boolean) => { current.value = null; a.resolve(v); };
  return (
    <Modal title={a.title} role="alertdialog" onClose={() => done(false)} initialFocus="[data-cancel]"
      footer={<>
        <button type="button" class="btn" data-cancel onClick={() => done(false)}>{t.common.cancel}</button>
        <button type="button" class={`btn ${a.danger ? 'danger solid' : 'primary'}`} data-confirm onClick={() => done(true)}>{a.ok}</button>
      </>}>
      <p style={{ margin: 0 }}>{a.text}</p>
    </Modal>
  );
}
