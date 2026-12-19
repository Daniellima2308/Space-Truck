# Robô WhatsApp Space Truck

Um número oficial, dois modos. Número dedicado informado por Daniel:
+55 51 98039-1396. Não publicar promessa antes de ligar e testar.

## Como separa

- `gastei 200 de pedágio` em conta Command vinculada: Bino propõe,
  usuário responde `CONFIRMAR`, só então grava. `CANCELAR` não grava.
  `DESFAZER` apaga o último lançamento do WhatsApp em até 24 horas.
- `preciso atendimento`, problema, cobrança ou reembolso: abre ticket,
  avisa Daniel por e-mail, pausa lançamentos por 24 horas e não grava.
- Ambíguo: pergunta lançamento ou dúvida, sem gravar.
- Sem vínculo ou sem Command: só dúvida/atendimento.
- Vínculo: Configurações → Bino no WhatsApp gera código de 6 dígitos
  válido por 10 minutos (uso único, um por minuto), com botão que abre
  o WhatsApp já com `VINCULAR 123456`. Telefone único por conta;
  status sai mascarado e revogar limpa vínculo, código e proposta
  pendente na mesma transação.
- Botões: confirmar/cancelar lançamento, lançamento/dúvida/atendimento
  no ambíguo e desfazer depois de lançar. Texto continua valendo.
- Áudio/foto: só Command vinculado baixa mídia da Meta (tipo conferido,
  máx. 2 MB). Áudio é transcrito e cai no mesmo roteador/confirmação;
  foto de notinha é lida e vira proposta, nunca grava sem confirmar.
  Sem vínculo, mídia não é baixada nem lida. Áudio/foto vão pra IA;
  aviso de não mandar CPF, placa, senha ou banco fica na tela.

## Segurança

Webhook `whatsapp-webhook` com `verify_jwt=false` porque a Meta não
manda JWT Supabase. A trava é assinatura `X-Hub-Signature-256`
(HMAC SHA-256 com App Secret), verificação GET por verify token,
idempotência por `message_id`, tabelas sem acesso de cliente e RPCs de escrita do webhook só para `service_role`; gerar/revogar código é RPC autenticada do próprio usuário. Confirmação confere vínculo,
Command vigente, proposta pendente não vencida e viagem aberta na
mesma transação. Nunca pedir senha, CPF, placa ou código de login.

## Setup Meta

1. Criar app Meta com WhatsApp, adicionar o número dedicado e gerar
   Phone Number ID e token permanente de System User.
2. Secrets Supabase: `WHATSAPP_VERIFY_TOKEN` (inventado por Daniel),
   `WHATSAPP_APP_SECRET`, `WHATSAPP_ACCESS_TOKEN`,
   `WHATSAPP_PHONE_NUMBER_ID`, mais `RESEND_API_KEY`,
   `WAITLIST_EMAIL_FROM` e `SUPPORT_NOTIFY_EMAIL` já existentes. Nunca colar segredo no chat/repo.
3. Aplicar as migrations e deployar a função pelo dashboard/CLI do
   Supabase até o workflow `Deploy Supabase Function` ganhar a opção
   `whatsapp-webhook` (permissão de workflows pendente); cadastrar
   webhook `https://<projeto>.supabase.co/functions/v1/whatsapp-webhook`,
   campo `messages`.
4. Testar com número de Daniel: dúvida, atendimento, vínculo,
   lançamento, cancelar, confirmar, desfazer e reentrega duplicada.
5. Só então `WHATSAPP_ROBOT_ENABLED=true`. Sem a flag, webhook
   assinado responde 200 e não processa.

## Custos Brasil

Tabela Meta consultada em 19/12/2026: atendimento tem 1.000
mensagens de serviço grátis por número/mês; depois R$ 0,035 por
mensagem entregue. Marketing R$ 0,3217. Sem mensalidade Meta;
somar número dedicado e custo de IA quando sair do parser
determinístico. Conferir tabela vigente antes de orçar.

## Limites desta entrega

Texto, botões, áudio e foto da notinha implementados, ainda desligados
até setup/teste Meta. Resposta
humana sai pelo WhatsApp Business oficial; ticket e aviso por e-mail
já ficam registrados.
