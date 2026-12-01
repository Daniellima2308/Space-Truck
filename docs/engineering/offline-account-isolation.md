# Isolamento do armazenamento offline

O cache e a fila offline passam a usar chaves v2 específicas do identificador da conta autenticada. O provider é remontado quando a conta muda, evitando reutilizar o estado em memória da conta anterior. O indicador de conexão conta apenas as operações da conta ativa.

## Dados legados

As chaves globais `copiloto-offline-queue` e `copiloto-data-cache` não identificam seu proprietário. São preservadas sem alterações, mas não são lidas nem sincronizadas automaticamente. Atribuí-las à próxima sessão poderia misturar dados entre contas. Operações legadas pendentes exigem um fluxo de recuperação explícito com identificação da conta correta, que não faz parte desta PR. Usuários com ações pendentes devem sincronizá-las na versão anterior antes da atualização, quando possível.

## Limites

Esta etapa não altera regras de negócio, Supabase, migrations ou autenticação. Não resolve ainda falhas de persistência silenciosas, idempotência, concorrência entre abas, sincronizações em andamento durante troca de sessão ou atualização otimista do cache. Essas situações exigem testes e correções próprias. A separação de chaves não criptografa o armazenamento do navegador.

## Validação

Testes de isolamento da fila/cache, logout e troca de contas offline. O CI deve executar npm ci, build, lint e a suíte completa antes do merge.
