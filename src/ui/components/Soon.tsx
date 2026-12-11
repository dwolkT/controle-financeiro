import { t } from '../../i18n/pt-BR';

export function Soon({ text }: { text: string }) {
  return (
    <section class="card empty" aria-labelledby="soon-h">
      <h2 id="soon-h" style={{ marginBottom: '8px' }}>{t.soon.title}</h2>
      <p style={{ margin: 0 }}>{text}</p>
    </section>
  );
}
