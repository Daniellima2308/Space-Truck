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
- Workflow dedicado executa em Supabase local descartável, sem credenciais remotas. As primeiras execuções revelaram cópias de testes inexistentes, uma asserção `has_column` com tipo inadequado e ACL efetivo ainda permitindo `anon` executar a RPC após a troca de owner. O ACL foi corrigido com `SET ROLE st245_finish_writer`; o log seguinte comprovou `anon_execute=false` e 17/17 testes pgTAP aprovados. O runner então revelou fixture com identidade autenticada sem linha em `auth.users` (FK 23503); a tentativa foi corrigida para usar uma segunda identidade válida e testar isolamento entre contas nos dois sentidos. Actionlint também identificou três condições antigas que referenciavam o passo scaffold removido; as condições foram retiradas. O workflow SQL `48199772708` concluiu com **success** em PostgreSQL descartável: pgTAP 17/17; ACL confirmou `anon_execute=false`; runner aprovou atomicidade, trechos planejados, replay idempotente, conflito de payload, rollback integral/retry, isolamento entre contas, concorrência com chave igual/diferente e encerramento sem KM de chegada. Actionlint no head `f754cdb` também passou. CI, Verify, Playwright, Sonar, UI health e Gitleaks foram habilitados para a base empilhada da PR #263. No último snapshot da PR #263: 10 check-runs success, 4 in progress, 2 skipped, 1 neutral, sem falhas; status agregados Vercel e UI Tests seguem pending e revisões independentes ainda não foram recebidas. **A fatia 2 passou no laboratório SQL, mas ainda não está pronta para merge até CI completo, status agregados e revisões passarem.**
- PR #263 permanece draft e não pode ser mesclada sem CI verde, revisão e autorização específica. Nenhuma migration foi aplicada em produção.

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
