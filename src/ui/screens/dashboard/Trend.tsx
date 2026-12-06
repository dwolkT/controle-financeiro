import { useEffect, useRef, useState } from 'preact/hooks';
import type { Chart as ChartT } from 'chart.js';
import type { TrendPoint } from '../../../domain/dashboard';
import { periodShort } from '../../../domain/periods';
import { fmtMoney } from '../../../domain/money';
import { theme } from '../../state';
import { t } from '../../../i18n/pt-BR';

const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** Tendência dos últimos 12 períodos. Chart.js carregado só aqui; a parte prevista aparece tracejada. */
export function Trend({ points }: { points: TrendPoint[] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const chart = useRef<ChartT | null>(null);
  const [loaded, setLoaded] = useState(false);
  const th = theme.value;   // redesenha ao trocar o tema
  useEffect(() => {
    let alive = true;
    import('chart.js/auto').then(({ default: Chart }) => {
      if (!alive || !canvas.current) return;
      const inc = css('--income'), exp = css('--expense'), text = css('--text-3'), line = css('--line');
      const hasPlanned = points.some(p => p.incomePlanned !== p.income || p.expensePlanned !== p.expense);
      const ds = (label: string, data: number[], color: string, dashed = false) => ({
        label, data: data.map(v => v / 100), borderColor: color, backgroundColor: color, borderWidth: 2,
        borderDash: dashed ? [6, 4] : [], pointRadius: dashed ? 0 : 3, tension: .25,
      });
      const datasets = [ds(t.trend.income, points.map(p => p.income), inc), ds(t.trend.expense, points.map(p => p.expense), exp)];
      if (hasPlanned) datasets.push(
        ds(`${t.trend.income} (${t.trend.planned})`, points.map(p => p.incomePlanned), inc, true),
        ds(`${t.trend.expense} (${t.trend.planned})`, points.map(p => p.expensePlanned), exp, true));
      chart.current?.destroy();
      chart.current = new Chart(canvas.current, {
        type: 'line',
        data: { labels: points.map(p => periodShort(p.key)), datasets },
        options: {
          responsive: true, maintainAspectRatio: false, animation: false, interaction: { mode: 'index', intersect: false },
          plugins: {
            legend: { labels: { color: text, boxWidth: 14, font: { family: 'Figtree' } } },
            tooltip: { callbacks: { label: c => `${c.dataset.label}: ${fmtMoney(Math.round((c.parsed.y ?? 0) * 100))}` } },
          },
          scales: {
            x: { ticks: { color: text }, grid: { color: line } },
            y: { ticks: { color: text, callback: v => Number(v).toLocaleString('pt-BR', { notation: 'compact' }) }, grid: { color: line } },
          },
        },
      });
      setLoaded(true);
    });
    return () => { alive = false; };
  }, [points, th]);
  useEffect(() => () => chart.current?.destroy(), []);
  const summary = points.map(p => `${periodShort(p.key)}: receitas ${fmtMoney(p.income)}, despesas ${fmtMoney(p.expense)}`).join('; ');
  return (
    <section class="card" aria-labelledby="tr-h">
      <div class="card-head"><h2 id="tr-h">{t.trend.title}</h2></div>
      <div class="chart-box">
        {!loaded && <p class="muted">{t.trend.loading}</p>}
        <canvas ref={canvas} role="img" aria-label={`${t.trend.title}: ${summary}`} />
      </div>
    </section>
  );
}
