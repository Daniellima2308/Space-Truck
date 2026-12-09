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

## S0/S1 — integração e autorização (checkpoint histórico de 08/12/2026; substituído pelo checkpoint S2 de 09/12/2026)

- ChatGPT: #258 mesclada em `ae5c79c`, #259 em `4895232`. Checkpoints anteriores são históricos. Não repetir tarefas comprovadas.
- Histórico desta etapa: #256 (`567f08d`) e #257 (`b660220`) mescladas. Comprovantes `test/254-receipts-integration`: [run 48071665902](https://github.com/Daniellima2308/Space-Truck/actions/runs/48071665902) e `7a17076`, [run 48074655382](https://github.com/Daniellima2308/Space-Truck/actions/runs/48074655382), aprovados. Autorização `test/254-authorization-disposable`: [run 48071525816](https://github.com/Daniellima2308/Space-Truck/actions/runs/48071525816) e `6f680c9`, [run 48075314221](https://github.com/Daniellima2308/Space-Truck/actions/runs/48075314221), aprovados. Ensaio original `c176125` cancelado, substituído pelo combinado.
- Convergência: #246 continua aberta, head `5e5de5a` preservado. Branch `test/254-convergence-disposable`, base `405def9`, head `6754b87`, [run 48078545158](https://github.com/Daniellima2308/Space-Truck/actions/runs/48078545158) aprovado: 649 regressões, 16+4 grupos, dois ensaios autenticados e reabertura em navegador real. Run original 48075466414 cancelado, substituído por evidência combinada.
- Compatibilidade e recuperação: `test/254-compatibility-disposable`, `ad54e76`, [run 48095779938](https://github.com/Daniellima2308/Space-Truck/actions/runs/48095779938) aprovado com cliente legado e candidato, reversão SQL e restauração sintética. Atualização dos clientes antes de qualquer corte; não presumir implantação.
- Serviços: `b3839f1`, [run 48094694681](https://github.com/Daniellima2308/Space-Truck/actions/runs/48094694681), e `c5382a6`, [run 48095988114](https://github.com/Daniellima2308/Space-Truck/actions/runs/48095988114), aprovados. Último run: 650 regressões, contratos autenticados, handlers reais com provedores simulados e navegador; nenhum serviço externo acionado. Suporte confirma gravação.
- PX: `test/254-px-media-disposable`, `03a8ce8`, [run 48096677543](https://github.com/Daniellima2308/Space-Truck/actions/runs/48096677543): success. 650 regressões, serviço de mídia real, migração sintética e regressões autenticadas/navegador aprovados. Candidato integra serviço de mídia e ensaio de transição sintética. Não confundir laboratório com implantação.
- Critérios de aceite: S0 inventário e revisão complementar realizados, revisão independente não confirmada. S1 convergência, navegador, privacidade/isolamento, compatibilidade/recuperação sintética, suporte e contratos de autorização de handlers aprovados. Restam runtime Edge isolado, limites de uso, revisão de privilégios, autorização de convites futuros e plano de transição aplicável. PX: serviço e migração sintética aprovados; reprodução em dispositivo não ensaiada. S0/S1 não encerrados; não avançar S2 antes dos critérios. Não mesclar laboratórios ou alterar produção.
- Muse: revisar invariantes, inventário e critérios de aceite sem editar simultaneamente os arquivos do laboratório. Nenhuma autoria nova confirmada. Detalhes sensíveis e estratégia no contexto privado autorizado.

## S2 — checkpoint 09/12/2026 (Brasília)

- **Agente:** ChatGPT. **Escopo:** continuação da issue #245, fatia 2; início verificado em PR #263, branch `s2/245-finish-trip-rpc`, head anterior `e3fead6f`.
- **PR #262 / fatia 1:** head `7564415`, base `main` em `d4fb771`; draft e mergeable. 26 check-runs: 23 success, 1 skipped, 1 cancelled, 1 neutral; zero falhas. Revisão independente Muse aprovada, conforme informação do Daniel.
- **PR #263 / fatia 2:** correção de `invalid_odometer` de `23514` para `22023` no teste de mutações (commit `ff2c9b9`). O `23514` do teste de rollback por CHECK constraint foi mantido. Adicionado cenário PostgreSQL descartável que valida `22023` e ausência de escrita (commit `f743ac7`).
- **Evidência SQL atual:** run [48222345079](https://github.com/Daniellima2308/Space-Truck/actions/runs/48222345079), head `f743ac7`, success. Supabase local descartável, sem credenciais remotas; pgTAP 17 asserções aprovadas e cinco grupos do runner aprovados: atomicidade/replay, `invalid_odometer` 22023, rollback 23514/retry/isolamento, concorrência e encerramento sem KM.
- **Gates #263 no head `f743ac7`:** 21 check-runs — 18 success, 2 skipped, 1 neutral, zero falhas. CI, Verify, Playwright, Lighthouse, UI health, Chromatic, SonarQube, Actionlint, Codecov, Codacy, Snyk, DeepScan, Socket e GitGuardian passaram. Preview Vercel READY; status agregado Vercel pending. UI Tests pending: builds Chromatic 566 (#262) e 596 (#263) têm uma alteração visual não revisada em `Sheet: Hamburger Menu With Trigger`; o Chromatic atribui a captura à atualização de infraestrutura e à mudança da baseline de 1200×900 para 2400×1800. Nenhuma baseline foi aceita. O build avisa que Chromatic CLI 16.3.0 está desatualizado. PR segue draft/mergeable; sem aprovação formal registrada pelo GitHub; Octopus neutral por draft.
- **Revisão independente:** Muse reportado pelo Daniel como #262 APROVADA e #263 APROVADA COM RESSALVAS (R-1 a R-5).
- **Preflight de produção (somente leitura):** 28 migrations remotas até `20260504233000`; 29 locais, exatamente uma pendente (`20261209001252`). Schema `private`, role/tabela/funções da RPC e colunas `st245_revision` ausentes; sete políticas esperadas presentes nas tabelas públicas e atualmente `TO public`. Nenhuma escrita, DDL, migration ou mudança de grants foi aplicada em produção.
- **Riscos:** R-1 exige migration antes de publicar o cliente novo (sem fallback); R-2 permanece como lacuna de recuperação sem autoatendimento; R-3 corrigido; R-4 preflight passou, repetir antes de aplicar; R-5 recibos sem TTL. Risco adicional: workflow de migrations usa Supabase CLI `latest` e `db push --linked` sem `--yes`; CLI v3 exige `--yes` para mudanças hospedadas em CI e depreca `--linked`. Ajustar em mudança operacional separada antes de depender de deploy automático futuro.
- **Próximo passo:** concluir revisão documental, atualizar o corpo da PR #263 e reavaliar os gates; preparar, mas não executar, o plano de migration. Não aplicar em produção, não fazer merge e não avançar para a fatia 3 sem autorização específica.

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
