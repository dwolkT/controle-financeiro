// E2E do Planejamento (6.6), do planejado no Painel e do Comparativo (6.5.1). Celular claro e desktop escuro.
// Uso: npm run build && npm run e2e:plan
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SHOTS = path.join(root, 'tests/e2e/shots');

mkdirSync(SHOTS, { recursive: true });
const BASE = process.env.E2E_BASE ?? '/';
const PORT = 4323, URL_ = `http://localhost:${PORT}${BASE}`;
const server = spawn(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), 'preview', '--base', BASE, '--port', String(PORT), '--strictPort'], { cwd: root, stdio: 'pipe' });
process.on('exit', () => server.kill());
await new Promise((res, rej) => { server.stdout.on('data', d => String(d).includes(String(PORT)) && res()); setTimeout(() => rej(new Error('preview não subiu')), 20000); });

let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? '✓' : '✗'} ${msg}`); if (!cond) failures++; };
const browser = await chromium.launch({ args: ['--lang=pt-BR'] });

async function seed(page, store, recs) {
  await page.evaluate(async ([store, recs]) => {
    const db = await new Promise((res, rej) => { const r = indexedDB.open('controle-financeiro'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    await new Promise((res, rej) => { const tx = db.transaction(store, 'readwrite'); recs.forEach(x => tx.objectStore(store).put(x)); tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
    db.close();
  }, [store, recs]);
}
const ACCS = [
  { id: 'acc_E2ECC0001', name: 'Itaú CC', type: 'checking', owner_user_id: 'usr_E2E00001' },
  { id: 'acc_E2EBLK001', name: 'Black', type: 'credit_card', last4: '1234', owner_user_id: 'usr_E2E00001' },
];

const U = 'usr_E2E00001', A = 'acc_E2ECC0001';
const tx = (id, d, cat, v, extra = {}) => ({ id: `tx_E2EPLN${id}`, owner_user_id: U, account_id: A, posted_date: d, description: `LANC ${id}`, amount_minor: v, currency: 'BRL', status: 'posted', category_id: cat, ...extra });
const TXS = [
  tx('001', '2026-10-05', 'cat_sys_receita', 1800000), tx('002', '2026-10-10', 'cat_sys_casa', -400000), tx('003', '2026-10-12', 'cat_sys_invest', -100000),
  tx('004', '2026-11-05', 'cat_sys_receita', 2000000), tx('005', '2026-11-10', 'cat_sys_casa', -500000), tx('006', '2026-11-12', 'cat_sys_invest', -300000),
  tx('007', '2026-11-13', 'cat_sys_invest', 100000),
];

async function run(width, theme) {
  const tag = `${width}-${theme === 'dark' ? 'escuro' : 'claro'}`;
  const ctx = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 900 }, deviceScaleFactor: 2, colorScheme: theme, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
  await ctx.addInitScript(() => { const D = Date; const fixed = new D('2026-12-07T12:00:00-03:00').getTime(); globalThis.Date = class extends D { constructor(...a) { super(...(a.length ? a : [fixed])); } static now() { return fixed; } }; });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(URL_);
  await page.getByRole('tab', { name: /Painel/ }).waitFor();
  await seed(page, 'accounts', ACCS);
  await seed(page, 'transactions', TXS);
  await page.reload();
  const cur = await page.evaluate(() => document.documentElement.dataset.theme);
  if (cur !== theme) await page.getByTestId('theme-toggle').click();
  const toastGone = () => page.locator('.toast').first().waitFor({ state: 'detached', timeout: 15000 }).catch(() => {});

  // ---------- Planejamento ----------
  await page.getByRole('tab', { name: /Planejamento/ }).click();
  ok(await page.getByTestId('plan-year').innerText() === 'Orçamento 2026', `${tag}: abre no ano do período atual`);
  const y26 = page.getByTestId('year-2026'), y27 = page.getByTestId('year-2027');
  ok((await y26.innerText()).includes('Sem orçamento para 2026'), `${tag}: 15.3: ano sem orçamento fica "sem orçamento"`);
  ok(await y27.getByRole('button', { name: /Repetir/ }).count() === 0, `${tag}: sem orçamento de 2026, não há o que repetir em 2027`);
  await y26.getByRole('button', { name: 'Começar do zero' }).click();
  await page.getByLabel('Receita 2026', { exact: true }).fill('20.000,00');
  await page.getByLabel('Receita 2026', { exact: true }).press('Enter');
  await page.getByLabel('Casa 2026', { exact: true }).fill('4500');
  await page.getByLabel('Casa 2026', { exact: true }).press('Enter');
  await page.getByLabel('Investimentos 2026', { exact: true }).fill('2.500,00');
  await page.getByLabel('Investimentos 2026', { exact: true }).press('Tab');
  const totals = page.getByTestId('plan-totals');
  await page.waitForFunction(() => document.querySelector('[data-testid=plan-totals-2026] tr.total td')?.textContent.includes('13.000,00'));
  ok(true, `${tag}: saldo planejado por mês = receitas − despesas − investimentos (13.000,00)`);
  ok((await totals.innerText()).includes('156.000,00'), `${tag}: saldo planejado no ano (12 meses)`);

  // exceção por mês: Casa mais cara em janeiro
  await page.getByRole('button', { name: 'Exceções por mês: Casa' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('janeiro').fill('9.000,00');
  await dlg.getByRole('button', { name: 'Salvar' }).click();
  await dlg.waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.querySelector('[aria-label="Exceções por mês: Casa"]')?.textContent === '1✱').catch(() => {});
  ok(await page.getByRole('button', { name: 'Exceções por mês: Casa' }).innerText() === '1✱', `${tag}: exceção de janeiro marcada na linha`);
  ok((await totals.innerText()).includes('151.500,00'), `${tag}: saldo do ano considera a exceção (156.000 − 4.500)`);

  // Repetir 2026 em 2027 com 10%
  await toastGone();
  await y27.getByLabel('Reajuste (%) 2027').fill('10');
  await y27.getByRole('button', { name: 'Repetir 2026' }).click();
  await page.getByLabel('Casa 2027', { exact: true }).waitFor();
  await page.waitForFunction(() => document.querySelector('input[aria-label="Casa 2027"]')?.value === '4950,00');
  ok(true, `${tag}: Repetir 2026 com 10%: Casa 2027 = 4.950,00`);
  ok((await y27.innerText()).includes('3 linhas'), `${tag}: orçamento 2027 com as 3 linhas`);
  await page.getByRole('button', { name: 'Ano seguinte' }).click();
  ok((await page.getByTestId('plan-year').locator('..').innerText()).includes('Repetido de 2026 com reajuste de 10%'), `${tag}: derived_from mostrado`);
  await page.getByRole('button', { name: 'Ano anterior' }).click();
  if (width < 600) ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), `${tag}: Planejamento sem rolagem horizontal`);
  await page.screenshot({ path: path.join(SHOTS, `plan-${tag}.png`), fullPage: true });

  // ---------- Painel: planejado ----------
  await page.getByRole('tab', { name: /Painel/ }).click();
  await page.getByLabel('Mês', { exact: true }).selectOption('11');
  ok((await page.getByTestId('kpi-expense').innerText()).includes('planejado R$ 4.500,00'), `${tag}: Painel: despesa planejada no KPI`);
  ok((await page.getByTestId('kpi-balance').innerText()).includes('planejado R$ 13.000,00'), `${tag}: Painel: saldo planejado`);
  const casaPlan = page.getByTestId('bd-expense').getByTestId('bd-plan');
  ok((await casaPlan.innerText()).includes('acima do planejado') && (await casaPlan.innerText()).includes('+11%'), `${tag}: Painel: Casa acima do planejado (+R$ 500,00, +11%)`);
  ok(!(await page.getByTestId('bd-income').getByTestId('bd-plan').innerText()).includes('acima'), `${tag}: Painel: receita no planejado não é alerta`);

  // ---------- Comparativo ----------
  await page.getByRole('tab', { name: /Comparativo/ }).click();
  ok((await page.getByTestId('cmp-range').innerText()) === 'Novembro de 2026: 27/10/2026 a 26/11/2026 · Outubro de 2026: 27/09/2026 a 26/10/2026', `${tag}: título com as datas reais dos dois períodos`);
  const casa = await page.getByTestId('cmp-cat_sys_casa').innerText();
  ok(casa.includes('4.000,00') && casa.includes('5.000,00') && casa.includes('4.500,00') && casa.includes('+R$ 1.000,00'), `${tag}: Casa: anterior, atual, planejado e variação`);
  const inv = await page.getByTestId('cmp-investment').locator('tr.block').innerText();
  ok(inv.includes('Investimentos (líquido)') && inv.includes('1.000,00') && inv.includes('2.000,00') && inv.includes('2.500,00'), `${tag}: Investimentos líquido (aporte − resgate) com planejado`);
  ok((await page.getByTestId('cmp-balance').innerText()).includes('13.000,00'), `${tag}: Saldo com planejado`);
  if (width < 600) ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), `${tag}: Comparativo sem rolagem horizontal`);
  await page.screenshot({ path: path.join(SHOTS, `cmp-${tag}.png`), fullPage: true });
  // janeiro de 2027: planejado vem do orçamento 2027 com a exceção reajustada
  await page.getByLabel('Mês', { exact: true }).selectOption('1');
  await page.getByLabel('Ano', { exact: true }).selectOption('2027');
  ok((await page.getByTestId('cmp-expense').locator('tr.block').innerText()).includes('9.900,00'), `${tag}: planejado de jan/2027 = exceção de janeiro reajustada (9.900,00)`);
  await page.getByLabel('Ano', { exact: true }).selectOption('2028');
  ok((await page.getByTestId('cmp-balance').innerText()).includes('—') && await page.getByText('Sem orçamento para 2028').isVisible(), `${tag}: 15.3: 2028 sem orçamento, Planejado vazio`);

  ok(errors.length === 0, `${tag}: sem erros no console (${errors.join(' | ')})`);
  await ctx.close();
}

try {
  await run(390, 'light');
  await run(1280, 'dark');
} finally {
  await browser.close();
  server.kill();
}
console.log(failures ? `\n${failures} falha(s)` : '\nE2E planejamento ok');
process.exit(failures ? 1 : 0);
