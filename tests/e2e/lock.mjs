// E2E da senha do app: criar, travar, errar, esperar, bloqueio automático, Face ID (autenticador virtual), trocar, tirar e "Esqueci a senha".
// Uso: npm run build && npm run e2e:lock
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
const PORT = 4325, URL_ = `http://localhost:${PORT}${BASE}`;
const server = spawn(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), 'preview', '--base', BASE, '--port', String(PORT), '--strictPort'], { cwd: root, stdio: 'pipe' });
process.on('exit', () => server.kill());
await new Promise((res, rej) => { server.stdout.on('data', d => String(d).includes(String(PORT)) && res()); setTimeout(() => rej(new Error('preview não subiu')), 20000); });

let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? '✓' : '✗'} ${msg}`); if (!cond) failures++; };
const browser = await chromium.launch({ args: ['--lang=pt-BR'] });

const PW = 'casa 2026', PW2 = 'nova-senha';
const setVisibility = (page, state) => page.evaluate(s => {
  Object.defineProperty(document, 'visibilityState', { get: () => s, configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
}, state);

async function run(width, theme) {
  const tag = `${width}-${theme === 'dark' ? 'escuro' : 'claro'}`;
  const ctx = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 900 }, deviceScaleFactor: 2, colorScheme: theme, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(String(e)));
  // Face ID simulado: autenticador do aparelho com verificação do usuário
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });

  await page.goto(URL_);
  await page.getByRole('tab', { name: /Painel/ }).waitFor();
  const cur = await page.evaluate(() => document.documentElement.dataset.theme);
  if (cur !== theme) await page.getByTestId('theme-toggle').click();
  ok(await page.getByTestId('lock-screen').count() === 0, `${tag}: sem senha, o app abre direto`);

  // aviso sugerindo a senha (depois do aviso inicial)
  await page.getByRole('note').getByRole('button', { name: 'OK' }).click();
  await page.getByTestId('lock-banner').waitFor();
  await page.getByTestId('lock-banner').getByRole('button', { name: 'Criar senha' }).click();
  const card = page.getByTestId('lock-card');
  await card.waitFor();
  await card.getByLabel('Nova senha').fill('123');
  await card.getByLabel('Repita a senha').fill('123');
  await card.getByRole('button', { name: 'Criar senha' }).click();
  ok((await card.innerText()).includes('pelo menos 4'), `${tag}: senha curta recusada`);
  await card.getByLabel('Nova senha').fill(PW);
  await card.getByLabel('Repita a senha').fill('outra coisa');
  await card.getByRole('button', { name: 'Criar senha' }).click();
  ok((await card.innerText()).includes('não são iguais'), `${tag}: senhas diferentes recusadas`);
  await card.getByLabel('Repita a senha').fill(PW);
  await card.getByRole('button', { name: 'Criar senha' }).click();
  await page.getByTestId('lock-on').waitFor();
  ok(await page.getByTestId('lock-banner').count() === 0, `${tag}: senha criada, aviso some`);
  const stored = await page.evaluate(() => localStorage.getItem('cf.lock'));
  ok(stored && !stored.includes('2026') && JSON.parse(stored).iterations >= 210000, `${tag}: guarda só o hash (PBKDF2, 210 mil iterações), nunca a senha`);
  await page.screenshot({ path: path.join(SHOTS, `senha-config-${tag}.png`), fullPage: true });

  // travar agora: nada dos dados fica na página
  await page.getByTestId('lock-now').click();
  await page.getByTestId('lock-screen').waitFor();
  ok(await page.locator('[role=tablist], #painel').count() === 0, `${tag}: travado, nenhum conteúdo do app na página`);
  await page.screenshot({ path: path.join(SHOTS, `senha-tela-${tag}.png`) });
  const lock = page.getByTestId('lock-screen');
  await lock.getByLabel('Senha').fill('errada');
  await lock.getByRole('button', { name: 'Entrar' }).click();
  await lock.getByText(/Senha errada/).waitFor();
  ok((await lock.innerText()).includes('Mais 4 tentativas'), `${tag}: senha errada avisa quantas tentativas faltam`);
  await lock.getByLabel('Senha').fill(PW);
  await lock.getByRole('button', { name: 'Entrar' }).click();
  await page.getByRole('tab', { name: /Painel/ }).waitFor();
  ok(true, `${tag}: senha certa destrava`);

  // recarregar: abre travado
  await page.reload();
  await page.getByTestId('lock-screen').waitFor();
  ok(true, `${tag}: ao abrir de novo, o app pede a senha`);
  await page.getByLabel('Senha').fill(PW);
  await page.getByLabel('Senha').press('Enter');
  await page.getByRole('tab', { name: /Exportar/ }).click();

  // bloqueio automático "na hora": esconde ao sair da tela e trava
  await page.getByLabel(/Travar quando o app ficar/).selectOption('0');
  await setVisibility(page, 'hidden');
  ok(await page.evaluate(() => document.documentElement.classList.contains('veiled')), `${tag}: ao sair da tela, o conteúdo some na hora`);
  await setVisibility(page, 'visible');
  await page.getByTestId('lock-screen').waitFor();
  ok(!(await page.evaluate(() => document.documentElement.classList.contains('veiled'))), `${tag}: bloqueio "na hora": volta travado`);
  await page.getByLabel('Senha').fill(PW);
  await page.getByLabel('Senha').press('Enter');
  await page.getByRole('tab', { name: /Exportar/ }).click();
  await page.getByLabel(/Travar quando o app ficar/).selectOption('5');
  await setVisibility(page, 'hidden');
  await setVisibility(page, 'visible');
  ok(await page.getByTestId('lock-screen').count() === 0 && !(await page.evaluate(() => document.documentElement.classList.contains('veiled'))), `${tag}: bloqueio em 5 min: voltar logo não trava`);

  // Face ID
  await page.getByRole('button', { name: 'Destravar com Face ID ou Touch ID' }).click();
  await page.getByText('Face ID ou Touch ID ligado.').first().waitFor();
  await page.getByTestId('lock-now').click();
  await page.getByRole('button', { name: 'Usar Face ID ou Touch ID' }).click();
  await page.getByRole('tab', { name: /Painel/ }).waitFor();
  ok(true, `${tag}: destrava com Face ID ou Touch ID`);

  // trocar a senha
  await page.getByRole('tab', { name: /Exportar/ }).click();
  await page.getByRole('button', { name: 'Trocar senha' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('Senha atual').fill('errada');
  await dlg.getByLabel('Nova senha').fill(PW2);
  await dlg.getByLabel('Repita a senha').fill(PW2);
  await dlg.getByRole('button', { name: 'Trocar senha' }).click();
  await dlg.getByText('A senha atual não confere.').waitFor();
  ok(true, `${tag}: trocar exige a senha atual`);
  await dlg.getByLabel('Senha atual').fill(PW);
  await dlg.getByRole('button', { name: 'Trocar senha' }).click();
  await page.getByText('Senha trocada.').waitFor();
  await page.getByTestId('lock-now').click();
  await page.getByLabel('Senha').fill(PW);
  await page.getByLabel('Senha').press('Enter');
  await page.getByText(/Senha errada/).waitFor();
  await page.getByLabel('Senha').fill(PW2);
  await page.getByLabel('Senha').press('Enter');
  await page.getByRole('tab', { name: /Painel/ }).waitFor();
  ok(true, `${tag}: a senha nova vale e a antiga não`);

  // tirar a senha
  await page.getByRole('tab', { name: /Exportar/ }).click();
  await page.getByRole('button', { name: 'Tirar a senha' }).click();
  await page.getByRole('dialog').getByLabel('Senha atual').fill(PW2);
  await page.getByRole('dialog').getByRole('button', { name: 'Tirar a senha' }).click();
  await page.getByText('Senha retirada.').waitFor();
  ok(await page.getByTestId('lock-now').count() === 0 && !(await page.evaluate(() => localStorage.getItem('cf.lock'))), `${tag}: senha retirada`);
  await page.reload();
  await page.getByRole('tab', { name: /Painel/ }).waitFor();

  // espera crescente depois de 5 erros
  await page.getByRole('tab', { name: /Exportar/ }).click();
  await card.getByLabel('Nova senha').fill(PW);
  await card.getByLabel('Repita a senha').fill(PW);
  await card.getByRole('button', { name: 'Criar senha' }).click();
  await page.getByTestId('lock-on').waitFor();
  await page.getByTestId('lock-now').click();
  for (let i = 0; i < 5; i++) {
    await page.getByLabel('Senha').fill(`errada${i}`);
    await page.getByLabel('Senha').press('Enter');
    await page.waitForFunction(() => document.querySelector('[data-testid=lock-screen] [role=alert]'));
    if (i < 4) await page.waitForFunction(() => !document.querySelector('[data-testid=lock-screen] button[type=submit]')?.textContent?.includes('Conferindo'));
  }
  await page.getByText(/Muitas tentativas/).waitFor();
  ok(await page.getByLabel('Senha').isDisabled(), `${tag}: depois de 5 erros, espera de 30 s antes de tentar de novo`);
  await page.reload();
  await page.getByText(/Muitas tentativas/).waitFor();
  ok(true, `${tag}: recarregar não zera a espera`);

  // esqueci a senha: apaga os dados do aparelho e começa de novo
  await page.getByRole('button', { name: 'Esqueci a senha' }).click();
  await page.getByRole('alertdialog').or(page.getByRole('dialog')).getByRole('button', { name: 'Apagar e começar de novo' }).click();
  await page.getByRole('tab', { name: /Painel/ }).waitFor();
  ok(await page.getByTestId('lock-screen').count() === 0 && !(await page.evaluate(() => localStorage.getItem('cf.lock') || localStorage.getItem('cf.lock.fails'))), `${tag}: "Esqueci a senha" apaga e volta ao começo`);
  ok(await page.getByText('Os dados ficam neste aparelho.').count() === 1, `${tag}: dados do aparelho apagados (o aviso de primeira vez volta)`);
  ok(await page.evaluate(() => document.documentElement.dataset.theme) === theme, `${tag}: o tema escolhido continua`);

  ok(errors.length === 0, `${tag}: sem erros no console (${errors.join(' | ')})`);
  await ctx.close();
}

try {
  await run(390, 'light');
  await run(1280, 'dark');
} catch (e) { console.error(e); failures++; }
await browser.close();
console.log(failures ? `\n${failures} falha(s)` : '\nTudo certo.');
process.exit(failures ? 1 : 0);
