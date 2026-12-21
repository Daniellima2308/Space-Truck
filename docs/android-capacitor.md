# Space Truck no celular (Capacitor)

Decisões do Daniel (19/12/2026): conta Play pessoal (transfere depois),
nome **Space Truck**, teste fechado primeiro, APK de teste antes da loja.
App Store depois da Play, reaproveitando o mesmo Capacitor.

## O que existe

- `capacitor.config.ts`: `appId com.spacetruckapp.app`, nome Space Truck.
- `android/`: projeto Android do Capacitor 9 (minSdk 26, target 37),
  ícone oficial, permissões de microfone e câmera (Bino).
- `scripts/prepare-mobile.mjs`: depois do build web, a raiz do APK abre
  o app (`app.html`), não a home pública do site.
- `.github/workflows/android-apk.yml`: gera o APK debug instalável e
  publica como artefato `space-truck-apk-debug`.
- Login Google no APK: abre o navegador do sistema e volta por deep
  link `com.spacetruckapp.app://auth-callback`
  (`src/features/auth/nativeOAuth.ts` + intent-filter no manifesto).
  Esse endereço precisa estar nas **Redirect URLs** do Supabase
  (Authentication → URL Configuration); sem isso o Supabase ignora o
  retorno e joga o usuário na Site URL, fora do app.
  Liberado no projeto em 19/12/2026.

## Gerar o APK de teste

Sem PC: aba Actions do GitHub, workflow **Android APK (teste)**,
**Run workflow**, baixar o artefato e instalar no Android
(permitir instalação de fonte desconhecida quando o aparelho pedir).

Local (com JDK e Android SDK instalados):

```sh
npm ci
npm run build:mobile
cd android && ./gradlew assembleDebug
# APK em android/app/build/outputs/apk/debug/app-debug.apk
```

## Antes da Play Store (etapas seguintes)

1. Conta Play pessoal: US$ 25 uma vez; teste fechado com
   12 testadores por 14 dias seguidos antes de produção.
2. Chave de upload própria guardada fora do repositório
   (perder a chave = não atualiza o app na loja).
3. AAB assinado (`bundleRelease`), ficha da loja, screenshots,
   Data Safety (inclui áudio do Bino indo pro Google transcrever
   e caminho de exclusão de conta).

## Auditoria do APK (19/12/2026)

Varredura dos caminhos que quebram no nativo igual ao login Google
(origem `https://localhost`, WebView sem download, APIs web ausentes):

- Link de indicação e URLs públicas: nunca montar com
  `window.location.origin` no APK (`src/lib/nativeBridge.ts`).
- Confirmação de e-mail e recuperação de senha voltam pelo mesmo deep
  link do Google; recuperação cai em `/reset-password`.
- Termos/Privacidade/calculadora apontam pro site público.
- PDF de relatório e card da fila: no APK vão pra folha de
  compartilhar/salvar do Android (`@capacitor/filesystem` + `share`),
  porque download por âncora/blob não faz nada no WebView.
- Copiar usa `@capacitor/clipboard`; link externo programático abre no
  navegador do sistema (`@capacitor/browser`).
- Alertas de manutenção usam notificação local do Android
  (`@capacitor/local-notifications`); a Notification API não existe no
  WebView e o convite sumia.
- Botão voltar fecha diálogo aberto, depois navega, e só na raiz sai.
- Service worker não registra no APK (assets já vão dentro do app).
- Microfone/câmera/foto: permissões declaradas no manifesto; seletor de
  arquivo e `getUserMedia` são do WebView — validar no aparelho junto
  com login, PDF e notificação a cada APK novo.

## Atualização automática do APK (OTA, 21/12/2026)

O APK não precisa mais ser reinstalado a cada mudança de tela: a
camada web se atualiza sozinha, igual ao navegador.

- Plugin `@capgo/capacitor-updater` em modo **manual e
  auto-hospedado**: nenhum servidor da Capgo é contatado e
  `statsUrl` está desligado. Quem decide baixar é
  `src/lib/otaUpdate.ts`, sempre do nosso domínio.
- Cada deploy de produção publica `/ota/stable.json` (versão =
  commit, URL, checksum SHA-256, APK mínimo compatível) e
  `/ota/bundle-<commit>.zip` (~5 MB, só o que o app usa), gerados
  por `scripts/package-ota.mjs` dentro do `npm run build`. Preview,
  CI e dev não geram pacote.
- Na abertura o app aplica o pacote pendente antes da interface,
  confere o manifesto e, havendo versão nova, baixa em segundo
  plano com checksum conferido e deixa pendente pra abertura
  seguinte — aplicar na ida a segundo plano recarregaria o WebView
  e perderia formulário sendo preenchido. A confirmação de saúde
  (`notifyAppReady()`) só sai depois que a interface montou e
  pintou; sem ela, o plugin volta sozinho pro pacote anterior.
- Mudança nativa (plugin/permissão nova, ícone, login nativo)
  continua exigindo APK novo: subir o padrão de
  `OTA_MIN_NATIVE_VERSION_CODE` em `scripts/package-ota.mjs` no
  mesmo PR (atual: 2, o primeiro APK com OTA) ou definir a variável
  no ambiente de produção da Vercel. APK antigo demais ignora o
  pacote e segue funcionando na versão que tem.

## Assinatura fixa do APK (21/12/2026)

Com a chave presente, o **release** assina sempre com a mesma
chave e o APK novo instala por cima do antigo, sem desinstalar.
O debug nunca usa a chave fixa (APK depurável com a mesma
identidade substituiria o app de verdade). A chave e as senhas
vivem **fora do repositório**: variáveis `ANDROID_KEYSTORE_PATH`,
`ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`,
`ANDROID_KEY_PASSWORD` ou `android/keystore.properties` (ignorado
pelo git) com `storeFile`, `storePassword`, `keyAlias` e
`keyPassword`. Sem a chave completa, o release sai **sem
assinatura** (não instala) e o debug usa a assinatura de teste.

Perder a chave = nenhum APK futuro instala por cima (só
desinstalando). Guardar backup dela fora desta máquina é decisão
pendente do Daniel. O workflow do GitHub ainda gera APK com
assinatura de teste; pra ele assinar com a chave fixa, faltam os
secrets no repositório e a edição do workflow pela interface web.
