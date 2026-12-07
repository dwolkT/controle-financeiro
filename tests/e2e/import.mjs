// E2E da importação: fatura XLSX do cartão, extrato TXT da conta corrente e texto colado → revisão → salvar → Painel.
// Reimportar não duplica. Celular (390 px, claro) e desktop (1280 px, escuro). Uso: npm run build && npm run e2e:import
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SHOTS = path.join(root, 'tests/e2e/shots');
const FIX = path.join(root, 'tests/fixtures/itau');
mkdirSync(SHOTS, { recursive: true });
const BASE = process.env.E2E_BASE ?? '/';
const PORT = 4322, URL_ = `http://localhost:${PORT}${BASE}`;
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

async function run(width, theme) {
  const tag = `${width}-${theme === 'dark' ? 'escuro' : 'claro'}`;
  const ctx = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 900 }, deviceScaleFactor: 2, colorScheme: theme, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(URL_);
  await page.getByRole('tab', { name: /Painel/ }).waitFor();
  await seed(page, 'accounts', ACCS);
  await page.reload();
  const cur = await page.evaluate(() => document.documentElement.dataset.theme);
  if (cur !== theme) await page.getByTestId('theme-toggle').click();
  await page.getByRole('tab', { name: /Painel/ }).waitFor();

  const dlg = page.getByTestId('import');
  const open = async () => { await page.getByRole('button', { name: '+ Novo extrato' }).click(); await dlg.waitFor(); };

  // ---------- fatura XLSX ----------
  await open();
  await page.getByTestId('import-file').setInputFiles(path.join(FIX, 'fatura-cartao.xlsx'));
  await dlg.getByTestId('import-files').getByText('fatura-cartao.xlsx').waitFor();
  ok((await dlg.getByTestId('import-files').innerText()).includes('75 linhas'), `${tag}: XLSX lido, nome do arquivo e número de linhas aparecem`);
  ok(await dlg.getByLabel('É fatura de cartão').isChecked(), `${tag}: reconhece fatura de cartão`);
  ok(await dlg.getByLabel('Vencimento da fatura').inputValue() === '2026-08-06', `${tag}: vencimento lido do arquivo`);
  ok(await dlg.getByLabel('Conta de destino').evaluate(s => s.selectedOptions[0].text.startsWith('Black')), `${tag}: escolhe o cartão pelo final 1234`);
  await page.screenshot({ path: path.join(SHOTS, `import-${tag}-arquivo.png`) });
  await dlg.getByRole('button', { name: 'Revisar' }).click();
  await dlg.getByTestId('review-table').waitFor();
  ok(await dlg.locator('[data-testid=review-table] tbody tr').count() === 74, `${tag}: revisão com 74 lançamentos (pagamento ignorado)`);
  ok((await dlg.getByTestId('invoice-total').innerText()).includes('confere'), `${tag}: total calculado confere com o impresso`);
  const oldRow = await page.evaluate(() => [...document.querySelectorAll('[data-testid=review-table] tbody tr')].find(tr => tr.querySelector('td.c-desc input').value.startsWith('Amazon Prime Br'))?.innerText ?? '');
  ok(oldRow.includes('data original 02/11/2025'), `${tag}: parcela antiga com data original (regra dos 40 dias)`);
  await page.screenshot({ path: path.join(SHOTS, `import-${tag}-revisao.png`) });
  await dlg.getByRole('button', { name: 'Importar 74 lançamentos' }).click();
  await dlg.waitFor({ state: 'hidden' });
  ok(await page.getByText(/Importação concluída: 74 novos/).isVisible(), `${tag}: resumo da gravação`);
  ok(await page.locator('[data-testid=tx-table] tbody tr').count() > 0, `${tag}: Painel mostra os lançamentos importados`);
  await page.screenshot({ path: path.join(SHOTS, `import-${tag}-painel.png`) });

  // reimportar: nada duplica
  await open();
  await page.getByTestId('import-file').setInputFiles(path.join(FIX, 'fatura-cartao.xlsx'));
  await dlg.getByTestId('import-files').getByText('fatura-cartao.xlsx').waitFor();
  await dlg.getByRole('button', { name: 'Revisar' }).click();
  await dlg.getByTestId('review-table').waitFor();
  ok((await dlg.getByTestId('review-summary').innerText()).includes('0 marcadas'), `${tag}: reimportar a mesma fatura: tudo desmarcado ("já existe")`);
  await dlg.getByRole('button', { name: 'Fechar' }).click();

  // ---------- a mesma fatura em PDF (duas colunas) ----------
  await open();
  await page.getByTestId('import-file').setInputFiles(path.join(FIX, 'fatura-cartao.pdf'));
  await dlg.getByTestId('import-files').getByText('fatura-cartao.pdf').waitFor({ timeout: 20000 });
  ok(await dlg.getByLabel('É fatura de cartão').isChecked(), `${tag}: PDF reconhecido como fatura de cartão`);
  ok(await dlg.getByLabel('Vencimento da fatura').inputValue() === '2026-08-06', `${tag}: PDF: vencimento lido`);
  ok(await dlg.getByLabel('Conta de destino').evaluate(s => s.selectedOptions[0].text.startsWith('Black')), `${tag}: PDF: cartão pelo final 1234`);
  await dlg.getByRole('button', { name: 'Revisar' }).click();
  await dlg.getByTestId('review-table').waitFor();
  ok(await dlg.locator('[data-testid=review-table] tbody tr').count() === 94, `${tag}: PDF: 74 da fatura + 20 das próximas faturas`);
  ok((await dlg.getByTestId('invoice-total').innerText()).includes('confere'), `${tag}: PDF: total confere com o impresso`);
  ok(await dlg.locator('[data-testid=review-table] .tag.planned', { hasText: 'próxima fatura' }).count() === 20, `${tag}: PDF: parcelas futuras marcadas "previsto · próxima fatura"`);
  ok((await dlg.getByTestId('review-summary').innerText()).includes('20 marcadas'), `${tag}: PDF depois do XLSX: só as 20 parcelas futuras entram`);
  await page.screenshot({ path: path.join(SHOTS, `import-${tag}-pdf.png`) });
  await dlg.getByRole('button', { name: 'Importar 20 lançamentos' }).click();
  await dlg.waitFor({ state: 'hidden' });
  await page.locator('.toast').first().waitFor({ state: 'detached', timeout: 15000 }).catch(() => {});

  // ---------- extrato da conta corrente (TXT) ----------
  await open();
  await dlg.getByLabel('Conta de destino').selectOption({ label: 'Itaú CC · Conta corrente' });
  await dlg.getByLabel('É fatura de cartão').uncheck().catch(() => {});
  await page.getByTestId('import-file').setInputFiles(path.join(FIX, 'Extrato_Conta_Corrente-010820261221.txt'));
  await dlg.getByTestId('import-files').getByText(/Extrato_Conta_Corrente/).waitFor();
  await dlg.getByRole('button', { name: 'Revisar' }).click();
  await dlg.getByTestId('review-table').waitFor();
  ok(await dlg.locator('[data-testid=review-table] .tag', { hasText: 'devolução' }).count() >= 6, `${tag}: devoluções pareadas marcadas fora dos totais`);
  ok(await dlg.locator('[data-testid=review-table] .tag.planned').count() > 0, `${tag}: linhas futuras entram como previsto`);
  await dlg.getByRole('button', { name: /Importar 138 lançamentos/ }).click();
  await dlg.waitFor({ state: 'hidden' });

  // ---------- Conciliação (6.5): a fatura importada e o pagamento na conta corrente ----------
  await page.locator('.toast').first().waitFor({ state: 'detached', timeout: 15000 }).catch(() => {});
  await page.getByRole('tab', { name: /Conciliação/ }).click();
  await page.getByLabel('Mês', { exact: true }).selectOption('8');
  await page.getByLabel('Ano', { exact: true }).selectOption('2026');
  const inv = page.getByTestId('invoice');
  await inv.first().waitFor();
  ok(await inv.count() === 1, `${tag}: uma fatura (XLSX e PDF da mesma fatura não duplicam)`);
  ok(await inv.getByLabel(/Total da fatura/).inputValue() === '10346,90', `${tag}: total da fatura = soma da importação`);
  ok((await inv.getByTestId('invoice-total-src').innerText()).includes('1 importação'), `${tag}: uma parte só`);
  ok((await inv.innerText()).includes('74 lançamentos ligados'), `${tag}: 74 lançamentos ligados à fatura`);
  ok(await inv.getByTestId('invoice-state').innerText() === 'sem pagamento', `${tag}: estado inicial sem pagamento`);
  const pay = inv.getByLabel(/^Pagamento/);
  const opts = await pay.locator('option').allInnerTexts();
  ok(opts.length >= 4 && opts[1].includes('PERS BLACK') && opts[1].startsWith('06/08/2026 (previsto)'), `${tag}: candidatos do extrato, o mais perto do vencimento primeiro (${opts[1]})`);
  await pay.selectOption({ index: 1 });
  await page.waitForFunction(() => document.querySelector('[data-testid=invoice]')?.dataset.state === 'diverge');
  ok((await inv.getByTestId('invoice-paid').innerText()).includes('7.632,01'), `${tag}: pago = valor do pagamento vinculado`);
  ok((await inv.getByTestId('invoice-diff').innerText()).includes('2.714,89'), `${tag}: diferença calculada (divergente)`);
  await page.screenshot({ path: path.join(SHOTS, `conciliacao-${tag}.png`) });
  await inv.getByLabel(/Total da fatura/).fill('7.632,50');
  await inv.getByLabel(/Total da fatura/).press('Enter');
  await page.waitForFunction(() => document.querySelector('[data-testid=invoice]')?.dataset.state === 'ok');
  ok((await inv.getByTestId('invoice-total-src').innerText()).includes('editado à mão'), `${tag}: total editado à mão (total_manual) e conferida com |dif| < R$ 1,00`);
  await inv.getByRole('button', { name: /Usar o calculado/ }).click();
  await page.waitForFunction(() => document.querySelector('[data-testid=invoice]')?.dataset.state === 'diverge');
  ok(await inv.getByLabel(/Total da fatura/).inputValue() === '10346,90', `${tag}: "Usar o calculado" volta à soma das partes`);
  if (width < 600) ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), `${tag}: Conciliação sem rolagem horizontal`);
  await page.screenshot({ path: path.join(SHOTS, `conciliacao-${tag}-fim.png`) });
  await page.getByRole('tab', { name: /Painel/ }).click();

  // ---------- texto colado: 500 linhas ----------
  await open();
  const lines = Array.from({ length: 500 }, (_, i) => `${String(1 + (i % 28)).padStart(2, '0')}/11/2026\tLOJA TESTE ${i}\t\tR$ ${i + 1},00`).join('\n');
  await dlg.getByLabel('Ou cole as linhas do extrato').fill(`data\tlançamento\tparcelamento\tvalor\n${lines}`);
  await dlg.getByLabel('Vencimento da fatura').fill('2026-12-10').catch(() => {});
  await page.locator('.toast').first().waitFor({ state: 'detached', timeout: 15000 }).catch(() => {});   // o aviso da importação anterior cobre o botão no celular
  const t0 = Date.now();
  await dlg.getByRole('button', { name: 'Revisar' }).click();
  await dlg.getByTestId('review-table').waitFor();
  const ms = Date.now() - t0;
  ok(ms < 3000 && await dlg.locator('[data-testid=review-table] tbody tr').count() === 200, `${tag}: 500 linhas coladas → revisão em ${ms} ms, 200 por vez`);
  ok(await dlg.getByRole('button', { name: 'Mostrar mais 200' }).isVisible(), `${tag}: "Mostrar mais" para o resto`);
  if (width < 600) ok(await page.evaluate(() => document.querySelector('.page-overlay').scrollWidth <= document.querySelector('.page-overlay').clientWidth + 1), `${tag}: sem rolagem horizontal da página`);
  await dlg.getByRole('button', { name: 'Fechar' }).click();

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
console.log(failures ? `\n${failures} falha(s)` : '\nE2E importação ok');
process.exit(failures ? 1 : 0);
