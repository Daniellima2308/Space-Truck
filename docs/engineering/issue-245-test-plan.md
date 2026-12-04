# #245 — Contrato e testes de integridade operacional

Base auditada: main 538c7e5, 04/12/2026. Este documento é um plano, não uma mudança de schema nem uma declaração de que as garantias já foram implementadas.

## Escopo inicial

Finalização de viagem, conclusão/promoção de frete e proteção do odômetro. Reutilizar as validações existentes no domínio, mas o servidor deve validar novamente. Manter intactos os fluxos financeiros. Revisar o isolamento relacional, as permissões mínimas, a cardinalidade de viagens abertas por veículo e a compatibilidade com clientes antigos antes de introduzir o contrato.

## Contrato proposto

- Identificador estável da operação, versão esperada, ID da viagem e entrada validada (KM opcional e confirmação dos trechos planejados). O usuário é derivado da sessão, não do payload.
- Validar propriedade e relações de todos os registros, situação da viagem, autorização de acesso e regras de KM. Calcular o consolidado com dados atuais bloqueados; não confiar em totais enviados pelo cliente.
- Em uma transação, reservar a chave idempotente, bloquear veículo/viagem em ordem consistente, concluir o frete ativo se aplicável, persistir encerramento e leitura de chegada, atualizar odômetro e salvar recibo da operação. A mesma chave com a mesma entrada retorna o resultado anterior; entrada diferente retorna conflito.
- Definir uma ordem de bloqueio comum às demais operações e uma estratégia para impedir que clientes antigos contornem invariantes. Preferir SECURITY INVOKER, RLS e grants mínimos; avaliar alternativa privilegiada somente com revisão de segurança.
- Correção explícita de odômetro é operação distinta, condicionada à versão atual. Preservar KM superior em replay; não deduzir correção legítima a partir de fila antiga.
- Conclusão/promoção: escolha estável do próximo frete; validar que ainda pertence à viagem e está apto; conflito não promove outro automaticamente. Critérios da promoção precisam ser confirmados antes da implementação.

## Respostas e recuperação

| Resultado | Ação do cliente | Mensagem sugerida |
| --- | --- | --- |
| Confirmado ou já aplicado | Remover somente a ação confirmada; recarregar estado | Viagem finalizada. |
| Salvo localmente | Preservar operação e ID na fila | Encerramento salvo no dispositivo. Será sincronizado quando a internet voltar. |
| Resposta incerta | Preservar operação; consultar ou repetir com a mesma chave | Ainda não foi possível confirmar o encerramento. |
| Conflito | Preservar dados, pedir revisão; sem repetição cega | A viagem foi atualizada em outro dispositivo. Revise os dados antes de continuar. |
| Sessão expirada | Preservar fila vinculada à conta | Entre novamente para continuar. |
| Falha de armazenamento local | Não confirmar; manter formulário enquanto possível | Não foi possível salvar no dispositivo. Tente novamente. |
| Falha persistente | Oferecer a Central de Ajuda | Não foi possível concluir. Tente novamente ou relate o problema ao suporte. |

Reutilizar supportTicketService/supportTicketRequest e o fluxo de relato existente. Incluir apenas categoria, versão do app, código de diagnóstico controlado e descrição revisável pelo motorista. Nunca incluir stack trace, SQL, token, payload da fila ou informações de outra conta. Só confirmar o envio do chamado após obter o protocolo. Não enviar feedback automaticamente; se estiver offline, manter texto para nova tentativa.

## Preparação e execução local

O arquivo `supabase/tests/database/operational_integrity.test.sql` prepara 12 verificações de baseline com pgTAP, dois usuários fictícios e rollback ao final. Ele não testa RPCs ainda inexistentes. Não há dados de produção no arquivo.

Em uma cópia local do repositório, instalar CLI Supabase e Docker, conferir a versão e comandos com `supabase --help`, `supabase start --help` e `supabase test db --help`. Inicializar exclusivamente o stack local; confirmar que banco e API apontam para loopback. Usar migrations locais, sem link com projeto remoto. Executar `supabase test db` conforme a CLI local, sem `--linked` ou `--db-url` remoto. Caso o config atual não seja suficiente, preparar configuração local separada, sem mudar config.toml de produção. Não usar db push, reset remoto nem credenciais de produção. Conferir a compatibilidade das migrations com o catálogo auditado; se divergirem, registrar e interromper a validação.

## Matriz dos próximos testes (não executados)

| ID | Cenário | Resultado obrigatório |
| --- | --- | --- |
| DB-01 | Dois usuários e sessão anônima | Isolamento de leitura, escrita e relacionamentos |
| DB-02 | Duas sessões iniciam viagem do mesmo veículo | Uma única viagem aberta |
| DB-03 | Encerramento com frete ativo | Estado, distância, KM e recibo consistentes |
| DB-04 | Falha injetada entre etapas | Rollback integral |
| DB-05 | Resposta perdida depois do commit | Replay da chave retorna mesmo recibo, sem alteração duplicada |
| DB-06 | Mesma chave, entrada diferente | Conflito sem gravação |
| DB-07 | Dois dispositivos encerram a mesma viagem | Uma operação vence, a outra recebe conflito ou recibo |
| DB-08 | Leitura mais recente de outro dispositivo | Nenhuma regressão de KM |
| DB-09 | Correção intencional para baixo | Versão válida e confirmação; auditoria de leitura anterior/nova |
| DB-10 | Viagem ou destino de promoção removidos | Resultado explícito, sem promover terceiro frete |
| DB-11 | Trechos planejados não confirmados | Nenhum encerramento sem confirmação válida |
| DB-12 | Cliente anterior ou escrita direta | Não contorna a proteção acordada |
| UI-01 | API retorna erro/zero linhas durante gravação | Nenhum toast de sucesso, modal preservado |
| UI-02 | Sem internet e fila salva | Mensagem de pendência, sem sucesso remoto |
| UI-03 | Fila local falha | Aviso sem confirmação falsa |
| UI-04 | Timeout/conflito/expiração | Mensagem clara e fila/formulário preservado |
| UI-05 | Erro técnico contendo dados fictícios sensíveis | Nenhum detalhe técnico mostrado ou enviado ao suporte |
| UI-06 | Ticket confirmado, falho ou offline | Protocolo só após confirmação; texto preservado quando falhar |
| UI-07 | Fila legada sem autoria | Quarentena, conciliação individual e nenhuma atribuição automática |

Expandir os testes Vitest existentes de AppContext, FinishTripModal e supportTicketService, mais teste integrado com sessões concorrentes e cenário Playwright local. A fase de auditoria não cria RPC, migration, alteração de regra de negócio ou integração de produção.

## Gate de liberação

Não mesclar arquivos em supabase/migrations nem alterar supabase/config.toml sem autorização de produção: o workflow de deploy em main pode aplicar migrations automaticamente. Primeiro validar as invariantes e políticas em ambiente isolado, aprovar o contrato e o plano de migração/rollback e definir como impedir que clientes antigos escrevam fora do contrato. Não considerar testes mockados uma prova de integridade no PostgreSQL.


## Protocolo detalhado — revisão de 04/12/2026

### Execução descartável do baseline SQL

Usar uma máquina/runner dedicado com Docker local e CLI Supabase de versão registrada. A CLI v3 passou a criar config.jsonc por padrão a partir da 3.4; não copiar nem editar o config.toml vinculado ao projeto hospedado. Referências: [Mudanças da CLI v3](https://supabase.com/changelog/supabase-cli-v3) e [Testes locais](https://supabase.com/docs/guides/local-development/cli/testing-and-linting).

1. Em checkout do commit exato da PR, conferir o diff das migrations e a ausência de comandos que acessem serviços externos; listar as migrations e dependências de extensões. Não carregar .env, tokens, dumps ou dados reais. Não usar Docker apontando para host remoto.
2. Criar um diretório temporário novo com nome único (por exemplo, st245-local seguido de identificador aleatório). A partir dele, executar supabase init. Conferir que o identificador gerado é exclusivamente local e diferente do projeto remoto; não copiar supabase/.temp, config de produção ou arquivos de ambiente. Copiar apenas migrations versionadas e supabase/tests/database do checkout. Conferir versão do PostgreSQL usada e compatibilidade com o schema auditado.
3. Executar supabase --version, supabase start --help, supabase test db --help e supabase stop --help. Iniciar o stack local usando supabase start. Se houver conflito de porta, erro de migration, extensão ou dependência de configuração, interromper e corrigir apenas o ambiente isolado; não tentar o projeto vinculado.
4. Conferir supabase status localmente (sem publicar chaves); confirmar host loopback para API e banco, ambiente sem credenciais remotas. Executar supabase test db sem flags de destino remoto. Capturar versão da CLI, versão do PostgreSQL, SHA do checkout, código de saída e resultado TAP sem credenciais.
5. O baseline contém 12 asserções, mas pode falhar por diferença do schema versionado. Não alterar expectativa de segurança para passar; explicar falha, corrigir fixture ou plano de migração conforme evidência. Parar somente o stack descartável criado nesta sessão, com supabase stop; nunca usar --all. Não criar projeto hospedado, branch Supabase paga ou executar db push.
6. Para validar UI com gravações reais, usar exclusivamente esse stack e contas sintéticas. Iniciar o app com as variáveis VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY do stack local. Bloquear destinos de rede externos nos testes; em preview Vercel, só testar gravações se houver comprovação independente de backend isolado. Um deployment READY não comprova funcionamento do fluxo autenticado.

### Proposta de contrato transacional v0 (não implementado)

- Operações separadas: finish_trip, complete_and_promote_freight, start_trip, correct_odometer. Nomes ilustrativos, não RPCs existentes. Receber operation_id UUID gerado uma única vez no dispositivo, trip_id, expected_revision e dados estritamente necessários; incluir expected_vehicle_revision quando houver KM, IDs de frete esperado e conjunto exato de trechos planejados reconhecidos pelo motorista. Não aceitar user_id, totais financeiros, status arbitrário ou flags de bypass fornecidos pelo cliente.
- Recibo privado por (user_id, operation_id), com tipo da operação, impressão digital canônica da entrada, resultado e revisão final. Chave repetida com entrada idêntica devolve recibo existente; conteúdo divergente gera conflito. Reservar e gravar recibo na mesma transação; duas sessões concorrentes com a mesma chave não podem executar duas vezes. Não incluir conteúdo sensível no recibo público nem apagar recibos ainda referenciados por filas offline.
- Ordem global de bloqueio para todas as mutações que afetam as mesmas entidades: recibo da operação, veículo, viagem, fretes em ordem de ID. Validar vínculos e revisões após aquisição dos bloqueios; alterações em abastecimentos ou fretes que influenciam a consolidação devem respeitar essa ordem e incrementar revisão relevante. Bloquear apenas linhas existentes não impede phantom inserts: usar restrição de unicidade parcial de viagem aberta por veículo e protocolo de escrita comum para filhos; tratar conflito de índice explicitamente.
- Status permitidos, isolamento por proprietário e vínculos compostos (user_id, vehicle_id/trip_id) devem ser invariantes do banco. Auditar e corrigir incompatibilidades em dados existentes antes de aplicar restrições; nenhuma correção automática em produção. Definir como impedir escritas diretas que contornem a RPC. SECURITY INVOKER com grants mínimos e RLS é o ponto de partida; se exigir revogação de DML direto, projetar função privilegiada de escopo mínimo em schema privado, search_path fixo e checagem explícita de auth.uid(), sem EXECUTE público. Revisão de segurança antes de escolher.
- Persistir KM de chegada e instantâneo de distância na viagem; não recalcular distância final usando somente fretes/abastecimentos anteriores. Encerramento normal não reduz odômetro; correção explícita para baixo exige revisão e confirmação próprias. CAS de KM no cliente é proteção provisória, não substitui versionamento: duas mudanças que retornem ao mesmo valor (ABA) passam por comparação de valor.
- Código de resultado controlado: applied, already_applied, conflict, validation_failed, unauthorized, unavailable. Erros inesperados retornam texto genérico ao motorista; diagnóstico protegido usa código de correlação sem dados de outra conta. Em perda de resposta após commit consultar/repetir o mesmo operation_id, nunca gerar outro automaticamente. Fila antiga sem autoria ou versão fica em quarentena para conciliação individual.
- Rollout em etapas: provar baseline local; prototipar contrato em stack descartável; testes pgTAP e integração com duas sessões, falha injetada e resposta perdida; simular migração sobre fixtures legadas; definir janela de compatibilidade dos clientes; verificar permissões e revisão de segurança. Aprovação explícita separada para qualquer mudança de schema em produção. Não lançar cliente que dependa de RPC inexistente.
- Rollback: preservar recibos, histórico e filas; em incidente bloquear somente novas operações afetadas, manter leitura e suporte. Não desfazer migração destrutivamente, reabrir viagens ou reduzir odômetro automaticamente. Preparar script de reconciliação revisado e plano de retorno compatível antes de liberação.

**Estado:** preparação documental; nenhum teste SQL executado nesta etapa. O ambiente disponível não possui Docker, psql ou Supabase CLI. O acesso autenticado à preview está protegido pela Vercel; nenhuma operação foi executada contra o banco remoto.


## Evidência de baseline e reconciliação histórica — 04/12/2026

- [Replay integral](https://github.com/Daniellima2308/Space-Truck/actions/runs/47390726682): falhou em 42P07 ao criar route_cache pela segunda vez. As duas versões (20260316103000 e 20260318224305) constam no histórico remoto. O primeiro arquivo corresponde aos metadados de produção: double precision, coordenadas não nulas, FK de user_id, updated_at, trigger e políticas SELECT/INSERT/UPDATE. O segundo propõe numeric, coordenadas anuláveis, ausência de FK/updated_at e política ALL (não presente em produção). Não são definições equivalentes.
- [Replay adaptado](https://github.com/Daniellima2308/Space-Truck/actions/runs/47391178137): 12/12 testes pgTAP aprovados, exit code 0, cleanup aprovado. Neutralizada somente a cópia temporária do arquivo 20260318224305 após verificação do hash b16db790183d3b61fb2fbed77d9ac8dd4efb41d6. Nenhum arquivo de migration versionado ou registro remoto foi modificado. Este resultado prova apenas as garantias testadas nas tabelas operacionais, não a equivalência integral do schema.
- Recomendação: separar reconciliação histórica da PR #246. Não acrescentar uma migration posterior para resolver o erro de replay anterior: ela jamais seria alcançada. Preservar histórico original e investigar a proveniência dos dois arquivos (commits e histórico de aplicação). Uma opção é baseline versionado para novos ambientes, com documentação de correspondência das versões antigas e comparação automatizada do catálogo; outra é ajuste mínimo de replay histórico, com guardas explícitas para a estrutura esperada, somente depois de revisar ambientes já aplicados. Não usar IF NOT EXISTS indiscriminadamente: pode ocultar divergência de tipos, constraints ou políticas. Escolher após prova de equivalência e revisão do processo de deploy.
- Critério de aceite da reconciliação: reconstrução limpa sem neutralização silenciosa, inventário de colunas/defaults/constraints/índices/triggers/políticas/grants/funções comparado ao catálogo remoto em leitura exclusiva, todos os testes passando; registrar divergências justificadas. Preservar todas as versões aplicadas no remoto. Não executar migration repair, db push, reset remoto ou alterar histórico na produção sem autorização específica. Um baseline novo não pode reaplicar DDL em banco existente. Manter workflow de ensaio fora da main.

### Recuperação intermediária antes da RPC

Quando a viagem foi confirmada como encerrada e o KM não foi confirmado, distinguir esse resultado de um encerramento não confirmado. Manter o valor informado visível enquanto o diálogo estiver aberto e impedir novo encerramento; orientar conferência do odômetro e suporte. Não automatizar correção para baixo nem assumir que ausência de resposta prova ausência de gravação. Quando conclusão de frete foi confirmada e consulta/promoção falhou, retornar conclusão confirmada com promoção incerta, orientar conferir e iniciar somente o trecho pendente, sem novo encerramento nem lançamento de duplicata. Não prometer persistência do formulário após fechar a página.

### Próximo protótipo transacional

Após resolver a reconstrução, executar em PostgreSQL descartável um protótipo de recibos privados, revisões e operação de encerramento em uma transação. Primeiro escrever testes negativos de vínculo entre contas e concorrência (viagem única por veículo, alteração de filhos enquanto encerra), depois escolher constraints e protocolo de escrita. Para teste de rollback, injetar erro dentro da transação de teste após primeira escrita; verificar ausência de recibo e de efeitos. Para resposta perdida, completar a operação e repetir exatamente o mesmo ID/entrada em uma segunda sessão; verificar resultado idêntico e ausência de nova alteração. Uma chave com entrada divergente deve falhar sem escrita. Versões esperadas precisam cobrir todos os dados usados no cálculo, não apenas o odômetro. Não criar RPC ou migration de produção até provar esses casos e definir compatibilidade de clientes antigos.
