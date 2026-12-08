# Laboratório #245 — compatibilidade e concorrência cruzada

Hipótese a validar, não proposta de implantação aprovada. O aplicativo antigo faz várias requisições REST independentes; o servidor não pode garantir atomicidade de uma operação composta sem um contrato comum. Revogar todo DML imediatamente quebraria operações e fila offline.

## Estratégia candidata

1. Inventariar todos os escritores (online, fila offline, Edge Functions, triggers e demais integrações). Definir quais colunas são puramente cadastrais. A lista experimental brand/model/year/plate não está aprovada para produção.
2. Introduzir contratos versionados e recibos duráveis; todos os escritores operacionais devem adquirir locks na mesma ordem (recibo, veículo, viagem, filhos ordenados) e validar revisão/posse.
3. Migrar o cliente e a fila offline sem inventar recibos para requisições legadas incertas. Preservar payloads pendentes; reconciliar estado observado antes de reaplicar, pedir decisão quando ambíguo.
4. Exigir atualização de versão por comportamento real no servidor, não confiar em header de versão ou flag controlada pelo cliente. Depois da migração e da reconciliação de pendências, bloquear escritas operacionais diretas; testar reversão e recuperação.
5. Separar edição cadastral permitida de alterações operacionais. Uma requisição mista contendo coluna proibida deve falhar inteira; cliente antigo que envia KM junto com cadastro ainda pode quebrar.
6. Não usar atualização monotônica para correção manual de KM: projetar operação explícita, auditada e validada contra histórico.

## Ensaio

concurrent_operations_lab.sql e run_finish_trip_lab.py adicionam avanço de KM controlado com recibo, revisão e lock do mesmo veículo; testam as duas ordens de concorrência, revalidação, replay, isolamento, rollback e grants por coluna. O resultado precisa ser confirmado em Actions. Não abrange todos os escritores, abastecimento, filhos concorrentes, sincronização PWA ou API pública. Não aplicar a produção nem mesclar branch de laboratório.
