# Isolamento do armazenamento offline

O cache e a fila offline usam chaves v2 específicas da conta autenticada. O provider é remontado na troca de conta. O indicador de conexão mostra apenas as operações da conta ativa.

## Dados legados

As chaves globais `copiloto-offline-queue` e `copiloto-data-cache` não identificam seu proprietário. São preservadas, mas não são lidas nem sincronizadas automaticamente. A aplicação alerta sobre uma fila antiga ou ilegível, sem exibir seu conteúdo. Não limpe os dados do navegador. A recuperação da fila antiga exige identificar o proprietário de cada registro. Não existe migração automática segura. O cache anterior pode ser reconstruído ao conectar a conta correta.

## Sincronização

Uma trava por conta evita sincronizações simultâneas na mesma instância da aplicação. Respostas de erro das consultas diretas não são tratadas como sucesso. Recálculos de frete são registrados por conta antes de confirmar a operação e podem ser retomados após remontagem.

## Limites

Não há garantia de idempotência entre abas, de atomicidade entre a gravação remota e a confirmação local, nem de cancelamento de uma requisição já enviada. Operações compostas de abastecimento ou finalização de viagem ainda podem ter sucesso parcial. Uma fila ilegível permanece preservada e bloqueia novos registros até recuperação. A separação de chaves não criptografa os dados. A recuperação de registros legados e a validação das falhas parciais continuam sendo condições para decidir o merge.

## Validação

Testes de isolamento de cache/fila, logout e troca de conta offline, detecção de dados legados e persistência de recálculos. Executar npm ci, build, lint e a suíte completa antes de mesclar.
