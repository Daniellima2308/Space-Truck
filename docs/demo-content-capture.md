# Conta de demonstração para gravar conteúdo do Space Truck

## Finalidade

Gravar as telas reais da versão do aplicativo que está no checkout, com dados inteiramente fictícios. A demonstração não é uma conta da produção nem um modo secreto de entrar em spacetruckapp.com.

O roteiro abre a tela verdadeira de login, autentica o motorista de exemplo através de uma resposta local simulada e usa os componentes, as rotas e a lógica de apresentação do aplicativo sem alterá-los. Exibe painel, manutenção, histórico, ferramentas e operação. O cadastro de manutenção funciona em memória. Operações não previstas são recusadas.

## Executar em uma cópia local

Requisitos: Node e npm conforme o README, dependências instaladas e Chromium com suporte à gravação do Playwright.

```sh
npm ci
npx playwright install chromium
node --test scripts/demo/fixture-api.test.mjs
node scripts/demo/capture.mjs /caminho/local/para/capturas
```

O script gera um build de desenvolvimento local e abre um servidor **somente** em 127.0.0.1:4178. Use uma cópia de trabalho exclusiva, pois a compilação substitui o diretório gerado `dist`. Sem caminho de saída, os arquivos são criados na pasta temporária do sistema. Se necessário, configure `DEMO_CHROMIUM_PATH` para o binário Chromium instalado na máquina de gravação. Não é necessário configurar chaves Supabase ou TomTom.

O e-mail fictício usa o domínio reservado `example.invalid`. A senha e o token inválido para serviços externos são aleatórios e existem apenas na memória da execução. Não há conta, senha, sessão ou token real cadastrado.

## Saídas

- WebM gravados pelo navegador, em orientação vertical, sem áudio.
- PNG da UI real em resolução de dispositivo.
- Manifesto com commit, tamanho dos vídeos e origens externas bloqueadas.

A gravação de login serve para conferir a demonstração; não precisa aparecer em material promocional. Os outros clipes podem ser recortados e usados em Reels. A quilometragem, os preços e os nomes dos registros são exemplos, não recomendações comerciais ou de manutenção.

## Barreiras de segurança

O código de demo vive em `scripts/demo/`, fora de `src/`; não é importado no bundle. O script substitui a URL e a chave do Supabase por valores locais de demonstração e desativa explicitamente o bypass de preview. A rota da API usa uma origem local sem servidor, interceptada pelo Playwright; requisições para outras origens são abortadas, WebSockets e service workers estão bloqueados. Os dados são reconstruídos em memória a cada execução. A senha fictícia não é registrada no serviço real; não há comunicação com produção durante a captura.

A fixture não é uma emulação completa de Supabase, RLS ou regras de backend. O resultado comprova a renderização e o fluxo local de UI, não autenticação real, integração com serviços externos ou segurança de produção. Não publicar esse servidor e não alterar `VITE_ENABLE_DEV_PREVIEW` em produção. Para uma conta de homologação real, usar a autenticação normal em projeto separado e permissões legítimas.
