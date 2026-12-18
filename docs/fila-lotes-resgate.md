# Fila do acesso antecipado — lotes, aviso e resgate

Fluxo fechado em 18/12/2026: o Bino organiza a fila, o Daniel só
aprova o lote, o aviso sai por e-mail e o mês Command de indicação é
resgatável uma vez, sem cobrar.

## Como liberar um lote (Daniel)

1. App → Configurações → **Lotes da fila** (só aparece pra admin).
2. Escolhe quantas pessoas entram e toca **Montar lote** — o sistema
   pega as primeiras da fila, por ordem de chegada, sem furar.
3. Confere o cartão (lote, quantidade) e toca **Aprovar e liberar**.
   Sem esse sim, ninguém entra. Cancelar o rascunho devolve todo
   mundo pra fila na mesma ordem.
4. Toca **Disparar avisos agora** pra enviar o e-mail "chegou tua
   vez" pra quem ainda não recebeu. Falha fica nomeada e dá pra
   tentar de novo no mesmo botão.

## Aviso por e-mail — o que falta ligar

A Edge Function `notify-waitlist-batch` envia pelo Resend e só marca
"enviado" quando o provedor aceita. Pra ligar de verdade, nos secrets
da função no Supabase:

- `RESEND_API_KEY` — chave da conta Resend.
- `WAITLIST_EMAIL_FROM` — remetente verificado no domínio, ex.:
  `Space Truck <contato@spacetruckapp.com>` (domínio precisa estar
  verificado no Resend com SPF/DKIM).

Sem isso, o botão responde "provedor ainda não configurado" e nenhum
aviso é fingido. WhatsApp: não existe canal de envio real no repo
hoje (RodoZap não está integrado); quando existir, entra como segundo
canal na mesma função.

Deploy da função: o workflow `deploy-supabase-function.yml` ainda não
lista `notify-waitlist-batch` nas opções (o app do Muse não tem
permissão de workflows pra adicionar). Até lá, deploy manual com a
Supabase CLI logada: `supabase functions deploy notify-waitlist-batch
--project-ref mjkmgnyxiyyuibrmvuqt --yes`. Adicionar a opção no
workflow é um clique do Daniel no GitHub.

## Resgate do mês Command

- 3 parceiros com cadastro confirmado pelo link = benefício ganho
  (`waitlist_referral_rewards`, já existia).
- Quando a pessoa entra (lote liberado), o cartão **"Quer Ganhar
  1 mês grátis no plano command?"** aparece em Configurações.
- Resgatar cria a concessão em `user_plan_grants` (plano `command`,
  1 mês a partir do resgate, uma vez por pessoa, idempotente).
  `get_my_plan()` é a leitura oficial do plano vigente enquanto não
  existe cobrança/assinatura.

## Banco

Migration `20261218180000_lotes_aviso_resgate_command.sql`: tabelas
`waitlist_batches`, `waitlist_batch_members`, `user_plan_grants`,
coluna `redeemed_at` e RPCs `admin_waitlist_overview`,
`admin_create_waitlist_batch`, `admin_approve_waitlist_batch`,
`admin_cancel_waitlist_batch`, `get_my_plan`,
`redeem_command_free_month`. Cliente não escreve em nenhuma delas.

Aplicação em produção é manual pelo workflow
`deploy-supabase-migrations` (dispatch do Daniel), como as anteriores.
