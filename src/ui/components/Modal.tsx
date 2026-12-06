import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { t } from '../../i18n/pt-BR';

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
let titleSeq = 0;

/** Diálogo acessível: foco preso dentro, Esc fecha, foco volta para quem abriu, fundo sem rolagem. */
export function Modal(props: { title: string; onClose: () => void; children: ComponentChildren; footer?: ComponentChildren; role?: 'dialog' | 'alertdialog'; initialFocus?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useRef(`mt-${++titleSeq}`).current;
  const onClose = useRef(props.onClose);
  onClose.current = props.onClose;
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const el = ref.current!;
    const first = (props.initialFocus && el.querySelector<HTMLElement>(props.initialFocus)) || el.querySelector<HTMLElement>('input, select, textarea') || el.querySelector<HTMLElement>(FOCUSABLE);
    first?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose.current(); return; }
      if (e.key !== 'Tab') return;
      const items = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(x => x.offsetParent !== null);
      if (!items.length) return;
      const a = items[0], b = items[items.length - 1];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); b.focus(); }
      else if (!e.shiftKey && document.activeElement === b) { e.preventDefault(); a.focus(); }
    };
    el.addEventListener('keydown', onKey);
    return () => { el.removeEventListener('keydown', onKey); document.body.style.overflow = prevOverflow; opener?.focus?.(); };
  }, []);
  return (
    <div class="overlay" onMouseDown={e => { if (e.target === e.currentTarget) props.onClose(); }}>
      <div class="modal" ref={ref} role={props.role ?? 'dialog'} aria-modal="true" aria-labelledby={titleId}>
        <header>
          <h2 id={titleId}>{props.title}</h2>
          <button type="button" class="btn ghost icon" aria-label={t.common.close} onClick={props.onClose}>✕</button>
        </header>
        {props.children}
        {props.footer && <footer>{props.footer}</footer>}
      </div>
    </div>
  );
}
