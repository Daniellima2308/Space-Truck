# #245 em fatias — integridade transacional

Decisão de 18/12/2026: retomar a #245/#246 em fatias pequenas e seguras,
sem mergear a PR gigante #246. Cada fatia entra com testes, revisores e
CI/Sonar verdes; a #246 só fecha quando as fatias cobrirem o escopo dela.

## O que já estava pronto antes das fatias

- `finish_trip` transacional e idempotente (migration de 09/12/2026):
  encerramento de viagem com recibo, revisões e locks.
- Replay offline com destino de promoção pré-registrado e fila por conta.

## Fatias

1. **Conclusão + promoção de frete transacional** (esta fatia):
   RPC `complete_and_promote_freight` com recibo idempotente, locks
   viagem → fretes, escolha do próximo trecho dentro da transação e
   replay offline usando o ID da fila como chave. Cliente online e
   offline usam a RPC; caminho antigo só como fallback enquanto a
   migration não está em produção ou para IDs legados sem UUID.
2. **Início de viagem/frete sem corrida** (esta fatia): índice único
   parcial `trips_single_open_per_vehicle_idx` (uma viagem aberta por
   veículo; duplicata pré-existente faz a migration falhar sem fechar
   nada automaticamente), reafirmação do índice de um frete em
   andamento por viagem, `bino_open_trip` traduzindo o conflito para
   `vehicle_busy`, e cliente tratando 23505 sem sucesso falso —
   inclusive replay offline condicional e idempotente.
3. **Correção de odômetro versionada** (esta fatia): RPC
   `correct_vehicle_odometer` com recibo idempotente, condicionada à
   revisão e ao KM do snapshot; correção manual e recálculo usam a
   operação distinta, replay atrasado nunca reduz, e a janela até a
   migration usa UPDATE condicional atômico com o mesmo snapshot.
4. **Fechar o legado** (esta fatia): cliente sem fallback de gravação
   solta (conclusão/promoção e odômetro só pelas RPCs; indisponibilidade
   ou ID legado preserva a tentativa/fila com erro honesto) e gatilhos
   no servidor recusando UPDATE direto de authenticated/anon que
   conclua frete, encerre viagem ou mexa em odômetro/revisão fora das
   RPCs. Início condicional de frete e edição de outros campos seguem
   livres. A #246 fica pronta para fechar como substituída quando esta
   fatia estiver em produção; a #245 segue aberta até a fatia 5.
5. **Recuperação assistida** (esta fatia): inventário da fila legada
   sem exibir conteúdo, confirmação explícita de que a conta conectada
   é a original e comprovação no servidor (RLS + `user_id` da sessão)
   de todas as referências UUID da operação antes de adotá-la na fila
   da conta. Sem referência comprovável, com ID inválido ou tipo
   desconhecido, o registro permanece preservado na fila legada — nunca
   atribuído automaticamente, nunca descartado. Repetir a recuperação
   não duplica (impressão digital da operação legada). Com as cinco
   fatias, o escopo da #246 fica coberto pelas fatias e ela fecha como
   substituída, sem merge da PR gigante.

## Regras de cada fatia

- Usuário derivado da sessão, nunca do payload; RLS preservada e role
  restrita sem BYPASSRLS, como na `finish_trip`.
- Mesma chave + mesma entrada devolve o recibo; entrada diferente é
  conflito explícito, sem gravação parcial.
- Migration só vale em produção após o workflow manual validado;
  cliente precisa tolerar a janela entre merge e aplicação.
