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
