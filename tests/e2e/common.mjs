// E2E das Despesas comuns (6.7): casa, arquivo da outra pessoa, plano pela média, quem paga e acerto de Pix (caso de ouro 11).
// Uso: npm run build && npm run e2e:common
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
const PORT = 4324, URL_ = `http://localhost:${PORT}${BASE}`;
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

const U = 'usr_E2E00001', A = 'acc_E2ECC0001', REN = 'usr_renatoE2E1';
const PERIODS = ['2026-06-10', '2026-07-10', '2026-08-10', '2026-09-10', '2026-10-10', '2026-11-10'];   // 6 períodos fechados antes de 2026-12
const mk = (owner, id, d, cat, sub, v, extra = {}) => ({ id, owner_user_id: owner, account_id: A, posted_date: d, description: `LANC ${id}`, amount_minor: v, currency: 'BRL', status: 'posted', category_id: cat, subcategory_id: sub, ...extra });
const MINE = [...PERIODS.map((d, i) => mk(U, `tx_E2ECOMESC${i}`, d, 'cat_sys_educacao', 'cat_sys_educacao_escola', -310000)),
  mk(U, 'tx_E2ECOMLAZ1', '2026-11-12', 'cat_sys_lazer', null, -50000)];
const now = '2026-12-10T12:00:00.000Z';
const env = kind => ({ kind, schema_version: '1.1.0', exported_at: now, owner: { user_id: REN, display_name: 'Renato' }, scope: 'household_only', mode: 'snapshot' });
const HIS = {
  format: 'controle-financeiro-casa', bundle_version: 1, created_at: now,
  envelopes: [
    { ...env('transactions'), transactions: PERIODS.map((d, i) => ({ ...mk(REN, `tx_E2ERENIPT${i}`, d, 'cat_sys_casa', 'cat_sys_casa_iptu', -52000), account_id: 'acc_RENCC0001', visibility: 'household' })) },
    { ...env('categories'), categories: [{ id: 'cat_sys_casa', key: 'casa', name: 'Casa', parent_id: null, kind: 'expense' }, { id: 'cat_sys_casa_iptu', key: 'iptu', name: 'IPTU', parent_id: 'cat_sys_casa' }] },
  ],
};

async function run(width, theme) {
  const tag = `${width}-${theme === 'dark' ? 'escuro' : 'claro'}`;
  const ctx = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 900 }, deviceScaleFactor: 2, colorScheme: theme, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', acceptDownloads: true });
  await ctx.addInitScript(() => { const D = Date; const fixed = new D('2026-12-11T12:00:00-03:00').getTime(); globalThis.Date = class extends D { constructor(...a) { super(...(a.length ? a : [fixed])); } static now() { return fixed; } }; });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(URL_);
  await page.getByRole('tab', { name: /Painel/ }).waitFor();
  await seed(page, 'accounts', ACCS);
  await seed(page, 'transactions', MINE);
  await page.reload();
  const cur = await page.evaluate(() => document.documentElement.dataset.theme);
  if (cur !== theme) await page.getByTestId('theme-toggle').click();

  await page.getByRole('tab', { name: /Despesas comuns/ }).click();
  ok((await page.getByTestId('rules').innerText()).includes('Casa') && (await page.getByTestId('rules').innerText()).includes('Educação'), `${tag}: regras: Casa e Educação são comuns por padrão`);
  await page.getByRole('button', { name: 'Criar a casa' }).click();
  const me = page.getByTestId('members').getByLabel('Nome').first();
  await me.fill('Diana'); await me.press('Tab');
  await page.getByLabel('Nome da outra pessoa').fill('Renato');
  await page.getByRole('button', { name: 'Adicionar pessoa' }).click();
  await page.getByTestId('members').locator('li').nth(1).waitFor();
  ok((await page.getByTestId('members').innerText()).includes('aguardando o arquivo'), `${tag}: Renato cadastrado, aguardando o arquivo dele`);

  // arquivo do Renato: liga à pessoa já cadastrada
  await page.getByTestId('import-house').setInputFiles({ name: 'casa-renato.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(HIS)) });
  await page.getByRole('alertdialog').or(page.getByRole('dialog')).getByRole('button', { name: 'Sim, é a mesma pessoa' }).click();
  await page.getByTestId('other-data').waitFor();
  ok((await page.getByTestId('other-data').innerText()).includes('Renato: 6 despesas comuns'), `${tag}: arquivo do Renato importado (6 despesas comuns), separado dos meus dados`);
  ok(await page.getByTestId('members').locator('li').count() === 2 && (await page.getByTestId('members').innerText()).includes('dados importados'), `${tag}: ligado ao Renato já cadastrado (sem duplicar a pessoa)`);

  // plano 2027 pela média dos 6 períodos fechados
  ok(await page.getByTestId('com-year').innerText() === 'Plano da casa 2027', `${tag}: em dezembro, o plano abre no ano seguinte`);
  ok((await page.getByTestId('new-plan').innerText()).includes('2 itens') && (await page.getByTestId('new-plan').innerText()).includes('jun/26 a nov/26'), `${tag}: projeção com 2 itens, de jun/26 a nov/26`);
  await page.getByRole('button', { name: 'Gerar pela média' }).click();
  await page.getByTestId('plan-items').waitFor();
  const items = page.getByTestId('plan-item');
  ok(await items.count() === 2, `${tag}: Escola e IPTU (lazer não é comum: fora)`);
  ok(await page.getByLabel('Quem paga direto: Educação · Escola').evaluate(s => s.selectedOptions[0].text) === 'Diana'
    && await page.getByLabel('Quem paga direto: Casa · IPTU').evaluate(s => s.selectedOptions[0].text) === 'Renato', `${tag}: quem paga direto sugerido pelo histórico`);
  const pix = page.getByTestId('pix');
  ok((await pix.innerText()).includes('Renato faz Pix de R$ 1.290,00 para Diana por mês') && (await pix.innerText()).includes('(R$ 15.480,00 no ano)'), `${tag}: caso de ouro 11: Renato faz Pix de R$ 1.290,00 por mês (R$ 15.480,00 no ano)`);
  await page.screenshot({ path: path.join(SHOTS, `comum-${tag}.png`), fullPage: true });

  // item manual sem pagador: fora do acerto e sinalizado
  await page.getByLabel('Novo item (ex.: Escola - reajuste)').fill('Escola - reajuste');
  await page.getByRole('button', { name: 'Acrescentar item' }).click();
  await page.getByLabel('Por mês: Escola - reajuste').fill('200');
  await page.getByLabel('Por mês: Escola - reajuste').press('Enter');
  await page.waitForFunction(() => document.querySelector('[data-testid=unassigned]')?.textContent.includes('200,00')).catch(() => {});
  ok((await page.getByTestId('unassigned').innerText()).includes('1 item sem quem paga (R$ 200,00 por mês)'), `${tag}: item sem pagador fica fora do acerto e é sinalizado`);
  ok((await pix.innerText()).includes('R$ 1.290,00'), `${tag}: acerto não muda com o item sem pagador`);
  await page.getByLabel('Quem paga direto: Escola - reajuste').selectOption({ label: 'Diana' });
  await page.waitForFunction(() => document.querySelector('[data-testid=pix]')?.textContent.includes('1.390,00'));
  ok(true, `${tag}: com pagador, o item entra: Pix de R$ 1.390,00`);
  // divisão própria: IPTU 0% para Diana (Renato paga tudo) → Pix cai 260
  await page.getByLabel('Divisão (Diana %): Casa · IPTU').fill('0');
  await page.getByLabel('Divisão (Diana %): Casa · IPTU').press('Tab');
  await page.waitForFunction(() => document.querySelector('[data-testid=pix]')?.textContent.includes('1.650,00'));
  ok(true, `${tag}: divisão própria do item (IPTU 0/100) entra no acerto: Pix de R$ 1.650,00`);
  // reajuste geral: 10% só nos itens da média não editados
  await page.getByLabel('Reajuste geral (%)').fill('10');
  await page.getByLabel('Reajuste geral (%)').press('Enter');
  await page.waitForFunction(() => document.querySelector('[aria-label="Por mês: Educação · Escola"]')?.value === '3410,00');
  ok(await page.getByLabel('Por mês: Escola - reajuste').inputValue() === '200,00', `${tag}: reajuste de 10% nos itens da média; o manual fica igual`);

  // exportar o meu arquivo da casa
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-house').click()]);
  const mine = JSON.parse(require('node:fs').readFileSync(await dl.path(), 'utf8'));
  ok(mine.format === 'controle-financeiro-casa' && mine.envelopes[0].transactions.length === 6 && mine.envelopes[0].transactions.every(t => t.visibility === 'household'), `${tag}: exporta só as minhas 6 despesas comuns, como household`);
  if (width < 600) ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), `${tag}: sem rolagem horizontal`);
  await page.screenshot({ path: path.join(SHOTS, `comum-${tag}-fim.png`), fullPage: true });

  // os dados do Renato não entram no meu Painel
  await page.getByRole('tab', { name: /Painel/ }).click();
  await page.getByLabel('Mês', { exact: true }).selectOption('11');
  ok(!(await page.getByTestId('tx-table').innerText()).includes('TX_E2ERENIPT') && !(await page.getByTestId('tx-table').innerText()).includes('E2ERENIPT'), `${tag}: lançamentos do Renato não se misturam com os meus`);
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
console.log(failures ? `\n${failures} falha(s)` : '\nE2E despesas comuns ok');
process.exit(failures ? 1 : 0);
