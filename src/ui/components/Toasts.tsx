import { dismissToast, toastError, toasts } from '../state';
import { t } from '../../i18n/pt-BR';

export function Toasts() {
  return (
    <div class="toasts" role="status" aria-live="polite">
      {toasts.value.map(x => (
        <div key={x.id} class={`toast ${x.kind ?? ''}`}>
          <span>{x.text}</span>
          {x.undo && <button type="button" onClick={async () => { dismissToast(x.id); try { await x.undo!(); } catch (e) { toastError(e); } }}>{t.common.undo}</button>}
          <button type="button" aria-label={t.common.close} onClick={() => dismissToast(x.id)}>✕</button>
        </div>
      ))}
    </div>
  );
}
