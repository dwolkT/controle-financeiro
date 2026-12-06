// Desempenho: 10.000 lançamentos espalhados em 24 meses; mede a abertura do Painel e a troca de período.
// Uso: npm run build && npm run seed:perf   (meta: Painel < 2 s)
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PORT = 4319;
const server = spawn(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), 'preview', '--port', String(PORT), '--strictPort'], { cwd: root, stdio: 'pipe' });
process.on('exit', () => server.kill());
await new Promise((res, rej) => { server.stdout.on('data', d => String(d).includes(String(PORT)) && res()); setTimeout(() => rej(new Error('preview não subiu')), 20000); });

const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
await page.goto(`http://localhost:${PORT}/`);
await page.getByRole('tab', { name: /Painel/ }).waitFor();
await page.evaluate(async () => {
  const cats = ['cat_sys_aliment', 'cat_sys_casa', 'cat_sys_lazer', 'cat_sys_transporte', 'cat_sys_saude', 'cat_sys_receita'];
  const accs = [{ id: 'acc_PERF0001', name: 'Conta', type: 'checking', owner_user_id: 'usr_PERF0001' }, { id: 'acc_PERF0002', name: 'Cartão', type: 'credit_card', owner_user_id: 'usr_PERF0001' }];
  const end = Date.now();
  const txs = Array.from({ length: 10000 }, (_, i) => ({
    id: `tx_PERF${String(i).padStart(6, '0')}`, account_id: accs[i % 2].id, owner_user_id: 'usr_PERF0001',
    posted_date: new Date(end - (i % 730) * 86400000).toISOString().slice(0, 10), description: `Lançamento ${i}`,
    amount_minor: i % 6 === 5 ? 500000 : -(500 + (i * 37) % 40000), status: 'posted', category_id: cats[i % 6],
  }));
  const db = await new Promise(r => { const q = indexedDB.open('controle-financeiro'); q.onsuccess = () => r(q.result); });
  await new Promise(r => { const tx = db.transaction(['transactions', 'accounts'], 'readwrite'); accs.forEach(a => tx.objectStore('accounts').put(a)); txs.forEach(t => tx.objectStore('transactions').put(t)); tx.oncomplete = r; });
  db.close();
});
const times = [];
for (let i = 0; i < 3; i++) {
  const t0 = Date.now();
  await page.reload();
  await page.locator('[data-testid=tx-table] tbody tr').first().waitFor();
  times.push(Date.now() - t0);
}
const t1 = Date.now();
await page.getByRole('button', { name: 'Período anterior' }).click();
await page.waitForFunction(() => document.querySelector('[data-testid=period-label]')?.textContent?.includes('ovembro'));
const switchMs = Date.now() - t1;
const rows = await page.locator('[data-testid=tx-table] tbody tr').count();
const best = Math.min(...times);
console.log(`Painel com 10.000 lançamentos: ${times.join(' / ')} ms (melhor ${best} ms); troca de período: ${switchMs} ms; linhas renderizadas: ${rows}`);
await browser.close();
process.exit(best < 2000 ? 0 : 1);
