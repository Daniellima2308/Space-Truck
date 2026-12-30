# Sinais operacionais do app

A API OpenTelemetry recebe métricas sem exportador por padrão. O resumo de sessão em memória pode ser inspecionado no depurador com `diagnosticSnapshot()` dentro do módulo. Não há persistência, captura de sessão, beacon, coleta de formulários ou chave de provedor no navegador.

- `app.events` soma ocorrências por sinal fixo. `confirmed` e `unconfirmed` contam somente escritas que passam por `confirmOperationalWrite`. Uma resposta incerta pode corresponder a uma operação já executada. Não repetir com base nesse contador.
- `queueChanged` sinaliza um evento de inclusão ou recuperação, sem ler seu conteúdo. Não representa tamanho da fila nem sincronização concluída. `offline` indica mudança de conectividade percebida pelo navegador.
- `runtimeError`, `rejectedPromise` e `chunkError` são eventos distintos e podem ter a mesma causa. Não representam contagem de usuários.
- `app.write.duration` mede em milissegundos a espera dentro da confirmação, sem incluir preparação, upload anterior ou atualização posterior da tela.

## Teste e integração

Execute `npm test -- src/test/appDiagnostics.test.ts src/test/operationalFeedback.test.ts`. Em um ensaio isolado, registre o MeterProvider antes de inicializar o app e use métricas em memória. Confirme os atributos e o funcionamento com o provedor indisponível.

A #432 acompanha o ensaio de exportação. Antes de ligar um destino, compare suporte a métricas OTLP, limites, retenção e custo de Sentry, Datadog e New Relic. Em homologação autorizada, encaminhe apenas as métricas permitidas a um coletor controlado, com autenticação e credenciais de destino fora do cliente. Verifique que o coletor não acrescenta dados pessoais. Valide indisponibilidade e desativação antes de considerar produção.
