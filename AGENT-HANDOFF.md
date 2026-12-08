# Registro de colaboração — Space Truck

Este arquivo é o ponto de entrada para continuidade entre ChatGPT, Muse, Codex e demais agentes autorizados. Leia primeiro `AGENTS.md`. O GitHub é a fonte de verdade sobre código, commits, issues, PRs e checks; este registro é um índice de trabalho, não uma autorização adicional nem prova isolada.

## Como trabalhar em conjunto

- Antes de iniciar, confira a main, o SHA da branch, PRs abertas e comentários recentes das issues relacionadas. Verifique se outro agente já trabalha no mesmo escopo.
- Registre o agente responsável, o objetivo, a issue/PR, a branch e o SHA de partida na issue ou PR antes de modificar arquivos. Um responsável por implementação; outro agente pode revisar de forma independente. Não execute alterações concorrentes sobre o mesmo escopo.
- Ao finalizar, registre arquivos, commits, evidências, resultados, riscos, pendências e próximo passo na PR/issue. Atualize este índice por PR documental quando houver mudança material, sem duplicar logs. Não sobrescreva entradas alheias.
- Identifique-se pelo nome do agente (por exemplo, Muse ou ChatGPT); o login de GitHub compartilhado não comprova autoria. Não atribua trabalho a outro agente sem evidência. Não invente revisões, checks ou autoria.
- Proteja informações privadas. Este repositório é público; nunca inclua credenciais, dados pessoais, conteúdo de conversas privadas ou identificadores de páginas privadas. Use contexto autorizado no Notion quando acessível.
- Não amplie autorizações, não faça force push, não altere a main diretamente, não mescle sem validação e não modifique a produção sem autorização aplicável.

## Ponto de retomada — 07/12/2026 (Brasília)

| Agente | Entrega ou tarefa | Evidência | Estado |
| --- | --- | --- | --- |
| ChatGPT | Sincronização da documentação e merge da PR #249 | [PR #249](https://github.com/Daniellima2308/Space-Truck/pull/249), commit `4c616b0` | Mesclada |
| ChatGPT | Integração da colaboração entre agentes | [PR #252](https://github.com/Daniellima2308/Space-Truck/pull/252), merge `a532a79` | Mesclada |
| ChatGPT | Sincronização e verificação da PR #246 | [PR #246](https://github.com/Daniellima2308/Space-Truck/pull/246), head `d6c1016`, [CI](https://github.com/Daniellima2308/Space-Truck/actions/runs/47965849186) | CI aprovado (636/636); laboratório autenticado em validação; manter rascunho |
| ChatGPT | Validação do ensaio de autorização da issue #245 | [Issue #245](https://github.com/Daniellima2308/Space-Truck/issues/245), branch `test/245-sql-disposable`, commit `5c26dd0`, [run 47962611486](https://github.com/Daniellima2308/Space-Truck/actions/runs/47962611486) | 21/21 pgTAP + 22/22 cenários; protótipo aprovado, não é RPC de produção |
| ChatGPT | Ensaio autenticado da #246 com hooks reais, Auth/PostgREST locais e contas sintéticas | Branch `test/246-authenticated-disposable`, [primeiro run](https://github.com/Daniellima2308/Space-Truck/actions/runs/47966054136), commit `4c8fe81`, [novo run](https://github.com/Daniellima2308/Space-Truck/actions/runs/47966407694) | Auth local funcionou; primeiro ensaio falhou na fixture de veículo. Diagnóstico e isolamento de sessões ajustados; revalidação pendente. Não mesclar branch descartável |
| Muse | Revisão independente sugerida da issue #245 e PR #246 | Registrar na issue/PR quando houver resultado | Nenhuma contribuição atribuível confirmada neste levantamento |

A [#248](https://github.com/Daniellima2308/Space-Truck/pull/248) (merge `47bc745`) e a [#250](https://github.com/Daniellima2308/Space-Truck/pull/250) (merge `e36f018`) estão mescladas. Confirme sempre o estado atual antes de retomar. O laboratório SQL é descartável e não equivale a uma RPC de produção.

## Consolidação estrutural — checkpoint histórico 08/12/2026 (substituído pelo S0/S1 abaixo)

- Programa ativo: [#254](https://github.com/Daniellima2308/Space-Truck/issues/254); [plano de execução](docs/engineering/structural-consolidation.md). Base auditada `c42a972`; inventário e revisão inicial realizados, não auditoria exaustiva. Prioridade inicial segurança/privacidade, depois núcleo transacional.
- #253 integrada em `c42a972`. #246 head `5e5de5a`: [CI 649/649](https://github.com/Daniellima2308/Space-Truck/actions/runs/47979832971), 12 workflows; ainda aberta por riscos materiais. Quinto ensaio autenticado [8 cenários](https://github.com/Daniellima2308/Space-Truck/actions/runs/47976778006) cobre head anterior.
- #245 laboratório `fe3ccb5`: [33/33 cenários](https://github.com/Daniellima2308/Space-Truck/actions/runs/47980004202) aprovados; não aplicar em produção.
- ChatGPT: diagnóstico e plano; o ensaio local foi realizado e consta nos registros históricos. Muse: revisão independente sugerida de contratos de domínio e matriz de testes, sem autoria nova confirmada. Consultar #254 e #245 antes de modificar. Detalhes sensíveis ficam em contexto privado autorizado.
- Registro histórico. Para qualquer retomada, usar exclusivamente a seção marcada como checkpoint vigente e verificar o GitHub.

## S0/S1 — checkpoint histórico de 08/12/2026 (substituído pela integração abaixo)

- ChatGPT: inventário estático complementar e revisão dirigida dos escritores operacionais, locais, Auth, Storage e serviços. Varredura de 232 arquivos de código/SQL, com revisão de falsos positivos. Mapa detalhado mantido no contexto privado autorizado; S0 permanece aberto para revisão independente de lacunas.
- Laboratório S1, branch `test/254-privacy-disposable`: commit `cc2c4aa`, [run 47985334851](https://github.com/Daniellima2308/Space-Truck/actions/runs/47985334851), 14 grupos aprovados com contas sintéticas, cleanup aprovado. Commit `27e6dd0`, [run 47985628643](https://github.com/Daniellima2308/Space-Truck/actions/runs/47985628643): segunda execução aprovada: 16 grupos, transição e recuperação local de anexo incluídas. Nenhuma configuração remota ou migration rastreada alterada.
- Próxima etapa à época: integração e autorização complementar (ver resultado no checkpoint vigente). Não mesclar a branch descartável. #245/#246 preservadas; não ampliar escopos concorrentes. Produção requer autorização separada.
- Muse: revisão independente do mapa e dos critérios de aceite S0/S1, sem alterar simultaneamente o laboratório. Não foi confirmada nova contribuição atribuível ao Muse.

## S0/S1 — integração e autorização (checkpoint vigente, 08/12/2026)

- ChatGPT: #256 mesclada em `567f08d`, #257 em `b660220`, #258 em `ae5c79c`. Checkpoints anteriores são históricos; consultar este registro e o GitHub antes de retomar.
- Comprovantes, branch `test/254-receipts-integration`: [run 48071665902](https://github.com/Daniellima2308/Space-Truck/actions/runs/48071665902) aprovado; `7a17076`, [run 48074655382](https://github.com/Daniellima2308/Space-Truck/actions/runs/48074655382) aprovado com 604 regressões, 16 grupos e integração autenticada ampliada. `c176125`, [run 48075466414](https://github.com/Daniellima2308/Space-Truck/actions/runs/48075466414), ensaio original cancelado; reabertura comprovada no run combinado abaixo. Não presumir implantação.
- Autorização, branch `test/254-authorization-disposable`: [run 48071525816](https://github.com/Daniellima2308/Space-Truck/actions/runs/48071525816) aprovado; `6f680c9`, [run 48075314221](https://github.com/Daniellima2308/Space-Truck/actions/runs/48075314221) aprovado com 16 + 4 grupos e teste unitário de contrato. Nenhum provedor externo chamado. Contratos ainda experimentais; detalhes no contexto privado.
- Convergência: #246 continua aberta, head `5e5de5a` preservado. Branch `test/254-convergence-disposable`, base sincronizada `405def9`, mudanças seletivas `1e6e981`; build/lint aprovados. Head `6754b87` validado com 649 regressões, ensaios autenticados de comprovantes e #246 (8 cenários), 16+4 grupos de autorização/privacidade, contrato unitário e reabertura em navegador real com Chrome pré-instalado. [Run 48078545158](https://github.com/Daniellima2308/Space-Truck/actions/runs/48078545158): success; substitui run 48078141856 cancelado. Não mesclar laboratórios descartáveis.
- Critérios de aceite S0/S1 (ver plano da #254): inventário e diagnóstico dirigido realizados; revisão independente e lacunas do mapa pendentes (S0). Isolamento e contratos de privacidade em laboratório aprovados; integração combinada e navegador real aprovados; compatibilidade entre versões, autorização dos fluxos reais complementares e ensaio de implantação/rollback pendentes (S1). Nenhuma etapa declarada encerrada.
- Próximo: concluir critérios restantes de S0/S1 e revisão independente; compatibilidade de clientes, autorização real de serviços e estratégia de implantação/rollback descritas no contexto privado. Produção exige autorização separada.
- Muse: revisar independentemente invariantes, estratégia de convergência e critérios de aceite; não sobrepor implementação. Nenhuma autoria nova confirmada.

## Modelo de registro para qualquer agente

Copie para a issue/PR correspondente:

- Data e agente:
- Objetivo e escopo autorizado:
- Issue/PR, branch, SHA inicial:
- Arquivos e alterações:
- SHA final e links de evidências:
- Testes/checks/revisões efetivamente concluídos:
- Riscos, bloqueios e pendências:
- Próximo passo, responsável e condições de continuidade:
- Estado: em análise / em execução / aguardando validação / bloqueado / concluído / mesclado.

Para o Muse: antes de começar uma nova tarefa, confira o último registro identificado como Muse na issue/PR e compare o SHA com o estado atual. Caso não exista registro, faça a vistoria do repositório e não presuma autoria de commits anteriores. Ao concluir, deixe seu próprio registro com evidências verificáveis.
