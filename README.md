# Controle Financeiro v2

PWA pessoal e da casa (pt-BR) para iPhone, iPad e Windows. Local-first: os dados ficam no IndexedDB do aparelho e o app funciona 100% sem login e sem internet. Esta é a entrega das **fases 0 (fundação) e 1 (núcleo)**.

## Comandos
| Comando | O que faz |
|---|---|
| `npm install` | instala as dependências |
| `npm run dev` | servidor de desenvolvimento (sem service worker) |
| `npm run build` | checa tipos e gera `dist/` (PWA com pré-cache completo) |
| `npm test` | testes de unidade (Vitest): regras de domínio, casos de ouro 1, 2, 5, 7, 8, 9, 10, 11 e 13, repositório |
| `npm run lint` | TypeScript estrito + ESLint (proíbe `alert`/`confirm`/`prompt`) |
| `npm run e2e` | Playwright no build: 390 e 1280 px, claro e escuro, casos 7 e 10, offline, tema sem piscar; capturas em `tests/e2e/shots/` |
| `npm run e2e:sync` / `e2e:import` / `e2e:plan` / `e2e:common` / `e2e:lock` | Playwright: sincronização (OneDrive simulado), importação e Conciliação, Planejamento e Comparativo, Despesas comuns, senha do app |
| `npm run seed:perf` | 10.000 lançamentos; mede a abertura do Painel (meta < 2 s) |

Para publicar numa subpasta (ex.: GitHub Pages): `BASE_PATH=/controle/ npm run build`. Precisa de HTTPS para o service worker.

## Estrutura
- `src/domain/`: regras puras, com o número da regra do prompt no comentário: períodos (6.1), fluxos (6.2), categorias e despesa comum (6.7), lançamentos e lote, painel, importação (6.3, 6.4), faturas e Conciliação (6.4, 6.5), orçamento (6.6) e Comparativo (6.5.1).
- `src/storage/`: repositório IndexedDB (valida com o schema v1.1 antes de gravar, faz 3 tentativas com espera crescente) e backup/restauração.
- `src/ui/`: Preact + signals. `state.ts`, componentes (Modal, Confirm, Toast) e telas.
- `src/i18n/pt-BR.ts`: todos os textos da interface.
- Reservados para as próximas fases: `src/import`, `src/sync`, `src/ai`, e `tools/ia-proxy.mjs` (fase 7).

## Senha do app
Na aba Exportar, "Senha do app": com senha, o app abre travado; Face ID ou Touch ID é opcional; trava sozinho depois de um tempo em segundo plano. A senha fica só no aparelho (guardada como hash PBKDF2) e não cifra os dados: quem cifra é o aparelho bloqueado. Se esquecer a senha, "Esqueci a senha" apaga os dados do aparelho, e eles voltam pelo OneDrive ou por backup.

## Sincronização entre aparelhos (OneDrive)
O app sincroniza os SEUS aparelhos pela pasta do app no seu OneDrive (Aplicativos/Controle Financeiro), com login da conta Microsoft. Para ligar, registre o app uma vez na Microsoft:
1. Em https://portal.azure.com, abra **Registros de aplicativo** e clique em **Novo registro**.
2. Nome: `Controle Financeiro`. Tipos de conta: **Somente contas pessoais da Microsoft**.
3. URI de redirecionamento: plataforma **SPA**, `https://dwolkt.github.io/controle-financeiro/`. Depois, em Autenticação, adicione também `http://localhost:5173/` para desenvolvimento.
4. Em **Permissões de API**, escolha Microsoft Graph → Delegadas e adicione `Files.ReadWrite.AppFolder` e `User.Read`.
5. Copie o **ID do aplicativo (cliente)**. No GitHub, abra **Settings → Secrets and variables → Actions → Variables** e crie a variável `MSAL_CLIENT_ID` com esse valor. Esse ID não é segredo.
6. Rode a publicação de novo (Actions → Publicar no GitHub Pages → Run workflow).

Sem `MSAL_CLIENT_ID`, o app funciona só local, como antes. Em desenvolvimento: `VITE_MSAL_CLIENT_ID=<id> npm run dev`.

## Publicação e iPhone
Cada push na `main` publica o app no GitHub Pages (`.github/workflows/pages.yml`: lint, testes e build com `BASE_PATH=/<repositório>/`). Na primeira vez, ative em **Settings → Pages → Source: GitHub Actions**.

No iPhone e no iPad:
1. Abra `https://<usuário>.github.io/<repositório>/` no **Safari**.
2. Toque em Compartilhar e depois em **Adicionar à Tela de Início**.
3. Use sempre o ícone: os dados do ícone e os do Safari ficam separados.
4. Faça backup na aba Exportar de vez em quando, até a sincronização da fase 6.

No Windows (Edge ou Chrome), use o mesmo endereço e "Instalar app". Os dados ficam por aparelho e **por endereço**: não troque o nome do repositório depois de começar a usar.

Para testar a publicação localmente: `BASE_PATH=/controle-financeiro/ npm run build && E2E_BASE=/controle-financeiro/ npm run e2e`.
