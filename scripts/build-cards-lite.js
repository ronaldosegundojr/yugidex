// Gera `public/json/cards-lite.json` a partir de `data/cards.json`.
//
// O banco completo (YGOJSON) tem ~90 MB porque guarda efeitos em 10 idiomas,
// sets, IDs externos, legalidade etc. O app so usa uma parte disso, entao
// aqui montamos uma versao enxuta (~15 MB) que carrega muito mais rapido no
// navegador e no APK:
//   - nome + efeito (+ efeito de pendulo) em pt, en e ja;
//   - so o nome nos outros idiomas (a busca e a banlist casam por nome);
//   - imagens so com as URLs `card`/`art`;
//   - raridade do Master Duel e o id do YGOPRODeck (consulta de preco).
//
// Rode com `node scripts/build-cards-lite.js` (o `npm run build` ja roda
// sozinho via `prebuild`).
import fs from 'fs'

const SRC = './data/cards.json'
// Cartas lancadas depois do seu banco (geradas por scripts/merge-new-cards.js).
// Ficam em arquivo separado para nunca sobrescrever as traducoes do cards.json.
const SRC_NEW = './data/cards-novas.json'
const OUT_DIR = './public/json'
const OUT = `${OUT_DIR}/cards-lite.json`

const FULL_TEXT_LANGS = new Set(['pt', 'en', 'ja'])
const KEEP_FIELDS = [
  'id', 'cardType', 'attribute', 'type', 'classifications', 'level', 'rank',
  'atk', 'def', 'scale', 'linkArrows', 'passwords', 'subcategory',
  'monsterCardTypes', 'abilities', 'character', 'skillType', 'illegal',
]

if (!fs.existsSync(SRC)) {
  console.error(`[cards-lite] ${SRC} nao encontrado.`)
  process.exit(1)
}

// Evita regerar quando o arquivo de saida ja esta atualizado.
const newestSource = Math.max(
  fs.statSync(SRC).mtimeMs,
  fs.existsSync(SRC_NEW) ? fs.statSync(SRC_NEW).mtimeMs : 0,
  fs.statSync(new URL(import.meta.url)).mtimeMs,
)
if (fs.existsSync(OUT) && fs.statSync(OUT).mtimeMs >= newestSource && !process.argv.includes('--force')) {
  console.log('[cards-lite] ja atualizado, nada a fazer.')
  process.exit(0)
}

const cards = JSON.parse(fs.readFileSync(SRC, 'utf8'))
let added = 0
if (fs.existsSync(SRC_NEW)) {
  const ids = new Set(cards.map((c) => c.id))
  for (const card of JSON.parse(fs.readFileSync(SRC_NEW, 'utf8'))) {
    if (ids.has(card.id)) continue
    cards.push(card)
    added++
  }
}

const slimText = (text = {}) => {
  const out = {}
  for (const [lang, t] of Object.entries(text)) {
    if (!t) continue
    if (FULL_TEXT_LANGS.has(lang)) {
      const entry = {}
      if (t.name) entry.name = t.name
      if (t.effect) entry.effect = t.effect
      if (t.pendulumEffect) entry.pendulumEffect = t.pendulumEffect
      if (Object.keys(entry).length) out[lang] = entry
    } else if (t.name) {
      out[lang] = { name: t.name }
    }
  }
  return out
}

const lite = cards.map((card) => {
  const out = {}
  for (const key of KEEP_FIELDS) {
    const value = card[key]
    if (value === undefined || value === null) continue
    if (Array.isArray(value) && value.length === 0) continue
    out[key] = value
  }
  out.text = slimText(card.text)
  const images = (card.images || [])
    .map((img) => {
      const i = {}
      if (img.card) i.card = img.card
      if (img.art) i.art = img.art
      return i
    })
    .filter((i) => i.card || i.art)
  if (images.length) out.images = images
  if (card.masterDuel?.rarity) out.masterDuel = { rarity: card.masterDuel.rarity }
  const ygoprodeckId = card.externalIDs?.ygoprodeck?.id
  if (ygoprodeckId && !(card.passwords || []).length) {
    out.externalIDs = { ygoprodeck: { id: ygoprodeckId } }
  }
  return out
})

fs.mkdirSync(OUT_DIR, { recursive: true })
const json = JSON.stringify(lite)
fs.writeFileSync(OUT, json)
console.log(`[cards-lite] ${lite.length} cartas (${added} novas) -> ${OUT} (${(json.length / 1e6).toFixed(1)} MB)`)
