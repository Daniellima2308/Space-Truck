# Consolidação estrutural — plano de execução

Data: 08/12/2026. Referência: main `c42a972bd8ebf2bcccdfd10c47ebbe5dcb908f0d`. Programa: [#254](https://github.com/Daniellima2308/Space-Truck/issues/254). Complementa [a auditoria histórica](../repository-audit.md), sem substituí-la.

## Estado e limites

Inventário completo da árvore: 495 arquivos, 272 em src, 28 migrations, 63 arquivos de teste/spec identificados. Revisão estática dirigida dos módulos operacionais, histórico SQL, funções Edge, configuração e testes; metadados do banco consultados somente em leitura. Não é certificação de segurança nem revisão linha a linha de todos os arquivos. Detalhes sensíveis ficam no espaço privado autorizado. Não reproduzir dados de clientes.

- Manter React/Vite/TypeScript/Supabase e módulos de domínio existentes; não reescrever.
- AppContext: 366 linhas; já delega mutations a seis hooks, mas retém oito consultas de carga, cache e orquestração de sync. FreightTab: 2549 linhas, diversos fluxos e estados; TripDetailPage: 1295; helpers: 726; offlineSync: 569. Contagem por split de linhas, incluindo a entrada vazia após a quebra final (uma linha a mais que wc -l nesses arquivos). Medida de tamanho não é critério de aceite.
- Seletores de domínio e testes existentes são ativos a preservar. Regras operacionais ainda têm caminhos REST online/offline separados; separar arquivos não resolverá atomicidade.
- #246 head 5e5de5a: 649/649 testes, 12 workflows, auditoria npm sem vulnerabilidades detectadas. Quinto ensaio autenticado 8 cenários em head anterior. #245 laboratório fe3ccb5: 33/33 cenários transacionais aprovados, baseline pgTAP aprovado, replay com adaptação descartável; não comprova arquitetura implantável.
- Replay estrito de migrations históricas permanece pendente. A lista de 28 versões coincide com a registrada no banco; isso não prova equivalência de schema.

## Execução em fatias pequenas

| Etapa | Entrega | Critério objetivo |
| --- | --- | --- |
| S0 Diagnóstico | Mapa de escritores, dependências, contratos e riscos; reproduzir casos duvidosos | Evidência por achado, proprietário da tarefa, teste ou motivo de adiamento; sem duplicar issues |
| S1 Segurança | Revisar RLS, relações de propriedade, armazenamento, funções, acesso beta, configuração e dependências | Contas sintéticas A/B e anônimo; acesso autorizado funciona e indevido falha; nenhum P0/P1 conhecido sem tratamento no fluxo liberado |
| S2 Operações | Consolidar #245/#246: estados explícitos, recibos, revisão e locks por agregado; começar por fechamento/início de frete e KM | Uma operação confirmada produz resultado coerente; falhas revertidas; retry não duplica; testes das duas ordens de corrida; sem gravar no banco remoto |
| S3 Offline/financeiro | Contratos tipados/versionados; intenção persistida antes do envio; recuperar respostas perdidas; validar cálculos, centavos e rateio | Fila legada preservada por conta; conflito não sobrescreve nem desaparece; reconexão, reload e abas testados; totais e rateios reconciliados |
| S4 Modularização | Extrair gradualmente formulários e diálogos do FreightTab; separar carregamento de dados, serviços de domínio, persistência e feedback | Mesmos fluxos e testes; responsabilidades claras, sem novas duplicações; medir benefício de desempenho antes de otimizar |
| S5 Estabilização | Reconstrução local do banco, jornadas autenticadas mobile/desktop, acessibilidade, desempenho, recuperação, validação de ambiente | Replay de referência reproduzível; testes essenciais e regressões aprovados; orçamento de desempenho medido e acordado; plano de rollback |
| S6 Evolução | Retomar features usando os contratos consolidados | Zero P0/P1 materiais conhecidos nos fluxos liberados, P2/P3 registrados; revisão e teste proporcionais; sem meta artificial de 100% de cobertura |

## Decisões arquiteturais candidatas

- Monólito modular, não microserviços. Interface chama casos de uso por domínio; serviços de persistência encapsulam contratos; UI não orquestra múltiplas gravações críticas. Servidor valida posse, estado, valores e transações. Operações locais e futuras integrações usam o mesmo contrato autorizado.
- Versionar payloads e resultados; distinguir confirmado, pendente local, resultado incerto, conflito, erro de validação. Não inferir sucesso de erro genérico ou de zero linhas. Persistir intenção e conta antes de enviar; reconciliação por recibo, não heurística de valores.
- Inventariar escritores diretos antes de revogar permissões; compatibilidade temporária explicitamente testada. Nenhuma remoção ou migração de fila sem estratégia de recuperação. Mudanças de schema, autenticação e configuração sensível requerem aprovação aplicável.
- Regras financeiras em domínio existente, com política documentada de arredondamento. Não migrar tipos monetários em massa sem teste de conversão e comparação de valores. Preservar semântica das viagens históricas.
- Medir paginação, carregamento inicial, renderizações e tamanho de bundles com dados sintéticos; não trocar biblioteca de estado por preferência. TypeScript mais estrito incrementalmente, após baseline de erros e gate definido.
- Teste de navegador atual cobre principalmente superfícies públicas; ampliar para jornadas operacionais reais com ambiente descartável e dispositivos móveis. Auditoria visual e PWA são pendentes de validação dinâmica, não inferir qualidade de screenshots inexistentes.

## Referências de evidência

- [#245](https://github.com/Daniellima2308/Space-Truck/issues/245), [#246](https://github.com/Daniellima2308/Space-Truck/pull/246), [CI 649 testes](https://github.com/Daniellima2308/Space-Truck/actions/runs/47979832971), [ensaio autenticado](https://github.com/Daniellima2308/Space-Truck/actions/runs/47976778006), [ensaio transacional](https://github.com/Daniellima2308/Space-Truck/actions/runs/47980004202).
- Arquivos de referência: src/context/AppContext.tsx, src/context/mutations, src/components/trip/FreightTab.tsx, src/domain/operation, src/lib/offlineQueue.ts, supabase/migrations, tests/e2e, tsconfig.app.json, package.json.

## Controle de escopo e colaboração

Começar pela investigação/mitigação de privacidade em ambiente isolado, em paralelo apenas com escopos não sobrepostos. A issue #254 é o índice; #245 e #246 conservam histórico. Não transformar sugestões cosméticas em bloqueios, nem ignorar riscos materiais para acelerar. Muse: revisão independente dos contratos de estados e matriz de testes sintéticos, registrar evidências na issue correspondente; não editar os mesmos arquivos em paralelo. Atualizar AGENT-HANDOFF.md em mudanças materiais. Nenhuma alteração de produção autorizada neste plano.
