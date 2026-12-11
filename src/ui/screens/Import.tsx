import { signal } from '@preact/signals';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Account } from '../../domain/types';
import { today } from '../../domain/dates';
import { ACCEPT, fromText, readFile, type Source } from '../../import/readers';
import { hintsFor, prepare, type Hints, type Prepared } from '../../import';
import { categories, goTab, liveAccounts, settings, saveSettings, toastError, transactions } from '../state';
import { Review } from './import/Review';
import { t } from '../../i18n/pt-BR';

export const importOpen = signal(false);
export const openImport = () => { importOpen.value = true; };

/** Tela de importação (página inteira): conta, modo, fatura e vencimento, arquivos ou texto colado → revisão. */
export function ImportScreen() {
  if (!importOpen.value) return null;
  return <ImportPage onClose={() => { importOpen.value = false; }} />;
}

function ImportPage({ onClose }: { onClose: () => void }) {
  const accs = liveAccounts.value;
  const [accountId, setAccountId] = useState(() => (settings.value.lastImportAccount && accs.some(a => a.id === settings.value.lastImportAccount) ? settings.value.lastImportAccount : accs[0]?.id) ?? '');
  const acc = accs.find(a => a.id === accountId);
  const [isCard, setIsCard] = useState(acc?.type === 'credit_card');
  const [due, setDue] = useState('');
  const [dueAuto, setDueAuto] = useState(false);
  const [files, setFiles] = useState<Source[]>([]);
  const [paste, setPaste] = useState('');
  const [reading, setReading] = useState(false);
  const [over, setOver] = useState(false);
  const [err, setErr] = useState('');
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    root.current?.querySelector<HTMLElement>('h2')?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('[role=alertdialog]')) onClose(); };
    addEventListener('keydown', onKey);
    return () => { document.body.style.overflow = prev; removeEventListener('keydown', onKey); };
  }, []);

  const sources = useMemo(() => [...files, ...(paste.trim() ? [fromText(paste)] : [])], [files, paste]);
  const hints: Hints | null = useMemo(() => (sources.length ? hintsFor(sources, today()) : null), [sources]);

  // pré-preenche a partir do que foi lido (fatura? vencimento? qual cartão?)
  useEffect(() => {
    if (!hints) return;
    if (hints.cardHint) setIsCard(true);
    if (hints.dueDate && (!due || dueAuto)) { setDue(hints.dueDate); setDueAuto(true); }
    if (hints.last4) { const a = accs.find(x => x.last4 === hints.last4); if (a) chooseAccount(a); }
  }, [hints]);

  function chooseAccount(a: Account | undefined) {
    if (!a) return;
    setAccountId(a.id);
    if (a.type === 'credit_card') setIsCard(true);
  }

  async function addFiles(list: FileList | File[]) {
    setErr(''); setReading(true);
    const out: Source[] = [];
    for (const f of [...list]) {
      try { out.push(await readFile(f)); } catch (e) { toastError(e); }
    }
    setFiles(fs => [...fs, ...out]);
    setReading(false);
    if (input.current) input.current.value = '';
  }

  function next() {
    setErr('');
    if (!sources.length) { setErr(t.imp.nothing); return; }
    if (isCard && !due) { setErr(t.imp.dueNeeded); return; }
    const p = prepare({ sources, accountId, isCard, dueDate: isCard ? due : null, existing: transactions.value, categories: categories.value, today: today() });
    if (!p.rows.length) { setErr(t.imp.noLines); return; }
    if (settings.value.lastImportAccount !== accountId) saveSettings({ ...settings.value, lastImportAccount: accountId });
    setPrepared(p);
    root.current?.scrollTo({ top: 0 });
  }

  return (
    <div class="page-overlay" ref={root} role="dialog" aria-modal="true" aria-labelledby="imp-h" data-testid="import">
      <header class="page-head">
        <h2 id="imp-h" tabIndex={-1}>{prepared ? t.imp.review : t.imp.title}</h2>
        <button type="button" class="btn ghost icon" aria-label={t.common.close} onClick={onClose}>✕</button>
      </header>
      <div class="page-body">
        {prepared ? (
          <Review prepared={prepared} accountId={accountId} accountName={acc?.name ?? ''} isCard={isCard} dueDate={isCard ? due : null}
            onBack={() => setPrepared(null)} onDone={onClose} />
        ) : !accs.length ? (
          <section class="card stack">
            <p style={{ margin: 0 }}>{t.imp.noAccounts}</p>
            <div><button type="button" class="btn primary" onClick={() => { onClose(); goTab('accounts'); }}>{t.imp.goAccounts}</button></div>
          </section>
        ) : (
          <div class="stack" style={{ maxWidth: '760px' }}>
            <section class="card imp-form">
              <label class="field"><span>{t.imp.account}</span>
                <select class="input" aria-label={t.imp.account} value={accountId} onChange={e => chooseAccount(accs.find(a => a.id === e.currentTarget.value))}>
                  {accs.map(a => <option value={a.id}>{a.name} · {t.acc.types[a.type]}{a.last4 ? ` final ${a.last4}` : ''}</option>)}
                </select>
              </label>
              <div class="field"><span>{t.imp.mode}</span>
                <div class="seg" role="group" aria-label={t.imp.mode}>
                  <button type="button" aria-pressed="true">{t.imp.manual}</button>
                  <button type="button" aria-pressed="false" disabled title={t.imp.aiSoon}>{t.imp.ai}</button>
                </div>
              </div>
              <label class="check"><input type="checkbox" checked={isCard} onChange={e => setIsCard(e.currentTarget.checked)} />{t.imp.isCard}</label>
              {isCard && (
                <label class="field"><span>{t.imp.due}{dueAuto && due ? <em class="muted" style={{ fontWeight: 400 }}> · {t.imp.dueDetected}</em> : null}</span>
                  <input class="input" type="date" aria-label={t.imp.due} value={due} onInput={e => { setDue(e.currentTarget.value); setDueAuto(false); }} />
                </label>
              )}
              {hints?.last4 && !accs.some(a => a.last4 === hints.last4) && <p class="hint full">{t.imp.cardSuggest(hints.last4)}</p>}
            </section>

            <section class="card">
              <div class={`drop ${over ? 'over' : ''}`} data-testid="drop"
                onDragOver={e => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
                onDrop={e => { e.preventDefault(); setOver(false); if (e.dataTransfer?.files.length) addFiles(e.dataTransfer.files); }}>
                <p style={{ margin: 0 }}>{t.imp.drop}</p>
                <button type="button" class="btn" onClick={() => input.current?.click()}>{t.imp.choose}</button>
                <input ref={input} type="file" multiple accept={ACCEPT} class="sr-only" tabIndex={-1} aria-label={t.imp.choose} data-testid="import-file"
                  onChange={e => { const l = e.currentTarget.files; if (l?.length) addFiles(l); }} />
                <p class="hint" style={{ margin: 0 }}>{t.imp.accepted}</p>
              </div>
              {reading && <p class="hint" role="status">{t.imp.reading}</p>}
              {files.length > 0 && (
                <ul class="list" data-testid="import-files" style={{ marginTop: '8px' }}>
                  {files.map((f, i) => {
                    const n = hintsFor([f], today());
                    return (
                      <li key={`${f.name}-${i}`}>
                        <span class="grow"><strong>{f.name}</strong><br /><span class="meta">{t.imp.readLines(n.lines, n.formats[0])}</span></span>
                        <button type="button" class="btn sm" aria-label={t.imp.remove(f.name)} onClick={() => setFiles(fs => fs.filter((_, k) => k !== i))}>✕</button>
                      </li>
                    );
                  })}
                </ul>
              )}
              <label class="field" style={{ marginTop: '16px' }}><span>{t.imp.paste}</span>
                <textarea class="input" rows={6} aria-label={t.imp.paste} placeholder={t.imp.pastePh} value={paste} onInput={e => setPaste(e.currentTarget.value)} />
              </label>
            </section>
            {err && <p class="err" role="alert">{err}</p>}
            <div class="row end">
              <button type="button" class="btn" onClick={onClose}>{t.common.cancel}</button>
              <button type="button" class="btn primary" onClick={next} disabled={reading}>{t.imp.next}</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
