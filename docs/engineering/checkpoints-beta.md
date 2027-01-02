# Continuidade da implementação do beta

Registro incremental de ChatGPT (Codex) · 30/12/2026 · #437 · branch `docs/checkpoints-beta` · base `fda2c1d`. A entrada mais recente fica no fim. Conferir o SHA, os checks e os revisores de cada PR antes de editar. Um editor por branch. Sem merge, publicação de produção ou compra de créditos.

## 01 · governança, automação e observabilidade

As issues #415 a #432 registram as tarefas e os critérios do beta. Os resultados abaixo são de laboratório, com dados fictícios. Todas as entregas estão em PR.

| Issue e PR | Branch e commit | Evidência |
| --- | --- | --- |
| #415 · #433 | `docs/fluxo-beta-por-issue` · `3d26cb985` | Guia dos agentes, modelo, documentação e roteiro de retenção. Build e lint completos, 67 arquivos Markdown. |
| #416 · #434 | `ci/vinculo-issue-pr` · `c4167277a` | Vínculo real com issue. 3 testes Node, lint, build e [check do GitHub](https://github.com/Daniellima2308/Space-Truck/actions/runs/52669008132). |
| #417 · #435 | `ci/qualidade-beta` · `c5467992c` | 1.620 testes Vitest, 11 Playwright, Biome em 403 arquivos, casos negativos e [contratos de qualidade](https://github.com/Daniellima2308/Space-Truck/actions/runs/52669148736). |
| #418 · #436 | `feat/diagnostico-local-beta` · `d43422895` | OpenTelemetry em memória, sem exportação. Build, lint, 163 testes e auditoria de dependências de execução sem alertas. |

**Pendências** — Corrigir leitura de comentários dentro de exemplos na #434. O modelo exigido está na #433. Confirmar pareceres da #435 e #436 e acompanhar UI Tests. A #432 depende de destino autorizado. A #430 cobre tipos anteriores. Continuam abertos os riscos de dinheiro e offline #424 a #429.

**Próxima ação** — Retomar #419 na branch `feat/movimento-e-carregamento` a partir da main atualizada. Seguem #420 para permissões e #421 para site e login. Não repetir o diagnóstico inicial.

## 02 · carregamento e transições

Referência #419 · PR #438 · `feat/movimento-e-carregamento` · `8011ce98d0` · Em PR. As rotas sob demanda têm espera contextual. O progresso real chega ao leitor de tela. Os testes verificam que o acesso pendente não revela o conteúdo interno. Lint, build, 1.624 testes Vitest, 11 Playwright e Storybook passaram. O Storybook precisou de um adaptador local de rede. No Chromium a 360 px, com 1,9 s de atraso, conferi os temas claro e escuro e a preferência de movimento reduzido.

**Pendências** — Aparelho físico e estados locais por tela na #423. Rever os apontamentos de parsing de exemplos na #434, cobertura TSX na #435 e medição de tempo na #436.

**Próxima ação** — Executar #420 em `fix/alertas-no-momento-certo` usando o alerta de manutenção como condição. Em seguida, #421 e as correções de revisão.

## 03 · permissão de manutenção

Referência #420 · PR #440 · `fix/alertas-no-momento-certo` · `2af6d5c015` · Em PR. Nenhuma consulta sem um alerta. Pedido ao sistema por toque e alerta preservado após recusa. Passaram 56 testes Vitest, 11 Playwright, lint e build. O ensaio de permissão com dados fictícios conferiu o fluxo em 320 e 390 px, claro e escuro.

**Pendências** — Permissão real no Android. O ensaio revelou a exportação fora dos limites e o atalho sobre a ação de viagem em tela estreita. Registrar a solução em #439, sem misturar com #420.

**Próxima ação** — Retomar #421 na branch `feat/primeiro-frete-sem-login`. Depois #439 e revisões das PRs. Preservar as regras de cálculo e a escolha de transferir números.

## 04 · primeira simulação antes da conta

Referência #421 · PR #441 · `feat/primeiro-frete-sem-login` · `da243e66a1` · Login e site apontam para a calculadora. O valor da carga de teste mudou de 5.400 para 6.200 e a sobra exibida foi 2.061. Consentimento opcional, desmarcado ao trocar o trecho. Foram aprovados 31 testes Vitest, 13 Playwright em Chromium, build e lint. Em 320, 390 e 900 px, a largura do documento coube na tela após corrigir o menu, a demonstração e o halo do Bino.

**Pendências** — Validar o APK e medir o retorno em #422. A sessão da aba do navegador não se transfere automaticamente ao APK. Na #438, expor a mensagem de carregamento ao leitor de tela.

**Próxima ação** — Corrigir o painel estreito da #439. Conferir junto com o cenário de manutenção de #440 em ambiente isolado. Em seguida, tratar os comentários das PRs #434, #435, #436 e #438.

## 05 · uso do painel em telas estreitas

Referência #439 · PR #442 · `fix/painel-compacto` · `046697aed6`. Passaram 41 testes Vitest, 11 Playwright, lint e build. A cópia de teste com os arquivos da #440 foi montada fora do Git para reproduzir o alerta sem juntar as branches. Com dados fictícios houve quatro downloads de PDF após rolar e escolher Todos, em 320 e 390 px, claro e escuro. O limite direito do PDF em 320 px passou de 487 para 304 px. Na posição padrão, entre a ação de viagem e o Bino restaram 15 px.

**Pendências** — Posição personalizada do Bino, Android real e revisão de CI. Sem alteração do cálculo do relatório ou de produção.

**Próxima ação** — Retomar #434, #435, #436 e #438 pelos comentários nas linhas. Preservar a #433 como dependência da #434. Verificar #440 e #441 novamente.

## 06 · revisão dos validadores

Referência #434 · `ci/vinculo-issue-pr` · `10c7995633`. A regressão com comentário HTML dentro de exemplo falhou antes e passou após a correção. Cinco testes Node, build e lint passaram. O modelo que explica o formato é a #433 e deve preceder a #434.

Referência #435 · `ci/qualidade-beta` · `e3335d66cd`. Um TSX de laboratório com duas importações proibidas produziu zero apontamentos antes e dois após o ajuste. Projeto aprovado localmente em Arch-contract, Biome em 403 arquivos, Commitlint, build e lint. Mantido Zod 4.6.7, instalado e verificado com o lock da PR e zero alertas na auditoria do pacote de CI.

**Pendências** — Acompanhar o novo CI e manter os comentários dos revisores disponíveis. Não alterar ou dispensar UI Tests.

**Próxima ação** — Na #436 provar o tempo de gravação por relógio controlado. Na #438 deixar a mensagem de espera acessível. Conferir em seguida o conjunto local das entregas.

## 07 · tempo medido e mensagem de espera

Referência #436 · `feat/diagnostico-local-beta` · `f97d888440`. Relógio controlado, uma confirmação de 37 ms e duas falhas de 13 e 5 ms, com total exigido de 55 ms. Passaram 253 testes Vitest, build, lint e auditoria das dependências de execução. A dependência OpenTelemetry corresponde à solicitação expressa de observabilidade e está isolada na #436. O ensaio de exportação segue na #432.

Referência #438 · `feat/movimento-e-carregamento` · `b6cc91fc7d`. Os três casos falharam com a mensagem dentro de aria-hidden. Com a correção, 25 testes Vitest, 11 Playwright, build e lint passaram. Em Chromium, o indicador ficou estático na preferência de movimento reduzido.

**Pendências** — Ainda falta ouvir no TalkBack de um aparelho real. O CI nos commits novos e os comentários dos revisores precisam ser conferidos. Não há liberação para merge.

**Próxima ação** — Ensaiar o conjunto dos oito PRs em cópia temporária com dados fictícios, sem alterar branches. Verificar novamente os checks, registrar o resultado e abrir a PR de continuidade da #437.

## 08 · ensaio das oito entregas e início da tipagem

Os oito diffs dos commits registrados foram aplicados em arquivos temporários extraídos de `fda2c1d`, sem merge. Os cinco testes de vínculo, o Arch-contract, o Biome em 408 arquivos, o build e 13 testes de navegador passaram. A suíte com cobertura foi iniciada. A comparação da base com o tipo Vitest de jest-dom expôs um problema da configuração de testes e a divergência entre o contrato de fechamento e o retorno já implementado.

**Pendências** — Conferir o resultado da cobertura da cópia temporária. Somente o teste de tipos separado permite avaliar diagnósticos TS. O build sozinho não verifica o contrato.

**Próxima ação** — ChatGPT (Codex) assume #430 em `fix/tipos-vitest-e-viagem` a partir de `fda2c1d`. Corrigir o ambiente de teste e unificar o tipo de retorno do fechamento com o que já é retornado. Não alterar a lógica de gravação, o banco ou a fila. Medir o que sobrar e registrar na PR e na continuidade.

## 09 · cobertura integrada e resultado do fechamento

O ensaio do checkpoint 08 terminou com 1.635 testes Vitest aprovados em 130 arquivos, 13 Playwright, 5 testes Node, build e lint. A cobertura local foi de 74,83% de linhas e 69,21% de ramificações no escopo do Vitest, com LCOV. Não representa um resultado remoto do Codecov.

Referência #430 · PR #443 · `fix/tipos-vitest-e-viagem` · `1d61e88f7a`. A integração correta de jest-dom com Vitest e o tipo de retorno comum de finishTrip reduziram os diagnósticos de 1.118 para 38. Nenhum diagnóstico novo ao comparar por arquivo, código e mensagem. Passaram 1.620 testes, build e lint nessa branch.

**Pendências** — A checagem TypeScript ainda falha com 20 diagnósticos fora dos testes e 18 nos testes. Continuar pela #430. O novo comentário da #442 pede cobertura automatizada do layout.

**Próxima ação** — Retomar #442 em `fix/painel-compacto` e incluir a prova de navegador em 320 e 390 px. Repetir o ensaio do conjunto, verificar os checks e abrir a PR dos checkpoints.

## 10 · regressão visual e prioridade de privacidade

Referência #442 · `fix/painel-compacto` · `d97eb7affb`. Os testes novos de 320 e 390 px falharam no layout antigo e passaram com a correção, inclusive PDF. Na cópia das nove entregas até #443, a suíte passou com 1.635 testes Vitest, 15 Playwright, 5 testes Node, Arch-contract, Biome, build e lint. Cobertura local de 74,71% de linhas e 69,14% de ramificações. O compilador ainda aponta 38 diagnósticos.

Referência #444 · `fix/solicitacoes-por-conta` · base `fda2c1d` · código em andamento. Reproduzi em SupportTicketsPage com duas contas fictícias uma lista anterior reaparecendo após a consulta seguinte falhar. Cinco casos falharam antes da correção, incluindo troca de conta, atualização, erro inicial, mensagem de espera e resposta depois de sair.

**Pendências** — Corrigir a retenção na interface. Sem evidência de acesso indevido no banco ou de ocorrência em produção. Não mexer na autenticação, consultas ou políticas.

**Próxima ação** — Isolar a lista pela identidade atual e invalidar respostas tardias. Distinguir falha inicial de histórico realmente vazio. Reexecutar testes e conferir nos dois temas. Depois validar o conjunto atualizado.

## 11 · histórico independente por conta

Referência #444 · PR #446 · `fix/solicitacoes-por-conta` · `ce079b2259`. A conta anterior desaparece na troca mesmo se a consulta da próxima falhar. Erro, espera e histórico vazio agora têm apresentações distintas. Teste de saída com falha atrasada e nova sessão passou. No Chromium, o primeiro ensaio revelou um aviso que continuava após a recuperação. A mensagem foi movida para o histórico e o segundo ensaio confirmou sua remoção. Em 320 e 390 px nos dois temas, o conteúdo ficou dentro da tela. Passaram 51 testes Vitest, 11 Playwright, build e lint.

**Pendências** — Testar a troca em aparelho real. Não há alteração no banco, na política de acesso ou em produção.

**Próxima ação** — Seguir pela #445, branch `feat/espera-listas-space-px` a partir de `fda2c1d`. Conferir feed, comentários, comunidades e avisos. Depois executar o ensaio integrado e publicar o documento de continuidade.

## 12 · quatro cenários do Space PX antes da correção

Referência #445 · `feat/espera-listas-space-px` · base `fda2c1d`. Em 42 testes de Space PX, 38 passaram e quatro casos novos falharam antes do ajuste. O feed, os comentários e os avisos pedem mensagem de espera acessível. Comunidades também precisa de indicação visual decorativa. O log foi preservado na área temporária. O ambiente de execução foi reiniciado e não conservou o diretório de trabalho. A versão de main e o checkpoint 11 foram verificados no GitHub.

**Pendências** — Ainda não há commit remoto da #445. Recuperar apenas a cópia canônica que desapareceu e as três alterações de teste, mantendo o restante das PRs intacto.

**Próxima ação** — Usar o caminho canônico e os testes de SpacePXHomePage, SpacePXNoticesPage e SpacePXCommunitiesPage. Criar a apresentação comum de espera, conferir as transições e validar os quatro casos, sem alterar o carregamento dos dados. Publicar a branch, a PR e um novo registro.

## 13 · quatro esperas do Space PX

Referência #445 · PR #447 · `feat/espera-listas-space-px` · `7fd85b8fc6`. Recuperei os testes com os mesmos quatro resultados negativos do checkpoint 12. Após a mudança passaram 102 testes Vitest, 11 Playwright, build e lint. No Chromium com servidor local, feed, comentários, comunidades e avisos anunciaram a espera. Em 390 px com tema escuro houve pulso e em 320 px no tema claro com redução de movimento não houve animação.

**Pendências** — A inspeção de telas mostrou o atalho do Bino na frente de Perfil e a lupa sobre o texto da busca. Aparelho real pendente.

**Próxima ação** — Registrar a correção da sobreposição no Space PX em issue e branch próprias. Validar a navegação e os estados de busca. Em seguida, montar uma cópia de teste com os diffs finais, atualizar o documento e abrir a PR de continuidade.

## 14 · navegação do PX em 320 e 390 px

Referência #448 · `fix/px-navegacao-e-busca` · base `fda2c1d`. Seis ensaios com Bino na posição padrão, esquerda e direita nos dois tamanhos. Antes, o atalho invadia a barra em 49 px e a lupa invadia o texto em 14 px. Após reservar espaço enquanto a barra aparece, ficaram 19 px e 12 px de folga. Conferi os centros de toque das cinco abas, digitação, rolagem, ida ao perfil, volta ao painel e preservação das coordenadas salvas em memória local.

**Pendências** — Ainda sem commit remoto da #448. Validar os dois testes Playwright adicionados e reexecutar regressões e lint. A verificação do rodapé deve esperar a troca de tela terminar antes de medir a posição do atalho.

**Próxima ação** — Após os testes, enviar #448 ao GitHub como PR, verificar os revisores e todas as entregas juntas em cópia de ensaio. Depois concluir o registro da #437.

## 15 · navegação e mapa da interface

Referência #448 · PR #449 · `fix/px-navegacao-e-busca` · `13e7303ea0`. As medições do checkpoint 14 foram repetidas. Passaram 335 testes Vitest e 13 Playwright, inclusive dois casos novos de geometria, navegação e posição salva. Build e lint passaram. Na primeira tentativa o ensaio de volta mediu a barra da tela que ainda estava saindo. A verificação agora espera a desmontagem e a presença do painel antes de medir.

### Cobertura por fluxo da #423

| Fluxo e referência | Evidência até aqui | Verificação ainda necessária |
| --- | --- | --- |
| Site e acesso · #421, #422 | Simulação pública, login, cadastro, recuperação e escolha de manter a simulação na aba. | Verificar teclado ampliado, recusa, retorno e tempo para chegar ao primeiro resultado em amostra autorizada. |
| Sessão e espera · #419 | Rotas sob demanda, espera de conta, painel e lista, redução de movimento e progresso determinado e indeterminado. | Medir a transição de telas internas e diálogos, saída, retorno de foco e avisos no TalkBack. |
| Painel e manutenção · #420, #439 | Alerta existente antes do convite, recusa, toque em viagem, filtro e PDF em largura estreita. | Verificar o pedido nativo no aparelho, o fechamento dos avisos e a resposta com texto ampliado. |
| Operação, detalhes, histórico e veículos · #419, #430 | Entrada de rotas e contrato de retorno da finalização testados. | Conferir esperas locais de anexos e salvamento, lista vazia, bloqueio de toque repetido e retorno ao registro após erro. |
| Despesas, abastecimentos e reconexão · #424 a #429 | Casos de integridade separados da alteração visual. | Comparar pendente, confirmado e resultado incerto com internet intermitente. Nunca dar a entender que um registro na fila já chegou ao servidor. |
| Ferramentas, frete, perfil e Bino · #423 | Rotas sob demanda. Posição do assistente conferida no painel e no PX. | Conferir resposta lenta de rota, pedágio, avatar e áudio. Manter o último dado útil e a digitação ao cancelar ou tentar novamente. |
| Ajuda e solicitações · #444 | Espera, vazio, erro, troca de identidade e nova tentativa. | Verificar o envio do formulário e o ciclo de perda de sinal com digitação preservada. |
| Comunidade · #445, #448 | Listas, comentários, busca e abas em duas larguras. | Testar edição, envio, retirada das abas no detalhe e navegação com gestos no WebView. |
| Espera de aprovação e administração · #423 | Cobertura compartilhada das rotas. | Verificar bloqueios e acesso autorizado com perfis de ensaio separados, mensagens e atualização de estado. |

**Pendências** — O mapa distingue cenários testados de critérios futuros. Não declarar uma família inteira validada por ter uma rota com skeleton. Os doze diffs foram conferidos pelo SHA e preparados em cópia descartável sem merge.

**Próxima ação** — Confirmar resultados da suíte integrada, compilador e CI. Em seguida publicar o documento na PR da #437, verificando o conteúdo remoto.

## 16 · validação integrada e ponto de retomada

Em PR · 30/12/2026. A base verificada continua em `fda2c1d5c9`. Estas são as versões usadas, em ordem de aplicação na cópia de teste. Nenhuma foi integrada à main.

| Issue | PR | Branch | Commit do GitHub |
| --- | --- | --- | --- |
| [#415](https://github.com/Daniellima2308/Space-Truck/issues/415) | [#433](https://github.com/Daniellima2308/Space-Truck/pull/433) | `docs/fluxo-beta-por-issue` | `3d26cb9853` |
| [#416](https://github.com/Daniellima2308/Space-Truck/issues/416) | [#434](https://github.com/Daniellima2308/Space-Truck/pull/434) | `ci/vinculo-issue-pr` | `10c7995633` |
| [#417](https://github.com/Daniellima2308/Space-Truck/issues/417) | [#435](https://github.com/Daniellima2308/Space-Truck/pull/435) | `ci/qualidade-beta` | `e3335d66cd` |
| [#418](https://github.com/Daniellima2308/Space-Truck/issues/418) | [#436](https://github.com/Daniellima2308/Space-Truck/pull/436) | `feat/diagnostico-local-beta` | `f97d888440` |
| [#419](https://github.com/Daniellima2308/Space-Truck/issues/419) | [#438](https://github.com/Daniellima2308/Space-Truck/pull/438) | `feat/movimento-e-carregamento` | `b6cc91fc7d` |
| [#420](https://github.com/Daniellima2308/Space-Truck/issues/420) | [#440](https://github.com/Daniellima2308/Space-Truck/pull/440) | `fix/alertas-no-momento-certo` | `2af6d5c015` |
| [#421](https://github.com/Daniellima2308/Space-Truck/issues/421) | [#441](https://github.com/Daniellima2308/Space-Truck/pull/441) | `feat/primeiro-frete-sem-login` | `da243e66a1` |
| [#439](https://github.com/Daniellima2308/Space-Truck/issues/439) | [#442](https://github.com/Daniellima2308/Space-Truck/pull/442) | `fix/painel-compacto` | `d97eb7affb` |
| [#430](https://github.com/Daniellima2308/Space-Truck/issues/430) | [#443](https://github.com/Daniellima2308/Space-Truck/pull/443) | `fix/tipos-vitest-e-viagem` | `1d61e88f7a` |
| [#444](https://github.com/Daniellima2308/Space-Truck/issues/444) | [#446](https://github.com/Daniellima2308/Space-Truck/pull/446) | `fix/solicitacoes-por-conta` | `ce079b2259` |
| [#445](https://github.com/Daniellima2308/Space-Truck/issues/445) | [#447](https://github.com/Daniellima2308/Space-Truck/pull/447) | `feat/espera-listas-space-px` | `7fd85b8fc6` |
| [#448](https://github.com/Daniellima2308/Space-Truck/issues/448) | [#449](https://github.com/Daniellima2308/Space-Truck/pull/449) | `fix/px-navegacao-e-busca` | `13e7303ea0` |

Em pasta temporária, extraí a base e apliquei os doze diffs independentes conferidos pelo GitHub. Instalação limpa, build, 5 testes Node, 1.638 testes Vitest em 130 arquivos, 17 Playwright no Chromium local, Arch-contract, Biome em 411 arquivos e lint passaram. O LCOV local cobre 10.545 de 14.109 linhas (74,73%) e 69,23% das ramificações. Os ensaios adicionais repetiram o posicionamento do Bino, as quatro esperas do PX, falha e recuperação de atendimento nos temas claro e escuro.

A verificação separada `node_modules/.bin/tsc -p tsconfig.app.json --noEmit --pretty false` ainda falhou com 38 diagnósticos, 20 fora dos testes e 18 em testes. Nenhum novo por arquivo e código de erro na comparação com a base. A #430 permanece aberta.

**Pendências** — Verificar GitHub Actions e comentários nos commits acima. UI Tests do Chromatic permanece pendente. O alerta de versão na #435 foi confrontado com a instalação e o [CI no commit revisado](https://github.com/Daniellima2308/Space-Truck/actions/runs/52706455886). O apontamento da dependência na #436 segue visível, e o pedido de OpenTelemetry é explícito. O app não exporta telemetria. A #432 aguarda destino de teste autorizado. Não há teste em celular físico, validação de retenção ou autorização de merge e produção.

**Próxima ação** — Conferir a PR da #437 e os checks. Antes de outra alteração de interface, priorizar a #424. Repetir em laboratório a despesa fictícia de R$ 37,50 com atraso de 800 ms e depois com perda da resposta. Garantir que uma operação não duplique e que dois gastos legítimos iguais continuem possíveis. Preservar a separação entre alteração de interface e qualquer mudança de regra de negócio ou de banco que exija autorização. Depois seguir #425 a #429. Para voltar ao visual, retomar o mapa do checkpoint 15.

## 17 · teclado do Bino e revisão documental

PR #449 · `fix/px-navegacao-e-busca` · `80a156d894` substitui o SHA da linha #449 no checkpoint 16. A primeira tecla de seta para cima deveria levar o Bino ao ponto 512 da tela, mas ele permanecia em 528. Corrigi o cálculo para usar a posição exibida. Conferidas as duas primeiras teclas no navegador. O teste unitário passou a informar a geometria do botão porque o ambiente de testes não calcula o layout. Na branch, passaram 237 testes Vitest, 13 Playwright, build e lint. Ajustei o início de 16 parágrafos do registro para distinguir referências de títulos Markdown.

**Pendências** — Conferir a rodada integrada com o novo commit da #449. A rodada do checkpoint 16 corresponde ao código anterior à revisão do teclado. O roteiro de aparelhos físicos ainda está pendente.

**Próxima ação** — Rever o resultado integrado e os checks dos commits, validar a documentação localmente e abrir a PR de #437 contra main. Ao retomar depois dela, seguir o cenário isolado da #424 registrado no checkpoint 16.

## 18 · resultado integrado e entrega da continuidade

Em PR · #437 · [PR #450](https://github.com/Daniellima2308/Space-Truck/pull/450) · `docs/checkpoints-beta` · abertura em `f8cc248ff9` sobre `fda2c1d5c9`. Os 13 PRs estavam abertos, sem merge, com os respectivos commits e vínculos de issue verificados. Na comparação com a base, esta branch altera só este documento. O lint, o build e `git diff --check` passaram antes da abertura.

Com a revisão `80a156d894` da #449, a cópia temporária das 12 entregas passou em 1.638 testes Vitest (130 arquivos), 17 Playwright, 5 Node, build, lint, Arch-contract e Biome em 411 arquivos. Cobertura de 74,73% das linhas e 69,23% das ramificações. A #449 tinha 24 execuções bem-sucedidas no GitHub Actions, sem falha observada e com UI Tests pendente. A simulação local é descartável e não alterou a main.

**Pendências** — A #430 mantém 38 diagnósticos de tipos, 20 fora dos testes. Conferir os checks no último commit da #450. Continuam pendentes o Chromatic, a validação em aparelho, o estudo de retenção com usuários e os serviços externos da #432. Sem autorização para merge ou produção.

**Próxima ação** — Para retomar, ler a última entrada deste arquivo e conferir o SHA remoto da #450. O próximo risco P1 é a [#424](https://github.com/Daniellima2308/Space-Truck/issues/424). Em laboratório sem rede externa, medir envios e gravações de uma única despesa fictícia de R$ 37,50 sob toque duplo e resposta perdida, comparando com duas despesas intencionais iguais. Isolar a proteção da interface de qualquer alteração de persistência, banco ou regra financeira.

## 19 · reprodução da duplicidade no Diário de Gastos

Em PR na #450 · registro anterior `8663b8bdc0`, com 24 execuções bem-sucedidas no GitHub Actions e UI Tests pendente. A [#424](https://github.com/Daniellima2308/Space-Truck/issues/424) registra ChatGPT (Codex) em `fix/diario-envio-unico`, base `fda2c1d5c9`. Instalação limpa e build da base concluídos. O ensaio Playwright local com respostas simuladas após 800 ms reproduziu duas linhas de R$ 37,50 e total de R$ 75,00 depois de um único clique duplo. Quando o servidor simulado registrou a despesa e devolveu 504, o formulário sumiu. O teste novo está em preparação em `tests/e2e/personal-expenses.spec.ts`.

**Pendências** — Impedir submissões concorrentes na tela. O método atual encerra tanto casos de erro quanto gravações confirmadas com o mesmo retorno. Não tratar o caso de rede sem confirmação como recusa garantida. Nenhuma mudança no banco ou na fila.

**Próxima ação** — Separar o retorno de validação, gravação, fila e incerteza. Preservar o rascunho, permitir consultar a lista sem reenviar e validar o controle com duas despesas intencionais iguais. Confirmar os testes e a versão da PR antes de considerar o escopo de interface coberto.

## 20 · proteção do formulário e revisão em tela estreita

Referência #424 · `fix/diario-envio-unico` · [commit cb491cfb61](https://github.com/Daniellima2308/Space-Truck/commit/cb491cfb618bb8f0e1be710573e75bb0013e2970). O formulário bloqueia envio simultâneo, diferencia validação, fila local, gravação e incerteza. Um resultado incerto mantém os dados visíveis num rascunho desta tela com consulta à lista e suporte. As chamadas de gravação, o banco e a fila permanecem como na base. Antes, falharam 2 de 3 cenários de navegador. Após o ajuste, passaram o toque duplo, o retorno 504 com consulta sem reenvio, duas despesas intencionais e um só item offline. Rodada dirigida de 32 testes Vitest aprovada, incluindo resposta tardia ao trocar de viagem. Build e lint passaram. Ensaio visual em Chromium de 320 e 390 px, claro e escuro. Um aviso sobreposto e o Bino cobriam controles em tela estreita. Após reposicionamento, o teste verifica se a ação de descarte fica acima do Bino em 320 × 640.

**Pendências** — A proteção só vale no formulário montado. O rascunho é temporário. Não há reconciliação por identificador entre reaberturas, abas ou repetição do transporte. Nenhum teste físico. A #424 permanece aberta.

**Próxima ação** — Verificar a suíte completa da branch e o ensaio combinado das 13 entregas. Abrir ou conferir a PR do commit acima com Refs #424. Revalidar as revisões e os checks da #450 e do diário. Registrar a fronteira entre proteção local e garantia de gravação única.

## 21 · validação do diário e reprodução de reenvio pelo transporte

Em PR · [#451](https://github.com/Daniellima2308/Space-Truck/pull/451) · #424 · `fix/diario-envio-unico` · `cb491cfb61` sobre `fda2c1d5c9`. Passaram build, lint, 1.624 testes Vitest e 15 Playwright da branch. Encontradas 22 execuções bem-sucedidas no GitHub Actions, inclusive CI e Sonar, e uma execução cancelada de Danger substituída por outra bem-sucedida. O aviso sobre credenciais do teste refere-se ao acesso fictício interceptado em localhost. Não há chave de serviço nesse teste.

O ensaio combinado das versões do checkpoint 16, com #449 em `80a156d894` e #451 em `cb491cfb61`, passou em instalação limpa, 5 testes Node, 1.642 Vitest (131 arquivos), 21 Playwright, build, lint, Arch-contract e Biome em 413 arquivos. Cobertura local de 10.615/14.137 linhas (75,08%) e 69,41% das ramificações. O TypeScript ainda relata 38 diagnósticos, sem novos por arquivo e código em relação à rodada anterior. A [#452](https://github.com/Daniellima2308/Space-Truck/issues/452) separa tamanho de arquivos gerados de volume transferido por tela.

**Risco P1 reproduzido no commit da PR** — Em 3 de 3 execuções no Chromium com um toque, o servidor local recebeu o POST, gravou a despesa e encerrou a conexão sem resposta. Houve uma chamada observada no JavaScript e duas gravações fictícias no servidor, com total incorreto de R$ 75,00. O formulário já bloqueia dois toques e trata retorno 504, mas não controla a repetição abaixo da aplicação. Nenhum dado real foi usado.

**Pendências** — A #424 continua bloqueadora para o beta. Faltam identidade estável, reconciliação por conta e viagem e recuperação após reabertura. Não liberar merge. Faltam também aparelho real, UI Tests, #430 e #432. O Sourcery informou limite mensal. O CodeRabbit não iniciou revisão automática. Não acionar Gitar ou comprar créditos.

**Próxima ação** — Testar a mesma interrupção em laboratório descartável com um identificador por operação e unicidade no servidor simulado. Confrontar com dois lançamentos legítimos. O escopo da #451 não inclui mudança no envio ao Supabase. Conferir autorização explícita antes de alterar essa integração, registrar a decisão e manter a #424 aberta até comprovar a recuperação.

## 22 · identificador único no laboratório PostgreSQL

Em PR · [#450](https://github.com/Daniellima2308/Space-Truck/pull/450) · `docs/checkpoints-beta` · registro anterior `eb05fe0a08`. O ambiente foi reiniciado. Restaurei o clone canônico ausente a partir da main `fda2c1d5c9`, conferi o documento remoto e restaurei a [#451](https://github.com/Daniellima2308/Space-Truck/pull/451) em `fix/diario-envio-unico` · `cb491cfb61`. Instalação limpa, build e `git diff --check` passaram. O GitHub indicava 32 execuções bem-sucedidas para esse commit da #451, sem falha ativa observada e com UI Tests pendente.

Ensaio de #424 em Chromium e PostgreSQL 17.12 local descartável, encerrado ao final. Usei o trecho de `20260227013548_d42c7875-3145-4381-ac9e-53083d5c82d5.sql` que cria `personal_expenses` com chave primária e políticas de usuário, viagem fictícia e uma função de identidade simulada. O servidor de laboratório recebeu o pedido, aguardou 800 ms, gravou e interrompeu a conexão antes da resposta. No controle, o servidor atribuiu identificadores distintos. Na variante, o instrumento de teste incluiu um UUID no corpo antes de o navegador enviar o POST. O servidor de teste simulou conflito 409 para uma chave já gravada.

| Cenário | Envios observados no JS | Pedidos recebidos | Linhas no banco | Total |
| --- | --- | --- | --- | --- |
| Controle com perda de resposta | 1 | 2 | 2 | R$ 75,00 |
| ID por operação e perda de resposta, 3 de 3 repetições | 1 | 2 | 1 | R$ 37,50 |
| Dois lançamentos iguais intencionais | 2 | 2 | 2 | R$ 75,00 |

Em todas as cinco execuções a segunda conta simulada viu zero linhas da primeira. Nos três retornos de conflito o app permaneceu com o rascunho. O identificador foi injetado apenas no teste. Não alterei o código da #451, o serviço remoto, a fila ou a produção.

**Pendências** — O resultado prova que o identificador evitou duplicidade nesse laboratório. Não comprova confirmação automática, recuperação após reabrir nem equivalência com o serviço real. A #424 continua P1. O identificador e o contrato de confirmação no cliente precisam de autorização específica para alterar a integração. Não tratar conflito isolado como prova de sucesso.

**Próxima ação** — Conferir primeiro se houve autorização para a etapa de escrita da #424. Se autorizada, criar PR separada, preservar o identificador entre tentativas e validar conta, viagem e campos antes de reconhecer a gravação. Sem essa autorização, continuar com ensaio local de reconciliação, incluindo resposta tardia, conta e viagem diferentes, campos divergentes e leitura indisponível. A #425 é a pendência independente de data local. Não repetir a análise geral.

## 23 · confronto de dados antes de confirmar a gravação

Referência #424 · teste de laboratório, separado da implementação da [#451](https://github.com/Daniellima2308/Space-Truck/pull/451) · `fix/diario-envio-unico` · `cb491cfb61`. Registro anterior `4c0c05545d` na `docs/checkpoints-beta` (#450). Foram aprovadas 15 verificações no PostgreSQL 17 descartável. Duas conexões disputaram a mesma chave. A segunda aguardou a primeira e o reenvio não acrescentou linha. Enquanto a primeira transação estava aberta, a consulta ficou pendente. Após a confirmação, outra conexão encontrou a gravação original.

No modelo ensaiado, uma leitura sem linha ou indisponível não confirmou o lançamento. Trocas de conta e de viagem invalidaram o contexto. Alterar viagem, valor, descrição, categoria ou data mantendo a chave não confirmou o rascunho. A segunda conta viu zero linhas. Total com uma identidade de operação de R$ 37,50 e com duas identidades de R$ 75,00. O teste usou uma falha de leitura simulada e um comparador experimental, sem alterar a integração. O banco local foi desligado.

**Pendências** — A #451 ainda não contém o identificador nem o comparador. A consulta atual de repetição offline em `offlineSync.ts` confere ID e usuário. Confirmar também a viagem e os campos da operação exige uma alteração específica. Ainda falta autorização para a integração e prova de persistência entre reaberturas.

**Próxima ação** — Enquanto a alteração da integração da #424 aguarda autorização, retomar a [#425](https://github.com/Daniellima2308/Space-Truck/issues/425). O laboratório fixado em 29/12 às 22h30 de São Paulo comprovou que o Diário sugeria 30/12. O mesmo cálculo em UTC foi localizado em `ExpenseTab.tsx` e `FuelTab.tsx`. Isolar a data sugerida na interface, manter as datas de edição e não reescrever lançamentos.

## 24 · calendário local dos três formulários

Referência #425 · base `fda2c1d5c9` · continuidade anterior `609c813da2` na #450. O [commit d17d5e0806](https://github.com/Daniellima2308/Space-Truck/commit/d17d5e080662ec700c4b6ca2f747821a2cf033a6) da [#451](https://github.com/Daniellima2308/Space-Truck/pull/451), branch `fix/diario-envio-unico`, corrige a data sugerida ao abrir o Diário. O teste inicial manteve 30/12 ao abrir o formulário em 31/12. O teste corrigido preserva 29/12 na gravação mesmo após a virada do ano e sugere 01/01 no próximo lançamento. O teste offline confere a data manual na fila. Passaram 16 Playwright, 32 Vitest dirigidos, build e lint nessa branch.

Em `fix/data-local-viagem` · [c151e1fcc8](https://github.com/Daniellima2308/Space-Truck/commit/c151e1fcc8f558a10e8ee858fbe00ec078833755) · `ExpenseTab.tsx`, `FuelTab.tsx` e seus testes. Antes da correção, 4 de 22 testes falharam no horário de São Paulo, na virada do ano e no dia 29 de fevereiro. Agora a sugestão usa o calendário do aparelho ao montar o formulário e mantém o valor recebido na edição. Os mesmos 22 testes passaram nos fusos America/Sao_Paulo, America/Manaus, America/Rio_Branco, UTC e Asia/Tokyo. Build e 11 Playwright passaram. Nenhum registro existente foi reescrito.

**Pendências** — Concluir o lint e a suíte completa da segunda branch, conferir o ensaio integrado das 14 entregas e os checks remotos. A gravação de #424 continua sem a garantia do laboratório. Não houve autorização específica para alterar a integração.

**Próxima ação** — Abrir ou conferir a PR de `fix/data-local-viagem` com referência à #425. Confirmar o último SHA da #451 e o da nova PR. Verificar a simulação conjunta e comparar os diagnósticos de tipos com #430. Salvar o resultado e o atalho de retomada no fim deste arquivo.

## 25 · datas, reconexão e estado final das 14 entregas

Em PR · 30/12/2026 · #437 · [#450](https://github.com/Daniellima2308/Space-Truck/pull/450) · `docs/checkpoints-beta` · versão anterior `98da3d68b4` · main verificada `fda2c1d5c9`. Para reconstituir o conjunto, manter as primeiras 11 linhas do checkpoint 16 e usar as três referências abaixo. A documentação tem PR própria. Não houve merge.

| Issue e PR | Branch | Commit e evidência |
| --- | --- | --- |
| #448 · [#449](https://github.com/Daniellima2308/Space-Truck/pull/449) | `fix/px-navegacao-e-busca` | [80a156d894](https://github.com/Daniellima2308/Space-Truck/commit/80a156d8943d78abd873555789bf5f59db02b347) · posição visível do Bino e duas teclas de seta |
| #424 e #425 · [#451](https://github.com/Daniellima2308/Space-Truck/pull/451) | `fix/diario-envio-unico` | [b03e49c564](https://github.com/Daniellima2308/Space-Truck/commit/b03e49c564900a044a66744bd6eaf352e6fb58c3) · 33 Vitest dirigidos, 16 Playwright, build e lint. Após consultar, o motorista pode comparar o rascunho com a lista. Uma leitura de lista vazia ou com outro gasto igual não confirma a gravação, por isso a tela não descarta automaticamente. |
| #425 · [#453](https://github.com/Daniellima2308/Space-Truck/pull/453) | `fix/data-local-viagem` | [b171ec9e86](https://github.com/Daniellima2308/Space-Truck/commit/b171ec9e86e4881f96c1692df913b0a6aa6b9458) · 1.626 Vitest, 11 Playwright, build e lint em `c151e1fcc8`. O último commit só adicionou uma etapa ao CI. Extraí e executei os comandos do YAML na branch e na cópia integrada, com 22 testes aprovados por fuso em São Paulo e Tóquio. |

Reconexão no Chromium local, fuso America/Sao_Paulo, Service Worker ativo e servidor simulado. Em 31/12 às 22h30 o Diário sugeriu 31/12. Escolhi 29/12 e toquei duas vezes sem sinal. Antes da reconexão havia um item na fila e nenhuma gravação no servidor. Ao reconectar às 00h05 de 01/01, a fila esvaziou, o servidor recebeu uma única despesa de R$ 37,50 com a data de 29/12 e o mesmo ID da fila, e a lista exibiu uma linha. Na primeira montagem do ensaio a sessão fictícia expirava antes da simulação. Ajustei apenas a validade da sessão de teste. Esse cenário é diferente do corte da conexão após gravar descrito no checkpoint 21.

Cópia temporária das 14 entregas sobre a mesma base, com arquivos revisados conferidos contra os commits. Passaram 5 Node, 1.649 Vitest em 131 arquivos, 22 Playwright, build, lint, Arch-contract e Biome em 413 arquivos. LCOV local de 10.605/14.143 linhas (74,98%) e 69,36% das ramificações. A checagem `tsc -p tsconfig.app.json --noEmit --pretty false` continuou com 38 diagnósticos na #430, 20 fora dos testes, sem novos por arquivo e código. Não há aprovação para merge ou validação física.

**Pendências** — A #424 continua P1. O protótipo dos checkpoints 22 e 23 ainda não integra o app. O rascunho em memória pode ser perdido ao sair e o transporte pode repetir uma gravação online. Conferir os checks remotos no SHA atual de #450 e #453. O Chromatic continua pendente e os comentários não foram marcados como resolvidos. Validar #425 em aparelho físico e em ciclos de reconexão de despesa e abastecimento. Outras pendências seguem no mapa do checkpoint 15.

**Próxima ação** — Conferir o HEAD de #450, #451 e #453 e os comentários posteriores a este registro. Retomar a #424 pela decisão de autorização específica para a integração no cliente. Se autorizada, usar branch isolada e validar a identidade por lançamento, a reconciliação dos campos e a recuperação ao reabrir. Sem autorização, manter essa parte no laboratório e seguir as verificações locais da #425 e o diagnóstico de interface da #426. Não editar produção nem fazer merge.

## 26 · Confirmações e escolhas no app

Retomada em 30/12 no código oficial, base fda2c1d. Daniel autorizou continuar #424 no cliente, sem alterar o banco em produção. Registrei #454 em fix/confirmacoes-space-truck e #455 em fix/selecoes-space-truck. Busca no código encontrou 10 confirmações em 8 arquivos e 5 seletores do navegador. Dependências instaladas com npm ci. Primeira troca das confirmações local, ainda sem validação.

**Pendências** — Validar cancelamento e confirmação, seletores, prevenção de lançamento duplicado #424. Preservar permissões e arquivos sob controle do sistema.

**Próxima ação** — Testar as telas da #454 e salvar o código na branch antes de avançar.

## 27 · Dez confirmações do Space Truck

Issue #454, PR #456, fix/confirmacoes-space-truck em 72c0c6578, base fda2c1d. Substituí as dez confirmações nativas e o exemplo do catálogo. Build e lint de código, CSS e Markdown passaram. Vitest 107/107. Playwright 4/4 em 320 px claro com movimento reduzido e 390 px escuro com animação, Escape, foco em Cancelar e só uma exclusão simulada. Corrigi uma corrida no teste, que consultava o resultado antes do fim da animação.

**Pendências** — Revisar CI no commit e validar Voltar no Android físico. #455 em fix/selecoes-space-truck, depois #424 na PR #451. Não tocar em produção, permissões ou seleção de arquivos.

**Próxima ação** — Migrar as opções de carga, eixos, categoria de viagem e comunidade. A categoria do diário será ajustada na própria #451 para evitar editar a mesma linha em duas PRs.

## 28 · Escolhas de viagem, frete e Space PX

Issue #455, PR #457, fix/selecoes-space-truck em de1ce30eb. Quatro listas migradas. Mantidas a sugestão da categoria e a escolha manual. Voltar prioriza a lista. Vitest 25/25 incluindo destino da postagem fictícia, Playwright 2/2 em 320 e 390 px testando toque, teclado e cancelamento. Build, ESLint dos arquivos e git diff --check passaram.

**Pendências** — #456 revisão automática apontou fechamento indesejado por referência nova com dados iguais. Quinta lista ficará em #451 junto com o tratamento da #424. Aparelho real e CI pendentes.

**Próxima ação** — Ajustar o contexto de confirmação na PR #456 e validar uma atualização dos dados com e sem alteração do saldo.

## 29 · Dados atualizados durante uma confirmação

PR #456 de #454, fix/confirmacoes-space-truck em cdb79ac51. Corrigi o fechamento indesejado da pergunta quando os dados são recarregados sem mudança. A pergunta expira se o valor ou os dados de quitação mudarem. Vitest 108/108, Playwright 2/2, ESLint dos arquivos e build passaram. Etapa do cliente registrada na #424, PR #451 em b03e49c56.

**Pendências** — Garanti apenas a mudança do app em branch. Revisar CI, conferir aparelho real e concluir quinta lista e proteção do diário. Sem merge ou produção.

**Próxima ação** — Continuar fix/diario-envio-unico a partir de b03e49c56. Testar reabertura, queda de conexão, isolamento, reenvio e dois gastos intencionais iguais.
