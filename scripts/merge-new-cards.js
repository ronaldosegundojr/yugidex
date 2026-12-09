// Adiciona ao Yugidex as cartas novas de um YGOJSON atualizado SEM mexer no
// `data/cards.json` (onde estao as suas traducoes).
//
// Uso:
//   1. Baixe e extraia o aggregate.zip do YGOJSON:
//      https://github.com/iconmaster5326/YGOJSON/releases/download/v1/aggregate.zip
//   2. node scripts/merge-new-cards.js caminho/para/cards.json
//
// O script:
//   - le `data/cards.json` apenas para saber quais cartas voce ja tem (nao grava nada nele);
//   - pega do YGOJSON so as cartas que NAO existem la (por id, senha e nome em ingles);
//   - preenche o portugues nesta ordem de prioridade:
//       1) o que ja estiver em `data/cards-novas.json` (edicoes suas sao mantidas),
//       2) o texto oficial em PT que vier no YGOJSON,
//       3) as traducoes em `scripts/translations/novas-*.json` ({ "Nome EN": { name, effect, pendulumEffect } });
//   - grava o resultado em `data/cards-novas.json`.
// O `npm run build` junta `cards.json` + `cards-novas.json` no `cards-lite.json`.
import fs from 'fs'
import path from 'path'

const args = process.argv.slice(2)
const srcPath = args.find((a) => !a.startsWith('--'))
const basePath = (args.find((a) => a.startsWith('--base=')) || '--base=./data/cards.json').slice(7)
const OUT = './data/cards-novas.json'
const TR_DIR = './scripts/translations'

if (!srcPath || !fs.existsSync(srcPath)) {
  console.error('Uso: node scripts/merge-new-cards.js caminho/para/YGOJSON/cards.json')
  process.exit(1)
}

const base = JSON.parse(fs.readFileSync(basePath, 'utf8'))
const src = JSON.parse(fs.readFileSync(srcPath, 'utf8'))
const previous = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : []
const previousById = new Map(previous.map((c) => [c.id, c]))

const baseIds = new Set(base.map((c) => c.id))
const basePasswords = new Set(base.flatMap((c) => c.passwords || []).map(String))
const baseNames = new Set(base.map((c) => c.text?.en?.name).filter(Boolean))

// Nomes que mudaram no TCG (o YGOJSON as vezes traz o nome traduzido do OCG).
// { "nome OCG": "nome TCG" } — o nome OCG continua pesquisavel em text["en-ocg"].
const TCG_NAMES_PATH = path.join(TR_DIR, 'nomes-tcg.json')
const tcgNames = fs.existsSync(TCG_NAMES_PATH) ? JSON.parse(fs.readFileSync(TCG_NAMES_PATH, 'utf8')) : {}

const translations = {}
for (const file of fs.readdirSync(TR_DIR).filter((f) => /^novas-.*\.json$/.test(f)).sort()) {
  Object.assign(translations, JSON.parse(fs.readFileSync(path.join(TR_DIR, file), 'utf8')))
}

let official = 0
let translated = 0
let kept = 0
let untranslated = 0
const out = []

for (const card of src) {
  if (baseIds.has(card.id)) continue
  if ((card.passwords || []).some((p) => basePasswords.has(String(p)))) continue
  const en = card.text?.en
  if (!en?.name || baseNames.has(en.name)) continue

  const next = { ...card, text: { ...card.text } }
  const prevPt = previousById.get(card.id)?.text?.pt
  const tr = translations[en.name]

  if (prevPt?.name && prevPt.name !== en.name) {
    next.text.pt = prevPt
    kept++
  } else if (card.text?.pt?.name) {
    next.text.pt = { ...card.text.pt, fonte: 'oficial' }
    official++
  } else if (tr) {
    next.text.pt = { ...tr, fonte: 'traducao' }
    translated++
  } else {
    untranslated++
  }
  if (tcgNames[en.name]) {
    next.text['en-ocg'] = { name: en.name }
    next.text.en = { ...en, name: tcgNames[en.name] }
  }
  out.push(next)
}

out.sort((a, b) => a.text.en.name.localeCompare(b.text.en.name))
fs.writeFileSync(OUT, JSON.stringify(out, null, 1))
console.log(`[novas] ${out.length} cartas novas -> ${OUT}`)
console.log(`        mantidas: ${kept} | traduzidas: ${translated} | PT oficial: ${official} | sem traducao: ${untranslated}`)
