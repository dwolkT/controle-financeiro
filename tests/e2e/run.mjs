// E2E (Playwright): build de produção servido por `vite preview`.
// Uso: npm run build && npm run e2e   (capturas em tests/e2e/shots/)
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
// E2E_BASE: subpasta de publicação (ex.: /controle-financeiro/), igual ao BASE_PATH do build
const BASE = process.env.E2E_BASE ?? '/';
const PORT = 4318, URL_ = `http://localhost:${PORT}${BASE}`;

let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? '✓' : '✗'} ${msg}`); if (!cond) failures++; };

const server = spawn(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), 'preview', '--base', BASE, '--port', String(PORT), '--strictPort'], { cwd: root, stdio: 'pipe' });
await new Promise((res, rej) => {
  server.stdout.on('data', d => { if (String(d).includes(String(PORT))) res(); });
  server.on('exit', c => rej(new Error(`preview saiu (${c})`)));
  setTimeout(() => rej(new Error('preview não subiu')), 20000);
});

process.on('exit', () => server.kill());
const browser = await chromium.launch();

/** Grava registros direto no IndexedDB do app (para montar cenários rápido). */
async function seed(page, store, recs) {
  await page.evaluate(async ([store, recs]) => {
    const db = await new Promise((res, rej) => { const r = indexedDB.open('controle-financeiro'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    await new Promise((res, rej) => { const tx = db.transaction(store, 'readwrite'); recs.forEach(x => tx.objectStore(store).put(x)); tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
    db.close();
  }, [store, recs]);
}
const visible = loc => loc.first().waitFor({ timeout: 4000 }).then(() => true, () => false);
const noHScroll = page => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);

async function newPage(width, theme) {
  const ctx = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 900 }, deviceScaleFactor: 2, colorScheme: theme, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(String(e)));
  page.on('dialog', d => { errors.push(`diálogo nativo: ${d.type()}`); d.dismiss(); });
  await page.addInitScript(() => {
    window.__nativeDialogs = 0;
    for (const k of ['alert', 'confirm', 'prompt']) window[k] = () => { window.__nativeDialogs++; return false; };
  });
  return { ctx, page, errors };
}

const today = new Date().toLocaleDateString('sv-SE');
const mkTx = (i, extra = {}) => ({
  id: `tx_E2E${String(i).padStart(5, '0')}`, account_id: 'acc_E2ECC001', posted_date: today, description: `Compra ${String(i).padStart(2, '0')}`,
  amount_minor: -(1000 + i * 100), currency: 'BRL', status: 'posted', category_id: 'cat_sys_aliment', owner_user_id: 'usr_E2E00001', ...extra,
});
const ACCS = [
  { id: 'acc_E2ECC001', name: 'Itaú CC', type: 'checking', owner_user_id: 'usr_E2E00001' },
  { id: 'acc_E2ENU001', name: 'Nubank', type: 'checking', owner_user_id: 'usr_E2E00001' },
  { id: 'acc_E2ELATAM', name: 'Itaú Latam', type: 'credit_card', owner_user_id: 'usr_E2E00001', credit_card: { closing_day: 28, due_day: 6, settlement_account_id: 'acc_E2ECC001' } },
];

try {
  // ---------- 1. fluxo principal no celular (390 px) ----------
  {
    const { ctx, page, errors } = await newPage(390, 'light');
    await page.goto(URL_);
    await page.getByRole('tab', { name: /Painel/ }).waitFor();
    ok(await visible(page.locator('[data-testid=period-range]')), 'período mostra o intervalo real');

    // cadastrar conta pela tela
    await page.getByRole('tab', { name: /Contas/ }).click();
    await page.getByRole('button', { name: '+ Conta' }).click();
    await page.getByRole('dialog').getByLabel('Nome', { exact: true }).fill('Conta E2E');
    await page.getByRole('dialog').getByRole('button', { name: 'Salvar' }).click();
    ok(await visible(page.getByTestId('acc-list').getByText('Conta E2E')), 'conta criada');

    // cadastrar categoria
    await page.getByRole('tab', { name: /Categorias/ }).click();
    await page.getByRole('button', { name: '+ Categoria' }).click();
    await page.getByRole('dialog').getByLabel('Nome', { exact: true }).fill('Pets');
    await page.getByRole('dialog').getByRole('button', { name: 'Salvar' }).click();
    ok(await visible(page.getByTestId('cat-list').getByText('Pets')), 'categoria criada');

    // lançar pelo modal
    await page.getByRole('tab', { name: /Painel/ }).click();
    await page.getByRole('button', { name: '+ Lançamento' }).click();
    await page.getByRole('dialog').getByLabel('Valor (R$)').fill('123,45');
    await page.getByRole('dialog').getByLabel('Descrição', { exact: true }).fill('Ração');
    await page.getByRole('dialog').getByLabel('Categoria', { exact: true }).selectOption({ label: 'Pets' });
    await page.getByRole('dialog').getByRole('button', { name: 'Salvar' }).click();
    ok(await visible(page.getByTestId('tx-table').getByText('Ração')), 'lançamento manual aparece na tabela');
    ok((await page.getByTestId('kpi-expense').innerText()).includes('123,45'), 'KPI de despesas soma o lançamento');

    // validação inline sem diálogo nativo
    await page.getByRole('button', { name: '+ Lançamento' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Salvar' }).click();
    ok(await visible(page.getByText('Informe a descrição.')), 'erro de validação aparece no formulário');
    await page.keyboard.press('Escape');
    ok(await page.getByRole('dialog').count() === 0, 'Esc fecha o modal');

    for (const tab of ['Painel', 'Categorias', 'Contas', 'Períodos', 'Exportar', 'Planejamento']) {
      await page.getByRole('tab', { name: new RegExp(tab) }).click();
      ok(await noHScroll(page), `390 px sem rolagem horizontal: ${tab}`);
    }
    await page.getByRole('tab', { name: /Painel/ }).click();
    await page.evaluate(() => scrollTo(0, 0));
    await page.screenshot({ path: path.join(SHOTS, 'painel-390-claro.png'), fullPage: true });
    await page.getByTestId('theme-toggle').click();
    ok(await page.evaluate(() => document.documentElement.dataset.theme) === 'dark', 'alternar tema muda para escuro');
    await page.waitForTimeout(300);
    await page.evaluate(() => scrollTo(0, 0));
    await page.screenshot({ path: path.join(SHOTS, 'painel-390-escuro.png'), fullPage: true });

    // tema escolhido vale já na primeira pintura (sem piscar)
    await page.reload({ waitUntil: 'commit' });
    const early = await page.evaluate(() => document.documentElement.dataset.theme);
    ok(early === 'dark', 'tema escuro aplicado antes do app carregar (sem piscar)');

    ok(errors.length === 0, `sem erros no console (${errors.join(' | ')})`);
    ok(await page.evaluate(() => window.__nativeDialogs) === 0, 'nenhum alert/confirm/prompt');
    await ctx.close();
  }

  // ---------- 2. casos de ouro 7 e 10, no desktop (1280 px) ----------
  {
    const { ctx, page, errors } = await newPage(1280, 'light');
    await page.goto(URL_);
    await page.getByRole('tab', { name: /Painel/ }).waitFor();
    await seed(page, 'accounts', ACCS);
    await seed(page, 'transactions', Array.from({ length: 12 }, (_, i) => mkTx(i + 1)));
    await page.reload();
    await page.getByTestId('tx-table').waitFor();
    const rows = page.locator('[data-testid=tx-table] tbody tr');
    ok(await rows.count() === 12, '12 lançamentos semeados aparecem');

    // caso de ouro 7: editar categoria de duas linhas seguidas e recarregar
    await page.getByRole('button', { name: /^Ordenar por Descrição/ }).click();   // desc → Compra 12, 11, …
    await page.getByRole('button', { name: /^Ordenar por Descrição/ }).click();   // asc → Compra 01, 02, …
    const r1 = rows.nth(0), r2 = rows.nth(1);
    const id1 = await r1.getAttribute('data-id'), id2 = await r2.getAttribute('data-id');
    await r1.getByLabel(/^Categoria:/).selectOption({ label: 'Casa' });
    await r2.getByLabel(/^Categoria:/).selectOption({ label: 'Lazer' });
    await page.locator(`tr[data-id="${id1}"]`).getByLabel(/^Subcategoria:/).selectOption({ label: 'Luz' });
    await page.reload();
    await page.getByTestId('tx-table').waitFor();
    const catOf = id => page.locator(`tr[data-id="${id}"]`).getByLabel(/^Categoria:/).evaluate(s => s.selectedOptions[0].text);
    const subOf = id => page.locator(`tr[data-id="${id}"]`).getByLabel(/^Subcategoria:/).evaluate(s => s.selectedOptions[0].text);
    ok(await catOf(id1) === 'Casa' && await subOf(id1) === 'Luz', 'caso 7: 1ª linha ficou Casa › Luz depois de recarregar');
    ok(await catOf(id2) === 'Lazer', 'caso 7: 2ª linha ficou Lazer (edição não vazou para a vizinha)');
    ok(await page.locator(`tr[data-id="${id1}"] .tag.shared`).count() === 1, 'Casa é despesa comum pela regra da categoria');

    // caso de ouro 10: mover 5, excluir 3, marcar 4
    const pick = async ids => { for (const id of ids) await page.locator(`tr[data-id="${id}"] td.sel input`).check(); };
    const ids = await rows.evaluateAll(trs => trs.map(tr => tr.dataset.id));
    await pick(ids.slice(0, 5));
    const bar = page.getByTestId('bulk-bar');
    ok((await bar.innerText()).includes('5 selecionados'), 'barra de lote mostra 5 selecionados');
    await bar.getByLabel('Mover para conta…').selectOption({ label: 'Nubank' });
    await bar.getByRole('button', { name: 'Mover', exact: true }).click();
    await page.getByText('5 lançamentos movidos.').waitFor();
    await pick(ids.slice(5, 8));
    await bar.getByRole('button', { name: 'Excluir' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Excluir' }).click();
    await page.getByText('3 lançamentos excluídos.').waitFor();
    await pick(ids.slice(8, 12));
    await bar.getByRole('button', { name: 'Marcar como comum' }).click();
    await page.getByText('4 lançamentos marcados como despesa comum.').waitFor();
    await page.reload();
    await page.getByTestId('tx-table').waitFor();
    const state = await page.evaluate(async () => {
      const db = await new Promise(r => { const q = indexedDB.open('controle-financeiro'); q.onsuccess = () => r(q.result); });
      const all = await new Promise(r => { const q = db.transaction('transactions').objectStore('transactions').getAll(); q.onsuccess = () => r(q.result); });
      return all;
    });
    const byId = new Map(state.map(t => [t.id, t]));
    ok(ids.slice(0, 5).every(id => byId.get(id).account_id === 'acc_E2ENU001'), 'caso 10: 5 movidos para Nubank');
    ok(ids.slice(5, 8).every(id => byId.get(id).deleted_at), 'caso 10: 3 com exclusão lógica');
    ok(ids.slice(8, 12).every(id => byId.get(id).shared?.is_shared === true && byId.get(id).shared?.source === 'manual'), 'caso 10: 4 marcados como comum (manual)');
    ok(ids.slice(5, 8).every(id => byId.get(id).account_id === 'acc_E2ECC001') && ids.slice(0, 5).every(id => !byId.get(id).shared), 'caso 10: nada vazou entre as ações');
    ok(await rows.count() === 9, 'tabela mostra 9 depois da exclusão');

    // Desfazer
    await pick(ids.slice(0, 1));
    await bar.getByRole('button', { name: 'Excluir' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Excluir' }).click();
    await page.getByRole('button', { name: 'Desfazer' }).click();
    await page.waitForTimeout(200);
    ok(await rows.count() === 9, 'Desfazer devolve o lançamento excluído');

    await page.evaluate(() => scrollTo(0, 0));
    await page.screenshot({ path: path.join(SHOTS, 'painel-1280-claro.png'), fullPage: true });
    await page.getByTestId('theme-toggle').click();
    await page.waitForTimeout(300);
    await page.evaluate(() => scrollTo(0, 0));
    await page.screenshot({ path: path.join(SHOTS, 'painel-1280-escuro.png'), fullPage: true });
    for (const [tab, file] of [['Categorias', 'categorias'], ['Contas', 'contas'], ['Períodos', 'periodos'], ['Exportar', 'exportar']]) {
      await page.getByRole('tab', { name: new RegExp(tab) }).click();
      await page.evaluate(() => scrollTo(0, 0));
    await page.screenshot({ path: path.join(SHOTS, `${file}-1280-escuro.png`), fullPage: true });
    }
    ok(await noHScroll(page), '1280 px sem rolagem horizontal');

    // offline na segunda abertura (service worker)
    await page.getByRole('tab', { name: /Painel/ }).click();
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await ctx.setOffline(true);
    await page.reload();
    ok(await visible(page.getByTestId('tx-table')), 'abre offline na segunda vez, com os dados');
    await ctx.setOffline(false);

    ok(errors.length === 0, `sem erros no console (${errors.join(' | ')})`);
    ok(await page.evaluate(() => window.__nativeDialogs) === 0, 'nenhum alert/confirm/prompt');
    await ctx.close();
  }

  // ---------- 3. telas no celular, escuro ----------
  {
    const { ctx, page } = await newPage(390, 'dark');
    await page.goto(URL_);
    await page.getByRole('tab', { name: /Painel/ }).waitFor();
    await seed(page, 'accounts', ACCS);
    await seed(page, 'transactions', [
      ...Array.from({ length: 6 }, (_, i) => mkTx(i + 1)),
      mkTx(20, { description: 'Salário', amount_minor: 1500000, category_id: 'cat_sys_receita', subcategory_id: 'cat_sys_receita_salario' }),
      mkTx(21, { description: 'Aporte PGBL', amount_minor: -200000, category_id: 'cat_sys_invest', subcategory_id: 'cat_sys_invest_pgbl' }),
      mkTx(22, { description: 'Escola', amount_minor: -250000, category_id: 'cat_sys_educacao', status: 'planned' }),
    ]);
    await page.reload();
    await page.getByTestId('tx-table').waitFor();
    ok(early(await page.evaluate(() => document.documentElement.dataset.theme)), 'tema do sistema (escuro) respeitado na 1ª vez');
    await page.evaluate(() => scrollTo(0, 0));
    await page.screenshot({ path: path.join(SHOTS, 'painel-390-escuro-dados.png'), fullPage: true });
    await page.locator('tbody tr').first().locator('td.sel input').check();
    await page.evaluate(() => scrollTo(0, 0));
    await page.screenshot({ path: path.join(SHOTS, 'lote-390-escuro.png') });
    await ctx.close();
  }
} finally {
  await browser.close();
  server.kill();
}

function early(th) { return th === 'dark'; }
console.log(failures ? `\n${failures} falha(s)` : '\nE2E ok');
process.exit(failures ? 1 : 0);
