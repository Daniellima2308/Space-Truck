# Stack de revisores do Space Truck — as 9 categorias

Este documento é o mapa atual da esteira de revisão: o que cobre cada uma
das 9 categorias pedidas pelo Daniel, o que já existia, o que esta ampliação
acrescentou e o que ainda depende de ação manual dele (desinstalar apps e
ativar dashboards que só o dono consegue).

Princípio: redundância proposital. Quando dois revisores dizem a mesma
coisa, é sinal de que tem caroço nesse angu — não é duplicação à toa.
Onde a redundância NÃO vale, está marcado: um só visual (Chromatic),
um só linter (ESLint, sem Biome) e CodeQL só no default setup.

## Regra geral: só PR pronta, comentário sempre

Todo workflow novo desta esteira só roda em PR pronta
(`github.event.pull_request.draft == false`, nos tipos `opened`,
`reopened`, `ready_for_review` e `synchronize`). Rascunho não gera
comentário de revisor. E todo revisor de IA comenta mesmo sem achados —
ninguém precisa pedir a revisão com `@bot` ou chamar o Muse.

Ferramentas que só geram check/SARIF (CodeQL, Semgrep, Zizmor) não
comentam PR limpa por desenho: o sinal delas é o check verde e a aba
Security, não um comentário.

## 1. Segurança e autorização

| Ferramenta | Como roda | Status |
| --- | --- | --- |
| CodeQL | Default setup do GitHub (sem workflow) | Ativo — ver abaixo |
| Semgrep OSS | `.github/workflows/semgrep.yml` (`p/typescript` + `p/security-audit`, SARIF) | Novo nesta esteira |
| SonarQube Cloud | `sonar.yml` + app | Ativo |
| Codacy | App | Ativo |
| Gitleaks | `.github/workflows/gitleaks.yml` (v3, upgrade da v2 na Onda 1, warning-only) | Ativo |
| GitGuardian | App | Ativo |
| Zizmor | `.github/workflows/zizmor.yml` (action v0.8.1, CLI 1.33.1, SARIF — upgrade da v0.2.0 na Onda 1) | Ativo |
| OpenSSF Scorecard + actionlint | Workflows | Ativos |
| Gemini review / PR-Agent | Workflows próprios, com foco em Supabase, Auth, RLS e segredos | Ativos |

### CodeQL: default setup, sem workflow — de propósito

O CodeQL já está ativo via **default setup do GitHub**. Não existe
`.github/workflows/codeql.yml` neste repo, e não deve ser criado:
default setup e workflow avançado **não podem coexistir** — ativar um
desabilita o outro e bloqueia uploads de análise via API. Se um dia
for preciso query customizada ou config de paths, a migração para o
avançado precisa ser feita nas configurações do repositório primeiro
(desligar o default setup) e só depois commitar o workflow.

## 2. Integridade dos dados

Cobertura existente, sem lacuna segura para inventar check novo nesta PR:

- **Migrations com pgTAP**: testes em `supabase/tests/database/`
  (`space_px_foundation`, `finish_trip_rpc`, `private_receipts`,
  `mural_likes_policy`, `edge_function_rate_limit`) validam tabelas,
  RLS e RPCs antes do merge.
- **Deploy de migrations**: workflow `deploy-supabase-migrations.yml`
  só aplica em produção com confirmação explícita do Daniel
  (`confirm_production: APPLY`) e fonte imutável.
- **Supabase health**: `supabase-health.yml` (agendado) verifica a Data
  API pública; `verify.yml` roda build, lint e testes em toda PR.
- **Isolamento entre contas**: testes de `AppContext` cobrem
  isolamento de dados por usuário; o PR-Agent e o Gemini têm instrução
  explícita de revisar Supabase/Auth/RLS em toda PR.

Nenhum workflow novo de dados foi criado aqui: tocar em migrations,
produção ou Edge Functions sem pedido explícito está fora do escopo,
e um check de banco real em PR exigiria segredo de banco descartável
que o repo não tem.

**Onda 1 (2026-12-11):** o Squawk entrou aqui e mudou isso — ver abaixo.

- **Squawk** (`.github/workflows/squawk.yml`, novo na Onda 1,
  warning-only): linter de migrations PostgreSQL em
  `supabase/migrations/*.sql` — `DROP COLUMN`, `DROP TABLE`,
  `CREATE INDEX` sem `CONCURRENTLY`, campo NOT NULL sem default.
  Comenta as violações na PR. É a única ferramenta da esteira que
  protege a migration antes do merge; o pgTAP testa o banco, mas
  não o risco da migration.

## 3. Arquitetura e lógica de negócio

- **PR-Agent** (`.pr_agent.toml`): instruções extras pedem revisão de
  arquitetura, separação dados derivados/UI, regras de frete, viagem,
  custos e lucro, e testes quando a mudança toca lógica ou fluxo crítico.
- **Gemini review**: mesmo foco, com `AGENTS.md` como fonte.
- **CodeRabbit / Sourcery / Gitar**: vozes adicionais de IA no diff.
- **Knip** (`knip.yml`, warning-only): acha código morto e exports sem
  uso — sintoma de arquitetura que apodreceu.
- **Reviewpad / Labeler**: labels de tipo, área, risco e tamanho.

**Onda 2 (2026-12-11):** o Dependency Cruiser entrou aqui.

- **Dependency Cruiser** (`.github/workflows/dependency-cruiser.yml`,
  novo na Onda 2, warning-only): guarda de arquitetura em
  `.dependency-cruiser.js` — dependência circular, arquivo órfão e
  fronteiras de camada (tela não importa o `supabaseClient` direto,
  `src/lib` não importa de `src/pages`, `src/domain` não importa de
  UI/dados). O ESLint tem regras de import parciais e o Knip acha
  código sem uso, mas nenhum impõe fronteira de arquitetura nem
  detecta ciclo.

## 4. Testes funcionais e regressões

- **CI** (`ci.yml`): lint, build, testes com cobertura, upload Codecov.
- **Verify** (`verify.yml`): build + lint de qualidade + testes, com
  teste dos safeguards do review do Gemini.
- **Playwright smoke** (`playwright-smoke.yml`): app builda, sobe e
  carrega a tela inicial sem tela branca.
- **UI health** (`ui-health.yml`): acessibilidade crítica na tela inicial.
- **Lighthouse** (`lighthouse.yml`): performance e práticas da página.
- **Codecov**: cobertura de patch (60%) e de projeto; comenta na PR.

**Onda 2 (2026-12-11):** o Stryker entrou aqui.

- **Stryker** (`.github/workflows/stryker.yml`, novo na Onda 2,
  warning-only): mutation testing com Vitest (`stryker.config.mjs`,
  escopo inicial estreito: `freightStatus.ts`, `calculations.ts` e
  `domain/operation/financialSummaries.ts`, `break: 30`). Ele muda o
  código de propósito e vê se os testes pegam — é a única forma de
  saber se os testes são bons ou só passam. Na PR roda só os arquivos
  de `src/lib`/`src/domain` mudados nela. O Codecov mede cobertura
  (quanto código os testes tocam); o Stryker mede se os testes
  detectam bug.

### Coveralls — próximo passo, não nesta PR

Segunda voz de cobertura ao lado do Codecov foi avaliada e **não**
ativada aqui: o app precisa de token de repositório e não há evidência
de um secret `COVERALLS_REPO_TOKEN` no repo. Não inventar token.
Próximo passo: o Daniel confirma se quer o Coveralls (grátis para
repo público) e, se sim, cria o secret e abre PR só com o workflow
de upload de cobertura.

## 5. Revisão contextual por IA

| Revisor | Como roda | Modelo/custo |
| --- | --- | --- |
| Gemini review | Workflow próprio `gemini-review.yml` | Chave Gemini gratuita (secret existente) |
| PR-Agent | Workflow próprio `pr-agent.yml` | Gemini 3.5-flash-lite + fallback 3.8-flash, chave gratuita |
| CodeRabbit | App | Grátis para repo público |
| Sourcery | App | Grátis para repo público; cota de 10.000 linhas/mês (estoura — volta dia 26) |
| Gitar | App | Grátis para OSS (precisa licença OSI + aprovação) |
| ChatGPT Codex | App | Mantido em teste — ver abaixo |
| Octopus Review | App | Mantido em teste — ver abaixo |

Config do PR-Agent: `.pr_agent.toml` (pt-BR, `persistent_comment=true`,
máximo 8 achados, foco em Supabase/RLS, segurança e UX de caminhoneiro).
`auto_describe` e `auto_improve` desligados: o Sourcery já resume a PR
e o `/improve` dobraria chamada e ruído. Comandos manuais continuam
disponíveis por comentário (`/review`, `/ask`).

### Removidos (pagos ou sem crédito)

| Ferramenta | Motivo |
| --- | --- |
| Kody / Kodus | Erro 402 do OpenRouter em todas as PRs recentes (Claude Opus 5.5 sem crédito) |
| Qodo Merge (hospedado) | Pausado, pede assento pago — substituído pelo PR-Agent self-hosted |
| Bito | Plano grátis só resume PR; review linha a linha é pago — `.bito.yaml` apagado |

**Atenção:** remover do código e da documentação não desinstala o app.
O Daniel precisa desinstalar Kody e Qodo Merge hospedado em
Settings → Installed GitHub Apps, no repositório. Enquanto um app
removido estiver instalado, ele pode continuar comentando falha de crédito.

### Mantidos em teste — Codex e Octopus (falha por limite na #282)

Codex e Octopus **não** foram removidos. Na PR #282 os dois
comentaram, mas só para dizer que não revisaram:

- **ChatGPT Codex**: review `Failed` + "You have reached your Codex
  usage limits for code reviews" — falhou porque bateu no limite de
  uso, não porque quebrou de vez. Quando o limite renovar, volta a
  revisar sozinho.
- **Octopus Review**: "Your organization is out of credits" na #282
  (e sem créditos nas PRs #275/#276) — também é limite/crédito
  temporário, não definitivo.

Teste: na próxima PR pronta, depois da renovação do limite, conferir
se os dois voltam a revisar de verdade. Se continuarem só comentando
falha de limite/crédito, aí serão removidos. Para o Octopus há ainda
a alternativa BYOK abaixo, sem comprar crédito.

## 6. Dependências

- **Dependabot** (npm, semanal) + **Renovate** (GitHub Actions):
  divididos para não duplicar PR da mesma lib.
- **Dependency Review** (`.github/workflows/dependency-review.yml`,
  novo): bloqueia PR que traz dependência com CVE alta ou crítica e
  comenta o resumo mesmo sem achados.
- **Snyk / Socket**: apps de segurança de dependências e supply chain.

## 7. Qualidade e manutenibilidade

- **SonarQube Cloud**: qualidade, cobertura do código novo (80%) e
  Quality Gate.
- **Codacy**: qualidade agregando linters.
- **DeepSource**: config `.deepsource.toml` existe, mas o app precisa
  ser ativado no dashboard — ver "Ativação manual" abaixo.
- **Knip** (`knip.yml`, warning-only): código morto.
- **Bundle size** (`bundle-size.yml`, informativo): comenta o tamanho
  do JS/CSS gerado em `dist/assets` e avisa se passar do orçamento
  (total 2600 kB / maior arquivo 2200 kB, calibrado com o build da main
  em 2026-12-11: 2510 kB / 2140 kB). Não reprova a PR até o
  orçamento ser calibrado com o tamanho real.

## 8. Regressão visual

- **Chromatic** (`chromatic.yml`): testes visuais do Storybook.
  É o único visual da esteira — nada de Percy, Happo ou Argos junto,
  para não virar 3 aprovações por mudança.
- **Danger JS**: pede preview/print/Storybook em PR que toca UI.

## 9. Padronização

- **actionlint** (`actionlint.yml`): valida os workflows — incluindo
  os novos desta PR.
- **yamllint** (`yamllint.yml`): YAML fora de Actions.
- **semantic-pr** (`semantic-pr.yml`): título de PR no padrão.
- **Reviewdog ESLint** (`reviewdog-eslint.yml`): achados de ESLint
  inline no diff. É o único linter — nada de Biome junto com ESLint.
- **Danger JS** (`danger.yml` + `.github/dangerfile.cjs`,
  warning-only): higiene da PR — tamanho, seções do template,
  validação descrita, mudança sensível explicada. Agora comenta
  também em PR limpa (mensagem incondicional com arquivos e linhas),
  para ninguém precisar perguntar se a conferência rodou.
- **Labeler / Release Drafter**: labels por arquivo e rascunho de release.

## Ativação manual — só o Daniel consegue

Estes são apps/dashboards: não dá para "instalar por PR". Passo a
passo para cada um, todos com plano grátis confirmado para repo público:

### DeepSource (reativar)

1. Abrir o dashboard em app.deepsource.com e entrar com o GitHub.
2. Confirmar que o GitHub App DeepSource está instalado no
   `Daniellima2308/Space-Truck` (Settings → Installed GitHub Apps).
3. Ativar o repositório no dashboard (o `.deepsource.toml` já está
   na `main`).
4. Confirmar que o autor das PRs é Member/Admin do time DeepSource
   (regra vigente desde fev/2026).
5. Abrir uma PR de teste e conferir o report card + comentários inline.

Custo: grátis para open-source, até 1.000 PRs/mês. Ressalva: a
DeepSource foi adquirida pela Harness em 09/09/2026; o produto segue
igual por enquanto.

### Ellipsis (novo revisor de IA)

1. Abrir ellipsis.dev e instalar o GitHub App no repositório.
2. Confirmar na primeira PR pronta que ele comenta (testar com uma
   PR de código limpo para ver se comenta mesmo sem achados).
3. Se gerar ruído, ajustar o perfil no painel antes de remover.

Custo: grátis ilimitado para repositórios públicos.

### Octopus via BYOK Gemini (reativar sem crédito)

1. No painel do Octopus, trocar o provedor de créditos por BYOK
   (bring your own key) e informar a chave do Gemini.
2. Confirmar na próxima PR pronta que o review volta a aparecer.
3. Se o painel não oferecer BYOK, manter instalado e aguardar a
   renovação do limite — não vale comprar crédito só para ele.

### Gitar (opcional)

1. Criar uma `LICENSE` com licença OSI no repo (hoje não há uma).
2. Solicitar o plano gratuito para OSS no site do Gitar e aguardar
   aprovação.
3. Só então instalar o app e validar na primeira PR.

### Greptile / Korbit (só depois, um por vez)

Grátis para OSS mediante aplicação, com teto baixo no plano
gratuito. Ativar só depois de medir o ruído dos 5 revisores de IA
já ativos — mais voz nem sempre é mais sinal.
