// Dados e layout do Criador de Cartas (baseado no cardmaker.net/yugioh).
// O canvas lógico tem exatamente 694x1013 (mesmas dimensoes dos moldes/bordas).

export const CARD_W = 694
export const CARD_H = 1013
export const FRAME_BASE = '/cardmaker'

// ---- Dimensoes reais para impressao (milimetros) ----
// Carta de Yu-Gi-Oh oficial: 59 x 86 mm. Folha A4: 210 x 297 mm.
export const CARD_MM_W = 59
export const CARD_MM_H = 86
export const A4_MM_W = 210
export const A4_MM_H = 297
// Matriz de cartas por folha A4 (3 colunas x 3 linhas = 9 cartas).
export const DECK_COLS = 3
export const DECK_ROWS = 3
export const DECK_PER_PAGE = DECK_COLS * DECK_ROWS

// Monta a URL de um recurso local (moldes, atributos, icones, fontes...).
export const frame = (path) =>
  FRAME_BASE + '/' + path.split('/').map(encodeURIComponent).join('/')

// ---- Tipos de carta (campo "background") ----
export const CARD_TYPES = [
  { value: 'normal', label: 'Monstro Normal' },
  { value: 'effect', label: 'Monstro de Efeito' },
  { value: 'pendulum', label: 'Monstro Pêndulo' },
  { value: 'ritual', label: 'Monstro Ritual' },
  { value: 'fusion', label: 'Fusão' },
  { value: 'synchro', label: 'Synchro' },
  { value: 'dark-synchro', label: 'Dark Synchro' },
  { value: 'xyz', label: 'Xyz' },
  { value: 'link', label: 'Link' },
  { value: 'spell', label: 'Magia (Spell)' },
  { value: 'trap', label: 'Armadilha (Trap)' },
  { value: 'token', label: 'Token' },
  { value: 'legendary-dragon', label: 'Legendary Dragon' },
  { value: 'obelisk', label: 'Deus Egípcio - Obelisk' },
  { value: 'ra', label: 'Deus Egípcio - Ra' },
  { value: 'slifer', label: 'Deus Egípcio - Slifer' },
]

// Tipos que usam a linha "[Spell Card]"/"[Trap Card]" e o icone de subtipo.
export const SPELL_TRAP_TYPES = ['spell', 'trap']

// ---- Atributos ----
export const ATTRIBUTES = [
  { value: 'dark', label: 'DARK (Trevas)' },
  { value: 'light', label: 'LIGHT (Luz)' },
  { value: 'fire', label: 'FIRE (Fogo)' },
  { value: 'water', label: 'WATER (Água)' },
  { value: 'earth', label: 'EARTH (Terra)' },
  { value: 'wind', label: 'WIND (Vento)' },
  { value: 'divine', label: 'DIVINE (Divino)' },
  { value: 'laugh', label: 'LAUGH' },
  { value: 'boss-start', label: 'Boss (Start)' },
  { value: 'boss-1', label: 'Boss (1)' },
  { value: 'boss-2', label: 'Boss (2)' },
  { value: 'boss-3', label: 'Boss (3)' },
]

// ---- Subtipos de Magia/Armadilha (icone) ----
// `types` indica para quais tipos a opcao aparece (Magia x Armadilha), conforme
// os subtipos oficiais do Yu-Gi-Oh.
export const SPELL_TRAP_ICONS = [
  { value: '', label: 'Normal', types: ['spell', 'trap'] },
  { value: 'continuous', label: 'Contínua', types: ['spell', 'trap'] },
  { value: 'quick-play', label: 'Rápida (Quick-Play)', types: ['spell'] },
  { value: 'equip', label: 'Equipar', types: ['spell'] },
  { value: 'field', label: 'Campo', types: ['spell'] },
  { value: 'ritual', label: 'Ritual', types: ['spell'] },
  { value: 'counter', label: 'Counter (Resposta)', types: ['trap'] },
]

// Opcoes de subtipo validas para o tipo atual (spell/trap).
export const spellTrapIconsFor = (type) =>
  SPELL_TRAP_ICONS.filter((s) => !s.types || s.types.includes(type))

export const RARITIES = [
  { value: 'common', label: 'Comum' },
  { value: 'silver', label: 'Prata (foil)' },
  { value: 'gold', label: 'Ouro (foil)' },
]

// Presets de cor do titulo (nome) no estilo das raridades YGO:
// Comum/Normal/Rara = preto/branco automatico; Super Rara = folha prata;
// Ultra/Secret Rara = folha ouro; Personalizada = cor livre; Automática =
// segue a raridade/holografico da carta (comportamento antigo).
export const NAME_COLOR_PRESETS = [
  { value: 'auto', label: 'Automática' },
  { value: 'common', label: 'Comum' },
  { value: 'normal', label: 'Normal' },
  { value: 'rare', label: 'Rara' },
  { value: 'super', label: 'Super Rara', foil: 'silver' },
  { value: 'ultra', label: 'Ultra Rara', foil: 'gold' },
  { value: 'secret', label: 'Secret Rara', foil: 'gold' },
  { value: 'custom', label: 'Personalizada' },
]

// Raridades padrao Master Duel (N = Normal, R = Rara, SR = Super Rara, UR = Ultra Rara)
export const MASTER_DUEL_RARITIES = [
  { code: 'N', value: 'normal', key: 'n', label: 'Normal' },
  { code: 'R', value: 'rare', key: 'r', label: 'Rara' },
  { code: 'SR', value: 'super', key: 'sr', label: 'Super Rara', foil: 'silver' },
  { code: 'UR', value: 'ultra', key: 'ur', label: 'Ultra Rara', foil: 'gold' },
]

export const LEVELS = Array.from({ length: 13 }, (_, i) => i)

// ---- Setas de Link (link-0 .. link-7) ----
// ordem igual ao cardmaker: 0=cima-esq, 1=cima, 2=cima-dir, 3=esq, 4=dir, 5=baixo-esq, 6=baixo, 7=baixo-dir
export const LINK_ARROWS = [
  { id: 0, key: 'upperleft', label: '↖' },
  { id: 1, key: 'top', label: '↑' },
  { id: 2, key: 'upperright', label: '↗' },
  { id: 3, key: 'left', label: '←' },
  { id: 4, key: 'right', label: '→' },
  { id: 5, key: 'lowerleft', label: '↙' },
  { id: 6, key: 'bottom', label: '↓' },
  { id: 7, key: 'lowerright', label: '↘' },
]

export const TIPO_PADRAO = {
  normal: 'Dragon / Normal',
  effect: 'Dragon / Effect',
  pendulum: 'Dragon / Pendulum',
  ritual: 'Dragon / Ritual',
  fusion: 'Dragon / Fusion',
  synchro: 'Dragon / Synchro',
  'dark-synchro': 'Dragon / Dark Synchro',
  xyz: 'Dragon / Xyz',
  link: 'Dragon / Link',
}

// ---- Traducao dos tipos de monstro (racas) do banco ----
// Valores presentes em cards.json (campo `type`). A chave e normalizada sem
// espacos, hifens ou underscores, entao "Winged Beast" e "wingedbeast" casam.
export const MONSTER_RACES_PT = {
  warrior: 'Guerreiro',
  machine: 'Máquina',
  fiend: 'Demônio',
  dragon: 'Dragão',
  spellcaster: 'Mago',
  fairy: 'Fada',
  beast: 'Besta',
  wingedbeast: 'Besta Alada',
  cyberse: 'Ciberso',
  aqua: 'Aqua',
  rock: 'Rocha',
  insect: 'Inseto',
  beastwarrior: 'Besta-Guerreira',
  zombie: 'Zumbi',
  plant: 'Planta',
  psychic: 'Psíquico',
  reptile: 'Réptil',
  pyro: 'Piro',
  fish: 'Peixe',
  dinosaur: 'Dinossauro',
  thunder: 'Trovão',
  seaserpent: 'Serpente Marinha',
  wyrm: 'Wyrm',
  illusion: 'Ilusão',
  divinebeast: 'Besta Divina',
  creatorgod: 'Deus Criador',
}

// Classificacoes que aparecem junto da raca (campo `classifications`).
export const MONSTER_CLASSIFICATIONS_PT = {
  normal: 'Normal',
  effect: 'Efeito',
  tuner: 'Regulador',
  pendulum: 'Pêndulo',
  ritual: 'Ritual',
  fusion: 'Fusão',
  synchro: 'Synchro',
  'darksynchro': 'Dark Synchro',
  xyz: 'Xyz',
  link: 'Link',
  flip: 'Flip',
  gemini: 'Gêmeos',
  spirit: 'Espírito',
  toon: 'Toon',
  union: 'União',
}

// ---- Layout (mesmas coordenadas do cardmaker.net) ----
// Cada campo devolve { x, y, w, h } em pixels do canvas 694x1013.
export function computeLayout(state) {
  const isTrapSpell = SPELL_TRAP_TYPES.includes(state.type)
  const isXyz = state.type === 'xyz'
  const isLink = state.type === 'link'
  const isDarkSynchro = state.type === 'dark-synchro'
  const isPendulum =
    (state.pendulum || state.type === 'pendulum') && !isTrapSpell && !isLink
  const showLevel = !isTrapSpell && !isLink

  return {
    isTrapSpell,
    isXyz,
    isLink,
    isDarkSynchro,
    isPendulum,
    showLevel,
    background: { x: 23, y: 23, w: CARD_W - 46, h: CARD_H - 46 },
    name: { x: 53, y: 38, w: 518, h: 79 },
    header: { x: 36, y: 38, w: 622, h: 79 },
    attribute: { x: 581, y: 44, w: 66, h: 66 },
    star: { y: 122, w: 44, h: 44 },
    artBox: { x: 59, y: 161, w: 577, h: 577 },
    picture: isPendulum
      ? { x: 45, y: 182, w: 603, h: 596 }
      : { x: 84, y: 186, w: 526, h: 526 },
    loreBorder: { x: 30, y: 743, w: 633, h: 225 },
    loreBackground: { x: 44, y: 754, w: 608, h: 204 },
    type: { x: 51, y: isPendulum ? 789 : 764, w: 586, h: 22 },
    effect: {
      x: 53,
      y: isPendulum ? 816 : isTrapSpell ? 754 : 791,
      w: 585,
      h: isPendulum ? 104 : isTrapSpell ? 200 : 131,
    },
    atkLabel: { x: isLink ? 368 : 380, y: 919, w: 140, h: 34 },
    atk: { x: isLink ? 374 : 386, y: 919, w: 118, h: 34 },
    defLabel: { x: 520, y: 919, w: 125, h: 34 },
    def: { x: 524, y: 919, w: 118, h: 34 },
    footerLine: { x: 52, y: 921, w: 588, h: 2 },
    linkLabel: { x: 515, y: 928, w: 100, h: 20 },
    linkNumber: { x: 515, y: 927, w: 125, h: 20 },
    // O icone de subtipo agora entra DENTRO dos colchetes ("[ Carta Armadilha X ]"),
    // entao a caixa do rotulo cobre toda a faixa (texto + icone).
    spellTrapIcon: { x: 570, y: 126, w: 38, h: 38 },
    spellTrapLabel: { x: 44, y: 126, w: 564, h: 38 },
    set: { x: isPendulum ? 54 : isLink ? 420 : 480, y: isPendulum ? 930 : 730, w: 140, h: 16 },
    serial: { x: 32, y: 969, w: 96, h: 16 },
    edition: { x: 132, y: 968, w: 200, h: 16 },
    year: { x: 338, y: 969, w: 290, h: 16 },
    creator: { x: 358, y: 969, w: 300, h: 16 },
    footer: { x: 32, y: 995, w: 624, h: 16 },
    hologram: { x: 637, y: 955, w: 36, h: 36 },
    pendulumTexture: { x: 23, y: 24, w: 648, h: 966 },
    pendulumArtbox: { x: 31, y: 168, w: 631, h: 611 },
    pendulumDesc: { x: 30, y: 622, w: 633, h: 346 },
    scaleBlue: { x: 50, y: 710, w: 40, h: 90 },
    scaleRed: { x: 604, y: 710, w: 40, h: 90 },
    effectPendulum: { x: 109, y: 644, w: 474, h: 126 },
    // posicao de cada estrela (indice 0 = primeira)
    starX: (i) =>
      (isXyz || isDarkSynchro ? 30 : CARD_W - 70) +
      (isXyz || isDarkSynchro ? 1 : -1) * ((i + 1) * 46),
    // posicoes das setas de link (on/off), condicionais p/ pendulo
    linkArrow: (id) => {
      const P = isPendulum
      switch (id) {
        case 0: return { x: P ? 16 : 46, y: 148, w: 82, h: 82 }
        case 1: return { x: 271, y: P ? 138 : 141, w: 152, h: 47 }
        case 2: return { x: P ? 596 : 566, y: 148, w: 82, h: 82 }
        case 3: return { x: P ? -4 : 35, y: P ? 470 : 373, w: 52, h: 152 }
        case 4: return { x: P ? 645 : 607, y: P ? 470 : 373, w: 52, h: 152 }
        case 5: return { x: P ? 16 : 46, y: P ? 902 : 670, w: 82, h: 82 }
        case 6: return { x: 271, y: P ? 951 : 709, w: 152, h: 47 }
        case 7: return { x: P ? 596 : 560, y: P ? 902 : 670, w: 82, h: 82 }
        default: return { x: 0, y: 0, w: 0, h: 0 }
      }
    },
  }
}

// Mapeamento dos campos de seta -> arquivo (on/off)
export const linkArrowFile = (key, on) => `other/link_${key}_${on ? 'on' : 'off'}.png`

// Caminho do fundo (background) do tipo da carta. Tipos desconhecidos (ex.:
// dados antigos de rascunho) caem no fundo de "effect" em vez de gerar um 404
// (backgrounds/undefined.png), que quebrava a exportacao PNG/PDF.
export const backgroundFile = (type) =>
  `backgrounds/${type && type !== 'pendulum' && CARD_TYPES.some((t) => t.value === type) ? type : 'effect'}.png`

// Caminho do atributo (para magias/armadilhas usa spell/trap). Assim como o
// fundo, valores desconhecidos caem em "dark" para nao gerar 404.
export const attributeFile = (state) => {
  const raw = SPELL_TRAP_TYPES.includes(state.type) ? state.type : state.attribute
  const valid = raw === 'spell' || raw === 'trap' || ATTRIBUTES.some((a) => a.value === raw)
  return `attributes/${valid ? raw : 'dark'}.png`
}

// Caminho das estrelas de nivel/rank
export const starFile = (state) => {
  if (state.type === 'xyz') return 'other/star_xyz.png'
  if (state.type === 'dark-synchro') return 'other/star_negative.png'
  return 'other/Star.png'
}

// Conta setas de link ativas
export const countLinkArrows = (arrows) =>
  LINK_ARROWS.reduce((sum, a) => sum + (arrows?.[a.id] ? 1 : 0), 0)

// Setas de Link do banco (YGOJSON) usam nomes diferentes dos IDs do editor.
// Converte a lista do banco para o formato { [id]: true } usado na carta.
const DB_LINK_ARROW_IDS = {
  topleft: 0,
  topcenter: 1,
  topright: 2,
  middleleft: 3,
  middleright: 4,
  bottomleft: 5,
  bottomcenter: 6,
  bottomright: 7,
}

export function linkArrowsFromDb(arrows) {
  const out = {}
  if (!Array.isArray(arrows)) return out
  for (const arrow of arrows) {
    const id = DB_LINK_ARROW_IDS[String(arrow).toLowerCase()]
    if (id !== undefined) out[id] = true
  }
  return out
}

// Tipos em que o nome/footer ficam em branco
export const isWhiteName = (state) =>
  state.type === 'xyz' ||
  state.type === 'dark-synchro' ||
  state.type === 'link' ||
  SPELL_TRAP_TYPES.includes(state.type)

export const isWhiteFooter = (state) => state.type === 'xyz' || state.type === 'dark-synchro'

export const isNormalMonster = (state) => state.type === 'normal'

// Estado inicial da criacao
export function defaultCardState() {
  return {
    type: 'effect',
    attribute: 'dark',
    name: '',
    monsterType: TIPO_PADRAO.effect,
    effect: '',
    atk: '',
    def: '',
    level: 4,
    pendulum: false,
    pendulumEffect: '',
    scaleBlue: 1,
    scaleRed: 1,
    scaleBlueSize: 16,
    scaleRedSize: 16,
    linkArrows: {},
    spellTrapIcon: '',
    rarity: 'common',
    mdRarity: 'n',
    // Acabamento metalizado/holografico (foil) aplicado sobre a carta inteira.
    holographic: false,
    set: '',
    serial: '',
    edition: '',
    year: String(new Date().getFullYear()),
    creator: '',
    art: '',
    footer: '',
    effectSize: 24,
    nameSize: 65,
    // Cor personalizada do titulo (nome). Vazio = automatica (preto/branco
    // conforme o tipo da carta).
    nameColor: '',
    // Preset de cor do titulo ('auto' | 'common' | 'normal' | 'rare' |
    // 'super' | 'ultra' | 'secret' | 'custom'). nameColor preenche quando o
    // preset e 'custom' e continua tendo prioridade absoluta no preview.
    nameColorPreset: 'auto',
    typeSize: 26,
    atkDefSize: 36,
    // Posicao personalizada dos textos arrastaveis no preview (em px do
    // canvas logico 694x1013). 0 = posicao padrao do molde.
    typeOffsetX: 0,
    typeOffsetY: 0,
    effectOffsetX: 0,
    effectOffsetY: 0,
    pendulumEffectOffsetX: 0,
    pendulumEffectOffsetY: 0,
    scaleBlueOffsetX: 0,
    scaleBlueOffsetY: 0,
    scaleRedOffsetX: 0,
    scaleRedOffsetY: 0,
    // ---- Formatacao do texto do efeito ----
    // autoFit = true reduz a fonte automaticamente para caber na caixa.
    // Cartas vindas do banco usam false (mantem o tamanho padrao do /criar-card).
    autoFit: true,
    effectAllowSymbols: true,
    effectLimitEnabled: false,
    effectLimit: 300,
    effectSpacing: 1.15,
    effectAlign: 'justify',
  }
}

// Converte uma carta do banco (enriquecida em App.jsx / cards.json) para o
// estado do criador, para poder editar nome/estrelas/texto e salvar como nova.
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '')

const monsterTypeKey = (value) =>
  String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '')

// Traduz uma raca do banco (ex.: "fiend" -> "Demônio"). Valores desconhecidos
// mantem o texto original capitalizado, para nao perder informacao.
export function translateMonsterRace(value) {
  const key = monsterTypeKey(value)
  if (!key) return ''
  return MONSTER_RACES_PT[key] || cap(value)
}

// Traduz uma classificacao (ex.: "effect" -> "Efeito").
export function translateMonsterClassification(value) {
  const key = monsterTypeKey(value)
  if (!key) return ''
  return MONSTER_CLASSIFICATIONS_PT[key] || cap(value)
}

// Monta a linha "Raça / Classificações" ja em portugues.
export function translateMonsterType(race, classifications = []) {
  const raceLabel = translateMonsterRace(race)
  const classLabels = (classifications || [])
    .map(translateMonsterClassification)
    .filter(Boolean)
  if (!raceLabel) return classLabels.join(' / ')
  return classLabels.length ? `${raceLabel} / ${classLabels.join(' / ')}` : raceLabel
}

// Categoria do tipo de carta do banco (usada para filtros e para montar o estado
// do criador): 'spell' | 'trap' | 'token' | 'link' | 'xyz' | 'synchro' |
// 'fusion' | 'ritual' | 'effect' | 'normal'.
export function dbCardCategory(card) {
  if (!card) return 'normal'
  const ct = String(card.cardType || '').toLowerCase()
  if (ct === 'spell') return 'spell'
  if (ct === 'trap') return 'trap'
  if (ct === 'token') return 'token'
  const monsterTypes = (card.monsterCardTypes || []).map((t) => String(t).toLowerCase())
  const classifications = (card.classifications || []).map((c) => String(c).toLowerCase())
  if (monsterTypes.includes('link')) return 'link'
  if (monsterTypes.includes('xyz')) return 'xyz'
  if (monsterTypes.includes('synchro')) return 'synchro'
  if (monsterTypes.includes('fusion')) return 'fusion'
  if (monsterTypes.includes('ritual') || classifications.includes('ritual')) return 'ritual'
  if (classifications.includes('effect')) return 'effect'
  return 'normal'
}

// Rotulo amigavel da edicao (YGOJSON: "1st" | "unlimited" | "limited").
export function editionLabel(edition) {
  if (edition === '1st') return '1st Edition'
  if (edition === 'unlimited') return 'Unlimited'
  if (edition === 'limited') return 'Limited Edition'
  return edition || ''
}

export function stateFromDbCard(card, printing = null) {
  if (!card) return defaultCardState()
  const base = defaultCardState()
  const text = card.text || {}
  const name = card._ptName || text.pt?.name || text.en?.name || ''

  const classifications = (card.classifications || []).map((c) => String(c).toLowerCase())
  const type = dbCardCategory(card)

  const attr = String(card.attribute || '').toLowerCase()
  const attribute = ATTRIBUTES.some((a) => a.value === attr) ? attr : base.attribute

  const translatedMonsterType = translateMonsterType(card.type, classifications)
  const monsterType = translatedMonsterType || base.monsterType

  const level = Number(card.level ?? card.rank ?? 0) || 0
  const atk = card.atk === undefined || card.atk === null ? '' : String(card.atk)
  const def = card.def === undefined || card.def === null ? '' : String(card.def)
  const effect = text.pt?.effect || text.en?.effect || ''

  const sub = String(card.subcategory || '').toLowerCase()
  const spellTrapIcon = SPELL_TRAP_ICONS.some(
    (i) => i.value && i.value === sub && (!i.types || i.types.includes(type)),
  )
    ? sub
    : ''

  // Usa apenas a arte (recorte), nunca a imagem completa da carta, para nao
  // criar o efeito de "carta dentro de carta" ao editar uma carta do banco.
  const art = card.images?.[0]?.art || (card.art && /art/i.test(String(card.art)) ? card.art : '') || ''

  // Dados de colecao: o Serial # e o passcode de 8 digitos impresso na carta.
  // Set/Edicao/Ano vem da impressao escolhida (padrao: a mais antiga em TCG EN).
  const serial = Array.isArray(card.passwords) && card.passwords.length ? String(card.passwords[0]) : ''

  return {
    ...base,
    type,
    attribute,
    name,
    monsterType,
    effect,
    atk,
    def,
    level,
    // Cartas Link do banco trazem as setas em `linkArrows`; converte para o
    // formato do editor para que o Link Rating apareca corretamente.
    linkArrows: type === 'link' ? linkArrowsFromDb(card.linkArrows) : base.linkArrows,
    spellTrapIcon,
    art,
    serial,
    set: printing?.code || '',
    edition: printing ? editionLabel(printing.edition) : '',
    year: printing?.year ? String(printing.year) : base.year,
    // Guarda o id da carta do banco para permitir trocar de impressao depois.
    dbCardId: card.id,
    // Mantem o padrao de tamanho do /criar-card (65 nome / 24 efeito): nao deixa
    // o ajuste automatico reduzir a fonte das cartas vindas do banco.
    nameSize: base.nameSize,
    effectSize: base.effectSize,
    typeSize: base.typeSize,
    atkDefSize: base.atkDefSize,
    autoFit: false,
  }
}
