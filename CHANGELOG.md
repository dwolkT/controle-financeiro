# Changelog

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
- **Fase 3:** faturas de cartão e Conciliação.
- **Fase 4:** Planejamento (orçamento anual, "Repetir ano anterior") e Comparativo. A coluna "planejado" do Painel já está pronta.
- **Fase 5:** Despesas comuns (visão da casa, plano anual, acerto de Pix). A marcação "despesa comum" já funciona.
- **Fase 6:** sincronização com o OneDrive. Cada pessoa grava só na pasta do app no próprio OneDrive (`Files.ReadWrite.AppFolder`) e só lê o que a outra compartilhou (`Files.Read.All`). Junto vem o padrão v1.2.
- **Fase 7:** serviço de IA (`tools/ia-proxy.mjs` guardado).
- **Fase 8:** exportação CSV e importação de arquivo da outra pessoa.
- Investimentos (posições e movimentos): o schema e o backup já suportam; a tela vem depois.
- Previsto vencido com exclusão lógica e Desfazer por 7 dias (decisão 15.4): depende dos previstos gerados pelo Planejamento, fase 4.
