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
