# Isolamento do armazenamento offline

O cache e a fila offline usam chaves v2 específicas da conta autenticada. O provider é remontado na troca de conta. O indicador de conexão mostra apenas as operações da conta ativa.

## Dados legados

As chaves globais `copiloto-offline-queue` e `copiloto-data-cache` não identificam seu proprietário. São preservadas, mas não são lidas nem sincronizadas automaticamente. A aplicação alerta sobre uma fila antiga ou ilegível, sem exibir seu conteúdo. Não limpe os dados do navegador. A recuperação da fila antiga exige identificar o proprietário de cada registro. Não existe migração automática segura. O cache anterior pode ser reconstruído ao conectar a conta correta.

## Procedimento de recuperação assistida (sem migração automática)

1. Preserve o armazenamento do dispositivo original: não limpe os dados, não reinstale o aplicativo e não execute uma versão antiga que sincronize a fila global.
2. Identifique a conta original de cada operação com o responsável pelo dispositivo. Em atendimento autorizado, mantenha uma cópia local protegida da fila original, sem enviar seu conteúdo a serviços externos.
3. Na conta identificada, confirme no servidor a propriedade de cada viagem, veículo e registro referenciado. A existência de uma viagem não comprova, sozinha, a origem de todo o conteúdo da operação.
4. Compare os identificadores estáveis e os dados atuais com a intenção original. Um registro existente não deve ser reinserido. Inclusões antigas sem identificador, exclusões e edições cujo resultado é incerto exigem conciliação individual; não repetir em lote.
5. Somente após comprovar propriedade e ausência da operação no servidor, faça a correção pelo fluxo normal da conta correspondente. Preserve o original até confirmar o resultado e registrar a decisão com o responsável.

Este procedimento não constitui uma migração automática nem garante a recuperação de todas as operações. Não há informação suficiente na fila global para atribuí-la com segurança a uma conta ou distinguir sempre uma inclusão pendente de uma inclusão já confirmada. Dados ilegíveis ou sem evidência suficiente permanecem preservados. A aplicação não exibe o conteúdo da fila legada para outra conta.

## Sincronização

Uma trava por conta serializa as tentativas e, quando disponível, usa Web Locks para coordenar abas da mesma origem. Sem Web Locks, a fila de espera é local à instância. Respostas de erro das consultas diretas não são tratadas como sucesso. Recálculos de frete são registrados por conta antes de confirmar a operação, agrupados por viagem e veículo e retomados após remontagem. A ausência da viagem em uma consulta bem-sucedida da própria conta encerra somente sua pendência de recálculo. Uma edição de frete que não pode ser localizada continua preservada para resolução de conflito. Se uma operação falhar, as próximas do mesmo registro aguardam nova tentativa na ordem original, sem impedir a sincronização dos demais. Uma edição de frete bloqueia apenas operações dependentes do mesmo frete, não toda a viagem; inícios, conclusões, inclusões, exclusões e encerramentos continuam ordenados por viagem. Essa ordenação por registro vale também para abastecimentos e despesas da viagem ou pessoais com identificador estável. As inclusões de fretes e despesas recebem um UUID antes do envio remoto; colisões de chave são aceitas apenas após confirmar o registro na conta correta. O abastecimento também reutiliza seu identificador original. Edições offline de fretes, despesas, abastecimentos e encerramentos exigem confirmação de linha afetada. A conclusão de frete persiste o destino da promoção, inclusive quando não existe próximo trecho, e aguarda dependências bloqueadas. Se o destino fixado tiver sido removido, a conclusão é confirmada sem escolher outro. Recálculos atrasados de viagens já encerradas não substituem distância e odômetro finais; a atualização de distância de uma viagem aberta também é condicionada ao status no banco.

Após uma gravação online confirmada, falhas de recálculo em abastecimentos, edições/exclusões de frete e exclusões de viagem geram aviso de atualização pendente e uma operação de recálculo por conta, sem repetir a gravação original. Se o armazenamento local falhar, a aplicação avisa que a pendência não pôde ser preservada.

## Limites

As gravações da fila usam uma trava de Web Locks por conta; sem esse recurso, uma transação curta de IndexedDB coordena as abas. Se nenhuma trava estiver disponível, o aplicativo rejeita a gravação em vez de confirmar um registro que pode se perder. Abas abertas antes desta atualização precisam recarregar para usar a nova trava. Os identificadores estáveis protegem novas tentativas de inclusão contra duplicação, mas não tornam transacionais as operações compostas nem garantem ordenação entre abas sem Web Locks. Não há garantia de atomicidade entre gravação remota e confirmação local, nem de cancelamento de uma requisição já enviada. A conferência do status de uma viagem e a atualização posterior do odômetro são requisições distintas; um encerramento concorrente ainda exige proteção transacional para garantia absoluta. Inclusões v2 antigas sem identificador recebem um UUID persistido antes do primeiro envio; não é possível deduzir o identificador de uma inclusão que já tenha sido enviada por uma versão anterior sem ID. Operações compostas de abastecimento ou finalização de viagem ainda podem ter sucesso parcial. Uma fila ilegível permanece preservada e bloqueia novos registros até recuperação. A separação de chaves não criptografa os dados. A recuperação de registros legados e a validação das falhas parciais continuam sendo condições para decidir o merge.

## Validação

Testes de isolamento de cache/fila, logout e troca de conta offline, detecção de dados legados, persistência de recálculos, repetição de inclusões e promoções, edições sem linha afetada, ordenação de encerramentos e preservação de viagens encerradas. Executar npm ci, build, lint e a suíte completa antes de mesclar.
