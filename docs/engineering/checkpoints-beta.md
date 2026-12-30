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

#419 · PR #438 · `feat/movimento-e-carregamento` · `8011ce98d0` · Em PR. As rotas sob demanda têm espera contextual. O progresso real chega ao leitor de tela. Os testes verificam que o acesso pendente não revela o conteúdo interno. Lint, build, 1.624 testes Vitest, 11 Playwright e Storybook passaram. O Storybook precisou de um adaptador local de rede. No Chromium a 360 px, com 1,9 s de atraso, conferi os temas claro e escuro e a preferência de movimento reduzido.

**Pendências** — Aparelho físico e estados locais por tela na #423. Rever os apontamentos de parsing de exemplos na #434, cobertura TSX na #435 e medição de tempo na #436.

**Próxima ação** — Executar #420 em `fix/alertas-no-momento-certo` usando o alerta de manutenção como condição. Em seguida, #421 e as correções de revisão.

## 03 · permissão de manutenção

#420 · PR #440 · `fix/alertas-no-momento-certo` · `2af6d5c015` · Em PR. Nenhuma consulta sem um alerta. Pedido ao sistema por toque e alerta preservado após recusa. Passaram 56 testes Vitest, 11 Playwright, lint e build. O ensaio de permissão com dados fictícios conferiu o fluxo em 320 e 390 px, claro e escuro.

**Pendências** — Permissão real no Android. O ensaio revelou a exportação fora dos limites e o atalho sobre a ação de viagem em tela estreita. Registrar a solução em #439, sem misturar com #420.

**Próxima ação** — Retomar #421 na branch `feat/primeiro-frete-sem-login`. Depois #439 e revisões das PRs. Preservar as regras de cálculo e a escolha de transferir números.
