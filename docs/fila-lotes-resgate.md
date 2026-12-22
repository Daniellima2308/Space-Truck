# Fila do acesso antecipado, lotes, aviso e resgate

Fluxo fechado em 2026-12-18: o Bino organiza a fila, Daniel aprova o lote, o aviso sai por e-mail e o mês Command de indicação é resgatável 1 vez, sem cobrar.

## Estado real em 2026-12-22

- Fila, número fixo, indicação, lotes e resgate estão na `main` e as migrations correspondentes foram aplicadas em produção.
- A função `notify-waitlist-batch` está deployada e os segredos do Resend estão salvos no Supabase.
- O teste de envio para Daniel foi entregue. A função ainda não foi disparada contra usuários reais.
- O workflow `deploy-supabase-function.yml` já lista `notify-waitlist-batch` e `send-contact-email`. Ele ainda não lista `whatsapp-webhook`, porque falta permissão de workflows ao aplicativo instalado.
- O WhatsApp oficial já existe como canal separado de atendimento e lançamento Command. Ele não é usado para aviso proativo de lote fora da janela de 24 horas da Meta enquanto não houver forma de pagamento cadastrada e decisão expressa para isso.

## Como liberar um lote

1. No aplicativo, abra Configurações e entre em Lotes da fila. Essa tela aparece somente para administrador.
2. Escolha quantas pessoas entram e toque em Montar lote. O sistema pega as primeiras pessoas da fila, por ordem de chegada, sem furar a fila.
3. Confira o cartão do lote e toque em Aprovar e liberar. Sem esse sim, ninguém entra. Cancelar o rascunho devolve todo mundo para a fila na mesma ordem.
4. Toque em Disparar avisos agora para enviar o e-mail de liberação para quem ainda não recebeu. Falha fica nomeada e pode ser tentada de novo no mesmo botão.

## Aviso por e-mail

A função `notify-waitlist-batch` envia pelo Resend e só marca como enviado quando o provedor aceita. Os segredos necessários são `RESEND_API_KEY` e `WAITLIST_EMAIL_FROM`, com remetente verificado no domínio. Sem provedor configurado, a função nomeia o erro e nenhum aviso é fingido.

Recebimento externo em `contato@spacetruckapp.com` e `privacidade@spacetruckapp.com` ainda precisa de teste próprio. Envio e recebimento são provas separadas.

## Resgate do mês Command

- 3 parceiros com cadastro confirmado pelo link geram o benefício em `waitlist_referral_rewards`.
- Quando a pessoa entra pelo lote e já conquistou o benefício com 3 parceiros confirmados, o cartão de resgate aparece em Configurações. Entrar no lote, sozinho, não cria direito ao resgate.
- Resgatar cria a concessão em `user_plan_grants`, com plano Command por 1 mês a partir do resgate, 1 vez por pessoa e de forma idempotente.
- `get_my_plan()` é a leitura oficial do plano vigente enquanto não existe cobrança ou assinatura.
- Concessão interna de teste não substitui o sistema completo de planos, perfil e trava por plano, que continua como frente separada.

## Banco e deploy

A migration `20261218180000_lotes_aviso_resgate_command.sql` criou `waitlist_batches`, `waitlist_batch_members`, `user_plan_grants`, a coluna `redeemed_at` e as funções de lote, plano e resgate. Cliente não escreve nessas tabelas.

Migration em produção segue o workflow manual de migrations, com prévia e confirmação expressa. Função do aviso segue o workflow de deploy de funções. Deploy do `whatsapp-webhook` segue o caminho registrado em `docs/whatsapp-robo.md` até o workflow ganhar essa opção.
