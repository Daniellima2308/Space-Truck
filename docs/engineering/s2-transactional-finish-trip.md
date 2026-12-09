# S2 — Encerramento transacional de viagem (issue #245)

- **Branch:** `s2/245-transactional-finish-trip` (a partir da main `d4fb771`)
- **Gate:** S0 encerrado pela revisão independente Muse em 2026-12-08 (comentário na issue #254; adendo na página Notion de auditoria; relatório `independent-review-s0-full.md` no workspace do agente)
- **Regras:** trabalho isolado por branch e PR; #246 intacta; nenhum merge sem validação completa e sem autorização específica do Daniel para aquele merge; nenhuma alteração de produção, migration aplicada, Edge Function ou variável de ambiente nesta etapa sem decisão explícita.

## Objetivo

Transformar o encerramento de viagem — hoje 3 chamadas PostgREST sequenciais sem transação nem checagem de erro (`useTripMutations.ts:212-243`, main `d4fb771`) — numa operação atômica com recibo de idempotência, revisão de concorrência e ordem de lock definida, estendendo o mesmo contrato a transições de frete, odômetro, abastecimento, despesa e manutenção.

## Base reutilizada (sem duplicação)

Os seis protótipos da issue #245 foram portados integralmente do laboratório `fe3ccb5` para `supabase/tests/prototypes/` nesta branch, sem alteração de conteúdo:

- `finish_trip_lab.sql`, `freight_transition_lab.sql`, `concurrent_operations_lab.sql`, `finish_trip_permissions_lab.sql`, `route_cache_replay_guard.sql`, `run_finish_trip_lab.py`

Os 33 cenários do laboratório (12 finish_trip + 10 permissões + 8 concorrência + 3 transição de fretes) são a suíte de aceitação da promoção para produção. Não replicar testes já comprovados: a suíte é reutilizada, e só cenários novos entram (fila offline real, UI, outras mutações, cliente antigo em produção, migração/rollback — ver lacunas G-1 a G-5 da revisão S0).

## Fatias (ordem)

### Fatia 1 — confirmação de escrita nas mutações restantes (esta PR, B-10)

Estende o padrão `confirmOperationalWrite` da #246 (helper portado de `src/lib/operationalFeedback.ts`) para as escritas que a #246 não tocou e que a revisão S0 confirmou sem nenhuma checagem:

- `useExpenseMutations.ts`: `addExpense`, `updateExpense`, `addPersonalExpense`, `updatePersonalExpense`, `deleteExpense`/`deletePersonalExpense` (via `handleExpenseDelete`).
- `useMaintenanceMutations.ts`: `addMaintenanceService`, `deleteMaintenanceService`.
- `helpers.ts` (`persistFuelingUpdate`): a confirmação por linha (`user_id` + `trip_id` + `.select("id")`, throw se 0 linhas) passa a valer também no caminho online, não só no replay offline — mesmo hunk do candidato `c16091a`, sem a parte de comprovantes.

Decisões desta fatia:

- **Inserts confirmam por `error`** (sem `.select`): o PostgREST devolve erro na falha de insert; o mock de testes e o cliente real tratam insert sem `.select` como resposta sem corpo. Updates/deletes confirmam por **linha** (`.select("id")` + exatamente 1 linha), porque 0 linhas afetadas é sucesso silencioso no PostgREST.
- **Falha de confirmação mostra toast de falha operacional e retorna sem `fetchData()` nem toast de sucesso.** Não lança exceção para o chamador: os hooks deste arquivo têm contrato `void` e nenhum chamador trata throw. O recibo/idempotência de fato fica para a fatia 2.
- **Sem mudança de regra de negócio, sem migration, sem Edge Function, sem comprovante.** A promoção de `receiptStorage.ts` (B-3) é trabalho separado, a partir do candidato `c16091a`.

Critério de aceite da fatia 1: `npm run build`, `npm run lint`, `npm test` verdes; testes novos `src/test/operationalFeedback.test.ts` e casos de confirmação em `AppContext.expenseMutations` / `AppContext.maintenanceMutations` passando; CI da PR verde.

### Fatia 2 — promoção da RPC `finish_trip` (B-7, B-8) — implementação em validação

- Branch isolada: `s2/245-finish-trip-rpc`; PR draft #263 empilhada sobre a branch da fatia 1 (#262).
- Migration candidata: `20261209001252_finish_trip_transactional_rpc.sql`. Cria `private.finish_trip_receipts`, role `st245_finish_writer` sem login/BYPASSRLS, políticas RLS próprias, grants por coluna e RPC `public.finish_trip` SECURITY DEFINER com `search_path=pg_catalog`.
- O RPC valida identidade, snapshot de viagem/veículo/odômetro, conjunto exato de trechos planejados e ativo, grava recibo idempotente, bloqueia na ordem veículo → viagem → fretes, e atualiza viagem/frete/odômetro atomicamente. Sem arrival KM, preserva odômetro e distância já registrada.
- Cliente online e replay offline chamam a mesma RPC; a fila preserva o ID da operação e o snapshot para retry. Erros não confirmados preservam a tentativa; mensagens são operacionais e não expõem detalhes SQL.
- A migration **não revoga DML legado**. Nenhuma decisão B-9 foi tomada; a fatia 4 continua bloqueada por decisão explícita do Daniel antes de qualquer revogação.
- Testes pgTAP verificam role, ownership, SECURITY DEFINER, ACL, RLS, isolamento do schema privado, grants mínimos e preservação de DML legado. Runner Python acrescenta cenários de atomicidade, replay, conflito de chave, rollback, isolamento, concorrência e encerramento sem KM de chegada.
- Workflow dedicado executa em Supabase local descartável, sem credenciais ou conexão remota. No head `f743ac7` (09/12/2026), o run [48222345079](https://github.com/Daniellima2308/Space-Truck/actions/runs/48222345079) concluiu **success**: `supabase test db` terminou com “All tests successful” (plano pgTAP de 17 asserções) e o runner Python passou os cinco grupos de integração.
- A cobertura atual inclui `invalid_odometer` com SQLSTATE `22023`, confirmando que viagem, frete, odômetro e recibo permanecem inalterados; a falha de constraint injetada continua usando `23514` para provar rollback integral e retry. Também passaram atomicidade, replay idempotente, conflito de payload, isolamento entre contas, concorrência com chave igual/diferente e encerramento sem KM de chegada.
- O teste `src/test/AppContext.tripMutations.test.tsx` foi corrigido para esperar `22023` em `invalid_odometer` (commit `ff2c9b9`). O runner PostgreSQL recebeu o cenário equivalente (commit `f743ac7`); o `23514` legítimo do teste de rollback foi preservado.
- Validação do head `f743ac7`: 21 check-runs — 18 success, 2 skipped, 1 neutral, zero failures. CI, Verify, Playwright, Lighthouse, UI health, Chromatic, SonarQube, Actionlint, Codecov, Codacy, Snyk, DeepScan, Socket e GitGuardian passaram. Preview Vercel está **READY**, embora o status agregado Vercel ainda apareça `pending`. `UI Tests` permanece `pending`: os builds Chromatic [566 (#262)](https://www.chromatic.com/build?appId=69dbe111b3e72541a7ee582e&number=566) e [596 (#263)](https://www.chromatic.com/build?appId=69dbe111b3e72541a7ee582e&number=596) mostram uma alteração visual não revisada em `Sheet: Hamburger Menu With Trigger`. O Chromatic atribui a captura a uma atualização de infraestrutura; a baseline passou de 1200×900 para 2400×1800. Nenhuma baseline foi aceita. O build também avisa que Chromatic CLI 16.3.0 está significativamente desatualizado. Este gate permanece aberto até revisão explícita da diferença.
- PR #262 (head `7564415`) tem 26 check-runs: 23 success, 1 skipped, 1 cancelled e 1 neutral, sem falhas. CI/Verify e demais workflows concluídos; preview Vercel READY e status agregado Vercel/UI Tests ainda pending. Continua draft.
- Revisão independente informada pelo Daniel: #262 **APROVADA**; #263 **APROVADA COM RESSALVAS** (R-1 a R-5). A API do GitHub ainda não registra aprovação formal nem threads resolvidas; Octopus ficou neutral por a PR permanecer draft.
- Preflight de produção em 09/12, somente leitura: 28 migrations remotas aplicadas até `20260504233000`; 29 arquivos locais e exatamente uma migration pendente (`20261209001252`). Schema `private`, role `st245_finish_writer`, tabela `private.finish_trip_receipts`, helper `private.current_auth_uid`, RPC `public.finish_trip` e colunas `st245_revision` ainda não existem. As sete políticas esperadas existem nas tabelas públicas e atualmente se aplicam a `public`. Nenhuma migration ou escrita foi aplicada em produção.
- Plano de aplicação (não executado): confirmar backup/restore point disponível; executar `supabase migration list --remote`; executar `supabase db push --remote --dry-run` e confirmar que a única pendência exibida é `20261209001252_finish_trip_transactional_rpc.sql`; repetir imediatamente antes do deploy o preflight de schema/role/tabela/funções/colunas/políticas; somente após autorização específica do Daniel, aplicar com `supabase db push --remote` em sessão interativa; conferir histórico remoto e catálogo de objetos/grants. Abortar se surgir qualquer migration adicional ou divergência. A documentação oficial descreve `--dry-run` como preview sem aplicação e `--remote` como alvo remoto.
- R-1 permanece como gate de rollout: a migration deve estar aplicada antes de publicar o cliente novo, que não tem fallback. R-2 (recuperação sem autoatendimento após resposta perdida) e R-5 (recibos sem TTL) continuam como ressalvas documentadas. R-3 foi corrigido. R-4 passou no preflight atual, mas deve ser repetido imediatamente antes da aplicação.
- Risco operacional adicional: `.github/workflows/deploy-supabase-migrations.yml` instala `version: latest` e usa `supabase db push --linked` sem `--yes`. O CLI v3 é instalado por padrão; em CI, mudanças hospedadas sem `--yes` falham, e `--linked` está depreciado. Antes de depender do deploy automático de futuras migrations, fixar `v2.stable` ou atualizar o workflow para CLI v3 com `--remote` e consentimento explícito sob ambiente `production` protegido. Não adicionar `--yes` sem confirmar a proteção do ambiente.
- **Estado:** S2 fatia 2 validada no laboratório descartável e nos checks de código; ainda não liberar merge/publicação enquanto a ordem de migration e o fluxo de deploy não estiverem preparados. Não aplicar migration, não mesclar e não avançar para a fatia 3.

### Fatia 3 — chaves de idempotência nas demais mutações online

`operation_id` persistente por operação (sobrevive a retry de UI, não só a uma invocação — limitação conhecida do `recordId` da #246), começando por `addFreight`/`addExpense`/`addPersonalExpense`/`addMaintenanceService`/`addVehicle`.

### Fatia 4 — compatibilidade com clientes antigos (B-9)

Decisão com o Daniel antes de qualquer revogação de DML direto: o laboratório prova que revogar quebra clientes atuais. Opções: grants parciais por coluna (só `brand`/`model`/etc. em `vehicles`, como no bloco 3 do lab), janela de transição com versões mínimas, ou manter DML com reconciliação. **Nada aqui é decidido nesta PR.**

### Fatias seguintes (registradas, fora desta PR)

- B-11: `reprocessVehicleFuelings` atômico / `persistFuelingDelete` com ordem segura.
- B-12: predicado de status no replay de `startFreight` + `operation_id` no encerramento offline.
- B-13: dinheiro — unificar `numeric(10,2)` ou centavos inteiros; arredondar comissão/recebíveis no ponto canônico.
- B-14/B-1/B-2/B-4/B-5: segurança (mural P0, `WITH CHECK`, PX privado, Edge sem auth, gate beta) — S1-follow-up, não S2.
- M-1 a M-6: correções ao mapa de escritores (seed PX, `route_cache` duplicado, código morto, trigger, offline de veículos/viagem/manutenção).

## O que esta branch NÃO faz

- Não altera a #246 (branch `test/245-operational-integrity-baseline` intacta).
- Não mergeia nada; não toca produção, banco, migrations aplicadas ou Edge Functions.
- Não declara S1 encerrado em produção: os itens B-1 a B-5 seguem abertos.
- Não cita os números 650/650 e 654 testes como prova — runs 48151353653/48150787549/48154968374 sem status visível na Actions (lacuna G-2 da revisão S0); só o run 47980004202 foi confirmado `success` de forma independente.
