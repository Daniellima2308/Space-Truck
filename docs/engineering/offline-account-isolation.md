# Isolamento do armazenamento offline

O cache e a fila offline usam chaves v2 específicas da conta autenticada. O provider é remontado na troca de conta. O indicador de conexão mostra apenas as operações da conta ativa.

## Dados legados

As chaves globais `copiloto-offline-queue` e `copiloto-data-cache` não identificam seu proprietário. São preservadas, mas não são lidas nem sincronizadas automaticamente. A aplicação alerta sobre uma fila antiga ou ilegível, sem exibir seu conteúdo. Não limpe os dados do navegador. A recuperação da fila antiga exige identificar o proprietário de cada registro. Não existe migração automática segura. O cache anterior pode ser reconstruído ao conectar a conta correta.

## Sincronização

Uma trava por conta serializa as tentativas e, quando disponível, usa Web Locks para coordenar abas da mesma origem. Sem Web Locks, a fila de espera é local à instância. Respostas de erro das consultas diretas não são tratadas como sucesso. Recálculos de frete são registrados por conta antes de confirmar a operação, agrupados por viagem e veículo e retomados após remontagem. A ausência da viagem em uma consulta bem-sucedida da própria conta encerra somente sua pendência de recálculo. Uma edição de frete que não pode ser localizada continua preservada para resolução de conflito. Se uma operação falhar, as próximas do mesmo registro aguardam nova tentativa na ordem original, sem impedir a sincronização dos demais. Isso vale para fretes, abastecimentos e despesas da viagem ou pessoais com identificador estável.

## Limites

As gravações da fila usam uma trava de Web Locks por conta; sem esse recurso, uma transação curta de IndexedDB coordena as abas. Se nenhuma trava estiver disponível, o aplicativo rejeita a gravação em vez de confirmar um registro que pode se perder. Abas abertas antes desta atualização precisam recarregar para usar a nova trava. Ainda não há garantia de idempotência na sincronização entre abas, de atomicidade entre a gravação remota e a confirmação local, nem de cancelamento de uma requisição já enviada. Operações compostas de abastecimento ou finalização de viagem ainda podem ter sucesso parcial. Uma fila ilegível permanece preservada e bloqueia novos registros até recuperação. A separação de chaves não criptografa os dados. A recuperação de registros legados e a validação das falhas parciais continuam sendo condições para decidir o merge.

## Validação

Testes de isolamento de cache/fila, logout e troca de conta offline, detecção de dados legados e persistência de recálculos. Executar npm ci, build, lint e a suíte completa antes de mesclar.
