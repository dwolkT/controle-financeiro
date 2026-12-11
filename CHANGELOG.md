# Changelog

## 2.7.0 (dezembro de 2026): Senha do app
- **Senha para abrir o app** (aba Exportar, "Senha do app"): com senha, o app sempre abre travado e nada dos dados aparece antes de destravar.
  - Guarda só o resultado do PBKDF2-SHA256 (sal aleatório, 210 mil iterações), nunca a senha. A comparação é em tempo constante.
  - A senha vale só neste aparelho: fica fora do backup, da sincronização e do "Limpar todos os dados".
- **Face ID ou Touch ID** opcional (WebAuthn com o autenticador do próprio aparelho e verificação do usuário obrigatória).
- **Bloqueio automático** depois de um tempo em segundo plano: na hora, 1, 5 (padrão) ou 15 minutos. O conteúdo some assim que o app sai da tela, para não aparecer no alternador de apps.
- **Erros seguidos:** 5 tentativas livres, depois espera de 30 s dobrando a cada erro (até 15 min). Recarregar não zera a espera.
- Botão de cadeado na barra de cima para travar na hora; trocar e tirar a senha pedem a senha atual.
- **Esqueci a senha:** apaga os dados deste aparelho, a senha e o login da Microsoft guardado aqui. Os dados voltam pelo OneDrive (entrando de novo) ou por um backup.
- Aviso sugerindo criar a senha.
- Limite honesto: é uma trava de tela. Quem cifra os dados é o iPhone ou iPad bloqueado com código.
- Novo `npm run e2e:lock` (com Face ID simulado).

## 2.6.0 (dezembro de 2026): Despesas comuns e acerto de Pix (fase 5, parte 1)
- **Casa:** quem participa e a divisão padrão (50/50 ou outra). A outra pessoa pode ser cadastrada antes de mandar o arquivo; ao importar, o app pergunta se é a mesma pessoa e liga os dados a ela.
- **Arquivo da casa** (até a pasta compartilhada da fase 6):
  - "Exportar minhas despesas comuns" gera um arquivo só com os lançamentos comuns, como `household`, e as categorias que eles usam.
  - "Importar arquivo da outra pessoa" valida o arquivo pelo schema e guarda os dados separados dos seus. Eles não aparecem no Painel e entram só no plano da casa.
  - As categorias da outra pessoa são casadas com as suas por id, key ou nome; o que não casa vira "Outros", guardando o nome original.
- **Plano da casa por ano (6.7):**
  - Gerado pela média mensal dos últimos 6 períodos fechados das despesas comuns das duas pessoas, com reajuste geral opcional.
  - Quem paga direto vem sugerido pelo histórico (quem mais pagou o item) e pode ser trocado.
  - Edição do valor por item (não muda com o reajuste geral), itens manuais (ex.: "Escola - reajuste"), divisão própria por item (ex.: financiamento 70/30) e "Recalcular médias".
  - Em novembro e dezembro, a aba abre no plano do ano seguinte.
- **Acerto de Pix:** parte, quanto cada um paga direto e saldo; "Bruno faz Pix de R$ X para Ana por mês (R$ Y no ano)". Itens sem quem paga ficam fora do acerto e são sinalizados.
- O login com a conta Microsoft leva junto a casa e os planos quando o id da pessoa muda.
- O backup inclui a casa e os dados importados.
- **Correção:** espaçamentos e larguras fixas em várias telas eram ignorados desde o Preact 11 (números sem "px").
- Caso de ouro 11 nos testes e no novo `npm run e2e:common`.

## 2.5.0 (dezembro de 2026): Planejamento e Comparativo (fase 4)
- **Decisão 15.3:** ano sem orçamento fica "sem orçamento". O app não usa outro ano automaticamente; oferece o atalho "Repetir ano anterior".
- **Aba Planejamento (6.6):**
  - Orçamento por categoria e subcategoria, valor por mês, com a coluna do ano seguinte lado a lado.
  - Média realizada dos últimos 12 meses ao lado, como base.
  - Exceções por mês (ex.: escola mais cara em janeiro).
  - "Repetir" um ano no seguinte, com reajuste em %, registrando de onde veio. "Começar do zero" cria um orçamento vazio.
  - Totais planejados por mês e no ano: receitas, despesas, investimentos e saldo.
  - Edições rápidas em sequência não se sobrescrevem.
- **Painel:** planejado em cada KPI e, por categoria, planejado, diferença (valor e %) e alerta quando a despesa passa do planejado. Receita acima da meta aparece como bom sinal.
- **Aba Comparativo (6.5.1):**
  - Período selecionado contra o anterior segundo o calendário, com as datas reais dos dois no título.
  - Receitas, Despesas, Investimentos (líquido) e Saldo, cada categoria expansível em subcategorias.
  - Colunas: anterior, atual, planejado (do orçamento do ano do período) e variação.
- Caso de ouro 2 no Comparativo e Comparativo com Investimentos nos testes; novo `npm run e2e:plan` (celular claro e desktop escuro).

## 2.4.0 (dezembro de 2026): faturas de cartão e Conciliação (fase 3)
- **Faturas (6.4):**
  - Ao salvar a importação de uma fatura de cartão, o app cria a fatura (cartão, vencimento) ou soma a importação como mais uma parte. Nunca sobrescreve.
  - Os lançamentos da fatura ficam ligados a ela. As parcelas das próximas faturas (previsto) não entram.
  - Fatura importada antes desta versão: importe o arquivo de novo. Nada duplica, os lançamentos existentes são ligados e a fatura é criada.
  - Desfazer a importação também desfaz a fatura.
- **Aba Conciliação (6.5):**
  - Uma linha por fatura do período, pelo vencimento.
  - Total editável: editar marca "editado à mão"; "Usar o calculado" volta à soma das importações.
  - O pagamento é escolhido à mão entre os candidatos:
    - saídas em contas que não são cartão, com a subcategoria "Pagto Cartão de Crédito" ou com "Pagamento Efetuado" ou "Débito Automático" no texto;
    - o débito agendado (previsto) também vale;
    - um pagamento não fica em duas faturas;
    - ordem: valor igual (±R$ 1,00), depois a data mais perto do vencimento, depois o que cita o nome do cartão.
  - Mostra pago, diferença e estado: sem pagamento, conferida (diferença menor que R$ 1,00) ou divergente.
  - "+ Nova fatura" cria uma fatura à mão, para cartão sem arquivo. "Excluir fatura" tem Desfazer.
- Casos de ouro 5 e 9 nos testes; e2e da Conciliação em claro e escuro, celular e desktop.

## 2.3.0 (dezembro de 2026): fatura do cartão em PDF
- **PDF com duas colunas:** o leitor separa as colunas da página. Cada compra fica numa linha; antes, duas compras lado a lado viravam uma linha só.
- **Normalizador da fatura do Itaú em PDF:**
  - lê os lançamentos de cada cartão, a parcela colada na descrição ("SHOPEE *SHPSTECNOL02/03") e os créditos ("- 0,05");
  - lê do arquivo o vencimento, o total impresso e o final do cartão;
  - ignora o pagamento, os subtotais e o texto do banco.
- **Compras parceladas das próximas faturas** entram como previsto, na data do próximo vencimento e fora do total desta fatura. Quando a fatura seguinte é importada, o previsto é promovido, sem duplicar.
- **Datas sem ano** em fatura nunca passam do vencimento: "02/11" numa fatura de agosto/2026 é 02/11/2025.
- **Categoria do Itaú** (VESTUÁRIO, SAÚDE…) vira pista de categoria quando não há histórico nem palavra-chave.
- A mesma fatura importada em XLSX e depois em PDF (ou ao contrário) não duplica nada.
- Fixture anonimizada: `tests/fixtures/itau/fatura-cartao.pdf`, gerada por `tools/make-pdf-fixture.mjs` a partir de `fatura-cartao-pdf.txt`.

## 2.2.0 (dezembro de 2026): importação de extratos (fase 2) e trava de conta
- **Trava de conta por aparelho:**
  - O aparelho fica vinculado à conta Microsoft do primeiro login.
  - Se outra pessoa entrar nele, nada é sincronizado. O app oferece "Baixar backup", "Limpar e entrar" ou "Cancelar e sair".
- **"+ Novo extrato"** abre a importação. A ordem é sempre ler → normalizar → revisar → salvar.
- **Leitores:**
  - CSV e TXT, com separador detectado e leitura em UTF-8 ou Windows-1252;
  - XLSX, com leitor próprio e sem dependência;
  - PDF com texto, pelo pdf.js carregado sob demanda;
  - texto colado e arrastar e soltar.
- **Normalizadores:**
  - Itaú, extrato da conta corrente em TXT (`dd/mm/aaaa;descrição;valor`);
  - fatura em XLSX ou CSV com colunas Data / Lançamento / Parcelamento / Valor, lendo do arquivo o vencimento, o total impresso e o final do cartão;
  - texto livre, uma linha por lançamento ou em blocos.
- **Regras em código:**
  - 6.4.2: compra do cartão vira despesa.
  - 6.4.3: "Pagamento Efetuado" é ignorado.
  - 6.4.4: regra dos 40 dias, com "(orig. dd/mm/aaaa)".
  - 6.4.6: "(parcela 03/10)".
  - Total da fatura conferido com o impresso.
- **Duplicidade e previsto (6.3):**
  - Classifica cada linha em igual, parecido ou previsto correspondente.
  - A contagem é por linha: linhas idênticas legítimas não se fundem e reimportar dá zero novos.
  - Linhas futuras entram como previsto.
  - O previsto correspondente é promovido, mantendo o id.
  - Ao abrir o app, previstos antigos são limpos, com Desfazer.
- **Devolução pareada** (DEV PAG BOL + PAG BOLETO no mesmo dia): o par fica fora dos totais.
- **Categorização sem IA,** nesta ordem:
  - histórico ("como em …");
  - palavras-chave padrão (salário, rendimentos, IPTU, luz, pagamento de cartão, PGBL, farmácia, restaurante…);
  - apelidos da categoria;
  - Outros.
- **Revisão:**
  - marcado = importa;
  - tudo é editável e as linhas aparecem 200 por vez;
  - resumo ao salvar, com Desfazer.
- Nova subcategoria padrão: Casa › Financiamento imobiliário.

## 2.1.1 (dezembro de 2026)
- Exportar → Sincronização mostra o caminho real da pasta no OneDrive e o link "Abrir pasta no OneDrive".

## 2.1.0 (dezembro de 2026): sincronização entre os seus aparelhos (fase 6a, adiantada)
- **Login com a conta Microsoft:**
  - Sem senha guardada no app (OAuth com PKCE) e por redirecionamento, que funciona no app instalado no iPhone e no iPad.
  - Permissão mínima: só a pasta do próprio app no OneDrive (`Files.ReadWrite.AppFolder`), em OneDrive/Aplicativos/Controle Financeiro.
- **Arquivos no padrão v1.1:**
  - `categories.json`, `accounts.json`, `periods.json`, `investments.json`, `invoices.json`, `budgets.json`, `plans.json`;
  - `transactions/AAAA-MM.json`, um arquivo por mês civil.
  - Tudo é validado ao ler e ao gravar.
- **Mesclagem por registro:**
  - Vale a edição mais recente, e a exclusão chega aos outros aparelhos.
  - Gravação com eTag (`If-Match`): se outro aparelho gravou no meio, o app relê e mescla de novo, sem perder nada.
  - Um lançamento que muda de mês sai do arquivo antigo.
- **Quando sincroniza:**
  - ao abrir o app, ao voltar para ele, 3 s depois de cada alteração e quando a internet volta;
  - pelo indicador na barra superior ou por "Sincronizar agora".
  - Sem internet, mostra as alterações pendentes e envia depois.
  - Só os arquivos que mudaram são lidos e gravados.
- **Primeiro login num aparelho com dados:** junta o que existe no aparelho ao que está no OneDrive, sem apagar nada. O dono dos registros passa a ser a conta Microsoft.
- **Correção:** horários de edição com milissegundos, comparados como número. Uma edição no mesmo segundo do início da sincronização não se perde.
- **Testes:**
  - 9 de unidade da sincronização (dois aparelhos com o OneDrive em memória);
  - e2e com 14 verificações, com o Graph simulado e dois navegadores, desktop e iPhone, incluindo sem internet;
  - `npm run e2e:sync`.
- **Fica para a fase 5/6:** ler o que a outra pessoa compartilhar (`Files.Read.All`), as cópias da casa e o padrão v1.2.

## 2.0.0-fase1 (dezembro de 2026)

### Fase 0: Fundação
- Projeto Vite + TypeScript estrito + Preact/signals. Tokens de design da seção 9 (claro e escuro) e fontes locais (Bricolage Grotesque, Figtree, IBM Plex Mono).
- Tema:
  - Na primeira vez segue o sistema; depois guarda a escolha.
  - É aplicado por um script inline antes da primeira pintura, sem piscar.
  - O gráfico redesenha ao trocar o tema.
- Todos os textos em `src/i18n/pt-BR.ts`.
- Repositório IndexedDB:
  - Um store por tipo do schema v1.1.
  - Valida com o Ajv antes de gravar; registro inválido não entra.
  - Grava cada lote de forma atômica.
  - Faz 3 tentativas com espera crescente e, se falhar, mostra um aviso claro.
  - Exclusão lógica com `deleted_at`.
- PWA:
  - Pré-cache completo, com a versão do cache vinda do `package.json`.
  - Aviso "Nova versão instalada" com Recarregar.
  - Botão Instalar (Android e desktop) e instrução de instalação no iPhone e iPad.
  - Pede `navigator.storage.persist()` e avisa que os dados ficam no aparelho.
- Modal acessível (foco preso, Esc, volta o foco) e confirmação própria. Nenhum `alert`, `confirm` ou `prompt`; o ESLint bloqueia.
- Toast com Desfazer.
- **Backup e restauração em JSON** (antecipado da fase 8): todos os tipos e o perfil.
  - O backup inteiro é validado antes de apagar qualquer coisa.
  - Caso de ouro 13: backup → limpar → restaurar devolve o mesmo estado.

### Fase 1: Núcleo
- **Períodos:**
  - Regra do dia 27 do mês anterior e exceções que ajustam os períodos vizinhos (6.1.1, 6.1.2).
  - O período anterior é o do dia antes do início (6.1.3).
  - `period_override` (6.1.4).
  - O seletor mostra as datas reais e tem "Mês atual".
- **Fluxos:**
  - O tipo vem da categoria, nunca do sinal do valor.
  - Saldo = Receitas − Despesas − Investido líquido.
  - Transferências ficam à parte; "fora dos totais" sai de tudo; previstos são indicados.
- **Taxonomia padrão** com as decisões da seção 15:
  - resgate só em Investimentos;
  - nova categoria "Família";
  - Transferências só entre contas próprias e para pagamento de cartão;
  - só Casa e Educação são despesa comum;
  - Investimentos com PGBL, Renda Fixa, Renda Variável e Cripto.
- **Painel:**
  - KPIs com o Saldo em destaque.
  - "Por categoria" em três blocos, com subcategorias.
  - Tendência de 12 períodos, com a parte prevista tracejada.
  - Tabela de lançamentos:
    - busca, filtros (categoria, conta, só comuns) e ordenação;
    - categoria e subcategoria editáveis na linha;
    - marcações de previsto, despesa comum e fora dos totais;
    - mostra 200 por vez.
  - Seleção múltipla com mover de conta, excluir, marcar e desmarcar como comum, todas com Desfazer.
  - "Limpar todos os dados" com confirmação.
  - Lançamento manual: novo, editar e excluir.
- **Telas de cadastro:**
  - Categorias: tipo, regra de despesa comum e cor. Ao excluir, os lançamentos passam para "Outros", com Desfazer.
  - Contas: tipo, instituição, final do cartão, fechamento, vencimento, conta pagadora e inativa. Não exclui conta que tem lançamentos.
  - Períodos: regra, exceções e próximos períodos.
- Exportar: backup, restauração, nome e estado do armazenamento.
- Em telas estreitas a tabela vira lista de cartões, sem rolagem horizontal em 390 px.

### Verificação
- 25 testes de unidade.
- E2E com 33 verificações: 390 e 1280 px, claro e escuro, casos 7 e 10, Desfazer, offline na segunda abertura, tema sem piscar, sem erros no console e sem diálogos nativos.
- Desempenho com 10.000 lançamentos: Painel em cerca de 0,5 s; troca de período em cerca de 0,3 s.

### Ficou de fora (de propósito)
- **Fase 2:** importação de extratos (OFX, CSV e XLSX do Itaú), deduplicação e regras de categorização. "+ Novo extrato" só avisa.
- **Fase 5, parte 2:** visão somente leitura dos dados da outra pessoa (caso 12) e exportação CSV.
- **Fase 6:** sincronização com o OneDrive. Cada pessoa grava só na pasta do app no próprio OneDrive (`Files.ReadWrite.AppFolder`) e só lê o que a outra compartilhou (`Files.Read.All`). Junto vem o padrão v1.2.
- **Fase 7:** serviço de IA (`tools/ia-proxy.mjs` guardado).
- **Fase 8:** exportação CSV e importação de arquivo da outra pessoa.
- Investimentos (posições e movimentos): o schema e o backup já suportam; a tela vem depois.
- Previsto vencido com exclusão lógica e Desfazer por 7 dias (decisão 15.4): depende dos previstos gerados pelo Planejamento, fase 4.
