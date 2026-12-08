# Yugidex

Yu-Gi-Oh! companion web app built with **React 19**, **Vite** and **MUI**.

**Live:** https://yugidex.vercel.app

## Features

- Card search and deck builder with drag and drop
- Custom card maker (including pendulum scales) with PNG/PDF export
- Life-points screen with sound effects, soundtrack, calculator and 1- or 2-player modes
- Android APK that works offline (GitHub Actions)
- Battlefield screen with every Yu-Gi-Oh! zone (in progress, see `IMPLEMENTATION_PLAN.md`)

## Tech stack

| Area | Tools |
| --- | --- |
| UI | React 19, MUI, Emotion, React Router |
| Interactions | dnd-kit (drag and drop) |
| Export | html-to-image, jsPDF |
| OCR | Tesseract.js |
| Build / deploy | Vite, ESLint, Vercel |
| Android | Capacitor 9, GitHub Actions |

---

## Rodando localmente

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # gera dist/
```

`npm run dev` e `npm run build` rodam antes o `prepare-data`, que:

1. gera `public/json/cards-lite.json` (~21 MB) a partir de `data/cards.json` (~90 MB);
2. copia os arquivos do OCR (Tesseract) para `public/tesseract/`, para o
   "Escanear Carta" funcionar offline.

Os dois são gerados no build e ficam fora do git.

## Dados

| Arquivo | Uso |
| --- | --- |
| `data/cards.json` | Banco completo (YGOJSON). Fonte para o `cards-lite.json` e para os scripts de tradução. |
| `data/sets.json`, `series.json`... | Usados só pelos scripts (`build-printings.js`). Não vão para o app. |
| `public/json/printings.json` | Impressões/sets por carta (carregado sob demanda no Criador de Cards). |

Depois de atualizar `data/cards.json`, rode `node scripts/build-cards-lite.js --force`
(ou só `npm run build`).

## APK Android (GitHub Actions)

O workflow `.github/workflows/android-apk.yml` roda a cada push na `main`, em tags `v*`
e manualmente (aba **Actions → Android APK → Run workflow**). O APK fica em
**Artifacts** na página da execução; em tags `v*` também é publicado em uma Release.

O app funciona sem internet (banco de cartas, decks, pontos de vida, criador, OCR,
músicas e fotos ficam dentro do APK). Só as **imagens das cartas** e o **preço de
mercado** vêm da internet: com conexão, as imagens ficam em cache; sem conexão, o app
mostra o nome da carta no lugar da imagem.

### Assinatura (recomendado)

Sem chave, o workflow gera um APK *debug*: instala normalmente, mas cada build tem
uma assinatura diferente e o Android pede para desinstalar (perdendo decks salvos)
antes de atualizar. Para gerar APKs *release* que atualizam por cima:

1. Crie a chave uma única vez (o `keytool` vem com o Java / Android Studio) e
   **guarde o arquivo e as senhas em local seguro** — sem eles não dá para atualizar o app:

   ```bash
   keytool -genkeypair -v -keystore yugidex-release.jks -alias yugidex \
     -keyalg RSA -keysize 4096 -validity 10000
   ```

2. Cadastre os secrets do repositório (Settings → Secrets and variables → Actions),
   ou com o GitHub CLI:

   ```bash
   base64 -w0 yugidex-release.jks | gh secret set ANDROID_KEYSTORE_BASE64
   gh secret set ANDROID_KEYSTORE_PASSWORD
   gh secret set ANDROID_KEY_ALIAS --body yugidex
   gh secret set ANDROID_KEY_PASSWORD
   ```

   No PowerShell, troque a primeira linha por
   `[Convert]::ToBase64String([IO.File]::ReadAllBytes("yugidex-release.jks")) | gh secret set ANDROID_KEYSTORE_BASE64`.

### Gerar o APK no próprio PC (opcional)

Requer Node 24+, JDK 21 e Android Studio:

```bash
npm run android:sync          # build + npx cap sync android (cria android/ na 1ª vez com: npx cap add android)
npx cap open android          # abre no Android Studio
```

Os ícones e a splash ficam em `assets/` (gerados com `npx @capacitor/assets generate --android`).

## Link de deck compartilhado

No APK, o link "Compartilhar" aponta para `https://yugidex.vercel.app`. Para outro
domínio, defina `VITE_PUBLIC_URL` no build.

## Cartas novas (sem mexer nas suas traduções)

As cartas lançadas depois do `data/cards.json` ficam em `data/cards-novas.json`, gerado por
`scripts/merge-new-cards.js`. O `cards.json` **nunca é alterado**: o script só lê ele para saber
quais cartas você já tem. O build junta os dois arquivos no `cards-lite.json`.

Para atualizar de novo no futuro:

1. Baixe e extraia `https://github.com/iconmaster5326/YGOJSON/releases/download/v1/aggregate.zip`.
2. `node scripts/merge-new-cards.js caminho/para/cards.json`
3. `npm run build`

Prioridade do texto em PT de cada carta nova: o que já estiver no `cards-novas.json` (suas
edições) → texto oficial em PT do YGOJSON → traduções em `scripts/translations/novas-*.json`.
As traduções não oficiais ficam marcadas com `"fonte": "traducao"`.

## Author

Ronaldo Segundo Jr · [GitHub](https://github.com/ronaldosegundojr)
