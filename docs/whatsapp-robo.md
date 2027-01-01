# Bino no WhatsApp

Um número oficial, dois modos. O número dedicado é +55 51 99739-1341.

## Estado real em 2026-12-22

- Aplicativo da Meta publicado, número registrado somente na Cloud API e webhook assinado para o campo `messages`.
- Função `whatsapp-webhook` ativa no Supabase, com `verify_jwt=false` e assinatura HMAC da Meta como trava.
- Migrations do robô e do vínculo aplicadas em produção.
- Resposta básica e vínculo da conta Command de teste de Daniel foram provados no aparelho.
- Ainda falta a bateria real completa depois da Fatia 1A: lançamento confirmado, cancelamento, desfazer, áudio, foto, mensagem ambígua, atendimento humano e reentrega duplicada.
- Abertura de viagem e consulta de resumo pelo WhatsApp ficam para a Fatia 1B.
- Sem forma de pagamento cadastrada na Meta, nenhuma mensagem proativa sai fora da janela de 24 horas aberta pela pessoa. Não usar modelo de mensagem nem iniciar conversa fora dessa janela até essa decisão mudar.

## Adaptador canônico 5.2

- Todo usuário Command vinculado conversa pelo núcleo canônico do Bino (`processBinoTurn`, canal `whatsapp`, identidade pelo vínculo, sem JWT de usuário, `eventKey` igual ao wamid), sem lista em variável de ambiente: a lista fechada fazia o teste real cair no legado em silêncio quando o UUID não estava preenchido. Visitante, não-Command, suporte e atendimento humano continuam determinísticos e nenhuma escrita é dupla.
- Texto e botões confirmar, cancelar e desfazer passam pelo adaptador, com chave e versão do cartão. Atendimento humano, suporte e visitante continuam determinísticos como hoje.
- Mídia de Command vinculado entra no núcleo canônico (5.3): antes da primeira mídia, o Bino mostra o aviso legal de que o arquivo bruto vai para a IA ler e só baixa depois do toque explícito em Entendi, continuar, registrado no banco; a pessoa então envia a mídia de novo. Com consentimento, o webhook baixa áudio ou foto da Meta na mesma execução, porque a URL temporária vence em minutos, confere número oficial, tipo, tamanho de até 2 MB e SHA-256 em base64 quando a Meta informa, e entrega ao núcleo sem GPS. Transcrição, leitura do comprovante, subteto de mídia, anexo privado, CNPJ e proposta são do núcleo. Turnos do mesmo número são serializados por trava com lease, para um CANCELAR digitado durante o processamento da mídia não passar na frente da proposta. Visitante, suporte e humano não baixam mídia. Documento, figurinha, vídeo e localização recebem aviso curto sem cair no legado.
- Dedupe durável por wamid com lease (`whatsapp_claim_event` e `whatsapp_finish_event`): reentrega da Meta não reexecuta mutação, teto nem IA. Lote de mensagens é tratado mensagem a mensagem.
- O cartão chega com os detalhes no texto (valor, categoria, data e viagem; lote e fechamento idem), divididos em mensagens quando não cabem, antes dos botões. Se o botão interativo falhar, CONFIRMAR, CANCELAR e DESFAZER digitados agem no cartão atual.
- O plano de saída do turno concluído fica guardado no evento (`result_payload`) antes do envio: falha ao responder reentrega só o envio que faltou, sem nova IA nem nova cota, e o fechamento do evento é conferido.
- O plano guardado carrega a conta dona da resposta: a reentrega reconfere o vínculo do telefone antes de cada envio e descarta o resto se o vínculo foi revogado ou mudou de conta. O progresso de envio é conferido mensagem a mensagem. Se não salvar, inclusive com lease perdido, a entrega para na hora.
- CONFIRMAR e CANCELAR digitados só agem em cartão pendente. Com rascunho preservado pendente, a palavra segue para a conversa cancelar pelo contexto. DESFAZER digitado só alcança o último cartão confirmado criado no WhatsApp, nunca lançamento do aplicativo.
- Confirmar ou desfazer abastecimento pelo adaptador recalcula média e rateio na hora, como no aplicativo. Cartão já confirmado cuja resposta se perdeu devolve o registro salvo, sem lançar de novo.
- `last_inbound_at` registra a última entrada e resposta livre só sai dentro da janela de 24 horas, sem template.
- Ordem de subida: aplicar a migration `20261228180000_whatsapp_adaptador_5_2.sql` antes de deployar a função.


## Modo visitante ou não vinculado

- Saudação sozinha recebe apresentação curta e pergunta aberta.
- Pergunta clara recebe cumprimento curto e resposta direta, sem menu.
- Respostas do básico são determinísticas. Não há conversa livre ilimitada com modelo caro para visitante.
- O limite rígido é de 20 respostas por número por dia nesse modo. Depois disso, a saída é atendimento humano.
- Nunca inventar preço, data, módulo futuro ou limite de plano. Planos pagos ainda não estão à venda.
- Áudio e foto de visitante não são baixados nem lidos. A resposta pede texto ou atendimento.

## Modo motorista vinculado Command

- Texto, áudio e foto de comprovante entram no mesmo fluxo.
- O mínimo obrigatório para montar proposta é tipo e valor. Litros, quilômetro, tanque cheio ou parcial, posto, origem e destino são opcionais e não bloqueiam o lançamento.
- Nada é salvo sem confirmação. A proposta usa a frase “Montei assim: ... Confirma pra eu salvar?” e botões Confirmar e Cancelar.
- Correção natural antes de confirmar altera somente o campo citado, como valor, categoria, data, litros, quilômetro, tanque ou rota, e mostra a proposta corrigida.
- Cancelar não salva nada. Desfazer apaga somente o último lançamento feito pelo WhatsApp dentro de 24 horas.
- Sem viagem aberta, o lançamento não é salvo e a pessoa é orientada a abrir a viagem no aplicativo. A abertura pelo WhatsApp entra na Fatia 1B.
- Vínculo: Configurações → Bino no WhatsApp gera código de 6 dígitos válido por 10 minutos, de uso único e com limite de 1 por minuto. Telefone único por conta. Revogar limpa vínculo, código e proposta pendente.

## Atendimento humano

- Pedido de pessoa, cobrança, reembolso, problema de conta ou erro que impede o uso abre ticket e avisa Daniel por e-mail.
- Durante o atendimento, lançamentos ficam pausados e as mensagens continuam registradas.
- A mensagem de pausa mostra o botão Voltar ao Bino e o comando BINO. A pessoa não fica presa por 24 horas sem saída.
- Nunca pedir senha, CPF, placa, dado bancário ou código de login. O único código aceito é o código temporário de vínculo gerado dentro do aplicativo.

## Segurança

- A Meta não envia JWT do Supabase. A trava do webhook é a assinatura `X-Hub-Signature-256`, com HMAC SHA-256 e segredo do aplicativo.
- Verificação inicial usa token próprio. Idempotência usa o identificador da mensagem, para reentrega duplicada não duplicar lançamento, ticket ou resposta financeira.
- Tabelas do WhatsApp não têm acesso de cliente. Escritas do webhook usam somente `service_role`. Gerar e revogar código são ações autenticadas da própria conta.
- Confirmação confere vínculo, Command vigente, proposta não vencida e viagem aberta na mesma transação.
- Mídia de Command vinculado tem tipo conferido e limite de 2 MB. Sem vínculo, a mídia não é baixada.

## Segredos e deploy

Segredos no Supabase: `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ROBOT_ENABLED`, `RESEND_API_KEY`, `WAITLIST_EMAIL_FROM` e `SUPPORT_NOTIFY_EMAIL`. Nunca colar segredo no chat ou no repositório. Nunca gerar token extra sem plano de revogação imediata.

O workflow de deploy ainda não oferece `whatsapp-webhook`, porque falta permissão de workflows ao aplicativo instalado. Até isso fechar, o caminho limpo é a CLI oficial do Supabase, com a conta autorizada, a partir da `main` sincronizada:

```sh
supabase functions deploy whatsapp-webhook --project-ref mjkmgnyxiyyuibrmvuqt --yes
```

Deploy em produção exige autorização expressa de Daniel na rodada. Depois do deploy, conferir a função ativa, `verify_jwt=false`, logs sem erro e rodar a bateria real no celular.

## Custos

Conferir a tabela vigente da Meta antes de orçar. Em 2026-12-19, a referência registrada era de 1.000 mensagens de serviço gratuitas por número por mês e cobrança por mensagem entregue depois disso, sem mensalidade da Meta. Somar número dedicado e custo de leitura de áudio e foto quando houver uso real.
