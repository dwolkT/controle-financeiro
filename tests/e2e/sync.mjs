// E2E da sincronização: dois aparelhos (desktop 1280 px e iPhone 390 px) com um OneDrive simulado
// (Microsoft Graph interceptado). Usa um build de teste com login falso (VITE_E2E_FAKE_AUTH),
// que nunca vai para o build publicado.
// Uso: npm run e2e:sync
import { spawn, execFileSync } from 'node:child_process';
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
const PORT = 4320, URL_ = `http://localhost:${PORT}${BASE}`;
const vite = path.join(root, 'node_modules/vite/bin/vite.js');

execFileSync(process.execPath, [vite, 'build', '--outDir', 'dist-e2e', '--emptyOutDir', '--logLevel', 'warn'], {
  cwd: root, stdio: 'inherit', env: { ...process.env, BASE_PATH: BASE, VITE_MSAL_CLIENT_ID: 'e2e', VITE_E2E_FAKE_AUTH: '1' },
});
const server = spawn(process.execPath, [vite, 'preview', '--outDir', 'dist-e2e', '--base', BASE, '--port', String(PORT), '--strictPort'], { cwd: root, stdio: 'pipe' });
process.on('exit', () => server.kill());
await new Promise((res, rej) => { server.stdout.on('data', d => String(d).includes(String(PORT)) && res()); setTimeout(() => rej(new Error('preview não subiu')), 20000); });

let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? '✓' : '✗'} ${msg}`); if (!cond) failures++; };

// ---------- OneDrive simulado (pasta do app) ----------
// um OneDrive por conta (pelo token do login falso): caminho → { body, etag }
const drives = new Map();
const driveOf = who => { if (!drives.has(who)) drives.set(who, new Map()); return drives.get(who); };
const files = driveOf('e2e0000001');
let seq = 0;
const ROOT = '/v1.0/me/drive/special/approot';
async function graph(route) {
  const req = route.request();
  const u = new URL(req.url());
  const who = (req.headers().authorization ?? '').replace('Bearer token-de-teste-', '') || u.searchParams.get('who');
  const files = driveOf(who);
  const json = (status, body, headers = {}) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', ...headers }, body: JSON.stringify(body) });
  if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
  if (u.pathname.startsWith('/__dl/')) {
    const f = files.get(decodeURIComponent(u.pathname.slice(6)));
    return f ? route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: f.body }) : json(404, {});
  }
  const rest = decodeURIComponent(u.pathname.slice(ROOT.length));
  const list = dir => {
    const pre = dir ? `${dir}/` : '';
    const value = [...files].filter(([k]) => k.startsWith(pre) && !k.slice(pre.length).includes('/')).map(([k, v]) => ({ name: k.slice(pre.length), eTag: v.etag, file: {} }));
    return json(200, { value });
  };
  let m;
  if (rest === '') return json(200, { name: 'Controle Financeiro', webUrl: 'https://onedrive.live.com/?id=teste', parentReference: { path: '/drive/root:/Aplicativos' } });
  if (rest === '/children') return list('');
  if ((m = rest.match(/^:\/(.+):\/children$/))) return list(m[1]);
  if ((m = rest.match(/^:\/(.+):\/content$/)) && req.method() === 'PUT') {
    const cur = files.get(m[1]);
    const ifMatch = req.headers()['if-match'];
    if (ifMatch ? cur?.etag !== ifMatch : (cur && u.searchParams.get('@microsoft.graph.conflictBehavior') === 'fail')) return json(412, { error: { code: 'preconditionFailed' } });
    const etag = `"e${++seq}"`;
    files.set(m[1], { body: req.postData(), etag });
    return json(201, { eTag: etag });
  }
  if ((m = rest.match(/^:\/(.+)$/))) {
    const f = files.get(m[1]);
    return f ? json(200, { eTag: f.etag, '@microsoft.graph.downloadUrl': `https://graph.microsoft.com/__dl/${encodeURIComponent(m[1])}?who=${who}` }) : json(404, { error: { code: 'itemNotFound' } });
  }
  return json(400, { error: { message: `rota não simulada: ${rest}` } });
}
const remoteCats = () => { const f = files.get('categories.json'); return f ? JSON.parse(f.body).categories.map(c => c.name) : []; };

const browser = await chromium.launch();
async function device(width) {
  const ctx = await browser.newContext({ viewport: { width, height: 860 }, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', deviceScaleFactor: 2 });
  await ctx.route('https://graph.microsoft.com/**', graph);
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(URL_);
  await page.getByRole('tab', { name: /Painel/ }).waitFor();
  return { ctx, page, errors };
}
async function signIn(page) {
  await page.getByRole('tab', { name: /Exportar/ }).click();
  await page.getByTestId('sync-card').getByRole('button', { name: 'Entrar com a conta Microsoft' }).click();
  await page.getByTestId('sync-card').getByText(/Conectado como/).waitFor();
  await waitSynced(page);
}
const waitSynced = page => page.waitForFunction(() => {
  const b = document.querySelector('[data-testid=sync-status]');
  return b && b.classList.contains('idle') && !b.querySelector('.badge');
}, null, { timeout: 15000 });
/** Depois de uma edição: o envio automático roda 3 s depois de salvar. */
const settle = async page => { await page.waitForTimeout(3600); await waitSynced(page); };
async function addCategory(page, name) {
  await page.getByRole('tab', { name: /Categorias/ }).click();
  await page.getByRole('button', { name: '+ Categoria' }).click();
  await page.getByRole('dialog').getByLabel('Nome', { exact: true }).fill(name);
  await page.getByRole('dialog').getByRole('button', { name: 'Salvar' }).click();
  await page.getByTestId('cat-list').getByText(name, { exact: true }).waitFor();
}
const hasCat = (page, name) => page.getByTestId('cat-list').getByText(name, { exact: true }).waitFor({ timeout: 15000 }).then(() => true, () => false);

try {
  const desk = await device(1280);
  const phone = await device(390);

  ok(await desk.page.getByTestId('sync-status').isVisible(), 'indicador de sincronização aparece (não conectado)');
  await signIn(desk.page);
  ok(remoteCats().length > 0, 'desktop: primeiro login envia as categorias para o OneDrive');

  await addCategory(desk.page, 'Pets');
  await settle(desk.page);
  ok(remoteCats().includes('Pets'), 'desktop: categoria nova chega ao OneDrive sozinha (3 s depois de salvar)');

  await signIn(phone.page);
  await phone.page.getByRole('tab', { name: /Categorias/ }).click();
  ok(await hasCat(phone.page, 'Pets'), 'iPhone: categoria criada no desktop aparece depois de entrar');
  ok(remoteCats().filter(n => n === 'Casa').length === 1, 'categorias padrão não duplicam');

  // sem internet no iPhone: fica pendente e vai quando volta
  await phone.ctx.setOffline(true);
  await addCategory(phone.page, 'Viagem');
  await phone.page.waitForFunction(() => document.querySelector('[data-testid=sync-status] .badge'), null, { timeout: 5000 }).catch(() => {});
  ok(await phone.page.locator('[data-testid=sync-status] .badge').count() === 1, 'iPhone sem internet: mostra alteração pendente');
  ok(!remoteCats().includes('Viagem'), 'iPhone sem internet: nada enviado');
  await phone.page.screenshot({ path: path.join(SHOTS, 'sync-390-pendente.png') });
  await phone.ctx.setOffline(false);
  await waitSynced(phone.page);
  ok(remoteCats().includes('Viagem'), 'iPhone: ao voltar a internet, envia sozinho');

  // desktop recebe ao voltar para o app / tocar no indicador
  await desk.page.getByTestId('sync-status').click();
  await desk.page.getByRole('tab', { name: /Categorias/ }).click();
  ok(await hasCat(desk.page, 'Viagem'), 'desktop: recebe a categoria criada no iPhone');

  // lançamento: criado no desktop, editado no iPhone, volta ao desktop
  await desk.page.getByRole('tab', { name: /Contas/ }).click();
  await desk.page.getByRole('button', { name: '+ Conta' }).click();
  await desk.page.getByRole('dialog').getByLabel('Nome', { exact: true }).fill('Itaú CC');
  await desk.page.getByRole('dialog').getByRole('button', { name: 'Salvar' }).click();
  await desk.page.getByRole('tab', { name: /Painel/ }).click();
  await desk.page.getByRole('button', { name: '+ Lançamento' }).click();
  await desk.page.getByRole('dialog').getByLabel('Valor (R$)').fill('50,00');
  await desk.page.getByRole('dialog').getByLabel('Descrição', { exact: true }).fill('Padaria');
  await desk.page.getByRole('dialog').getByRole('button', { name: 'Salvar' }).click();
  await settle(desk.page);
  await phone.page.getByTestId('sync-status').click();
  await waitSynced(phone.page);
  await phone.page.getByRole('tab', { name: /Painel/ }).click();
  const row = phone.page.locator('[data-testid=tx-table] tbody tr', { hasText: 'Padaria' });
  ok(await row.waitFor({ timeout: 10000 }).then(() => true, () => false), 'iPhone: lançamento feito no desktop aparece');
  await row.getByLabel(/^Categoria:/).selectOption({ label: 'Pets' });
  await settle(phone.page);
  await desk.page.getByTestId('sync-status').click();
  await waitSynced(desk.page);
  const cat = await desk.page.locator('[data-testid=tx-table] tbody tr', { hasText: 'Padaria' }).getByLabel(/^Categoria:/).evaluate(s => s.selectedOptions[0].text);
  ok(cat === 'Pets', 'desktop: edição feita no iPhone chega de volta');
  ok([...files.keys()].some(k => /^transactions\/\d{4}-\d{2}\.json$/.test(k)), 'lançamentos gravados por mês em transactions/AAAA-MM.json');

  await desk.page.getByRole('tab', { name: /Exportar/ }).click();
  const folder = desk.page.getByTestId('sync-folder');
  ok(await folder.waitFor({ timeout: 5000 }).then(() => true, () => false) && (await folder.innerText()).includes('Aplicativos › Controle Financeiro'), 'Exportar mostra o caminho real da pasta no OneDrive');
  ok(await folder.getByRole('link', { name: /Abrir pasta no OneDrive/ }).getAttribute('href') === 'https://onedrive.live.com/?id=teste', 'link "Abrir pasta no OneDrive" aponta para a pasta');
  await desk.page.screenshot({ path: path.join(SHOTS, 'sync-1280-exportar.png') });
  // trava de conta: outra pessoa entra no iPhone que tem os dados da primeira
  const before = files.size;
  const remoteBefore = JSON.stringify([...files]);
  await phone.page.getByRole('tab', { name: /Exportar/ }).click();
  await phone.page.getByTestId('sync-card').getByRole('button', { name: 'Sair' }).click();
  await phone.page.getByTestId('sync-card').getByRole('button', { name: 'Entrar com a conta Microsoft' }).waitFor();
  await phone.page.evaluate(() => localStorage.setItem('cf.e2e.next', 'renato0001'));
  await phone.page.getByTestId('sync-card').getByRole('button', { name: 'Entrar com a conta Microsoft' }).click();
  const lock = phone.page.getByRole('alertdialog', { name: 'Este aparelho é de outra conta' });
  ok(await lock.waitFor({ timeout: 8000 }).then(() => true, () => false), 'outra conta no mesmo aparelho: aparece o aviso de trava');
  ok((await lock.innerText()).includes('e2e0000001@teste') && (await lock.innerText()).includes('renato0001@teste'), 'aviso diz de quem são os dados e quem está entrando');
  await phone.page.screenshot({ path: path.join(SHOTS, 'sync-390-trava.png') });
  await phone.page.waitForTimeout(3600);
  ok(files.size === before && JSON.stringify([...files]) === remoteBefore, 'trava: nada foi enviado');
  await lock.getByRole('button', { name: 'Limpar e entrar' }).click();
  await phone.page.getByRole('alertdialog', { name: 'Limpar e entrar' }).getByRole('button', { name: 'Limpar e entrar' }).click();
  await lock.waitFor({ state: 'hidden', timeout: 8000 });
  await waitSynced(phone.page);
  await phone.page.getByRole('tab', { name: /Painel/ }).click();
  ok(driveOf('renato0001').has('categories.json') && ![...driveOf('renato0001').keys()].some(k => k.startsWith('transactions/')), 'nova conta: OneDrive dela recebe só o padrão, sem os lançamentos da outra pessoa');
  ok(await phone.page.locator('[data-testid=tx-table] tbody tr', { hasText: 'Padaria' }).count() === 0, 'depois de limpar: os lançamentos da outra pessoa saíram do aparelho');
  ok(await phone.page.getByTestId('sync-status').getAttribute('class').then(c => c.includes('idle')), 'depois de limpar: a nova conta sincroniza normalmente');

  for (const [n, d] of [['desktop', desk], ['iPhone', phone]]) ok(d.errors.length === 0, `${n}: sem erros no console (${d.errors.join(' | ')})`);
} finally {
  await browser.close();
  server.kill();
}
console.log(failures ? `\n${failures} falha(s)` : '\nE2E sincronização ok');
process.exit(failures ? 1 : 0);
