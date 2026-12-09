import { useState, useEffect, useMemo, useRef, useCallback, useDeferredValue, memo, lazy, Suspense } from 'react'
import { BrowserRouter, Routes, Route, NavLink } from 'react-router-dom'
import { DndContext, DragOverlay, useSensor, useSensors, PointerSensor, useDraggable, useDroppable } from '@dnd-kit/core'
import { YGOCard, YGOCardMini } from './YGOCard'
import { translateMonsterRace, translateMonsterType } from './cardMakerData'
import { isNativeApp, PUBLIC_SITE_URL } from './platform'
import { buildSearchBlob, normalizeText, searchTerms, cardSearchScore, sortBySearchScore } from './cardUtils'
import { BAN_LABELS, BAN_MAX_COPIES, BAN_SHORT_LABELS, BANLIST_EFFECTIVE, BANLIST_PREVIOUS_EFFECTIVE, banStatusFor, banChangeFor } from './banlistData'
import { cardPasscode, fetchMarketInfo } from './marketData'
import { downloadFile } from './downloadFile'
import { probAtLeastOne, drawIndividualHand, formatPercent } from './handOdds'
import { encodeDeckCode, decodeDeckCode } from './deckShare'
import './YGOCard.css'

// Paginas pesadas (OCR, PDF, sons, fotos) carregam sob demanda: o app abre
// mais rapido e so baixa o codigo de cada tela quando ela e usada.
const CardScanner = lazy(() => import('./CardScanner'))
const BattlePage = lazy(() => import('./BattlePage'))
const NoiteDaRapaziada = lazy(() => import('./NoiteDaRapaziada'))
const CardMakerPage = lazy(() => import('./CardMakerPage'))

const PageFallback = () => (
  <div className="page-fallback" role="status">
    <span className="page-fallback-spinner" aria-hidden="true" />
    Carregando...
  </div>
)

const ITEMS_PER_PAGE = 60

function useDebounce(value, delay) {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay)
    return () => clearTimeout(timer)
  }, [value, delay])
  return debounced
}

const ATTRIBUTE_PT = {
  light: 'Luz', dark: 'Trevas', water: 'Água', fire: 'Fogo',
  earth: 'Terra', wind: 'Vento', divine: 'Divino'
}

// Racas vem do banco sem espaco/hifen ("wingedbeast", "beastwarrior"); a
// traducao oficial fica em cardMakerData (mesma usada no criador de cards).
const translateAttribute = (attr) => ATTRIBUTE_PT[attr?.toLowerCase()] || attr

const translateRacePT = (race) => (race ? translateMonsterRace(race) : race)

const getTypeLabelPT = (type) => {
  const labels = {
    monster: 'Monstro', spell: 'Magia', trap: 'Armadilha',
    fusion: 'Fusão', synchro: 'Synchro', xyz: 'Xyz',
    link: 'Link', ritual: 'Ritual', token: 'Ficha (Token)', skill: 'Habilidade'
  }
  return labels[type] || type
}

// Pendulo NAO e Extra Deck na montagem: so Fusao/Synchro/Xyz/Link (inclusive
// os que tambem sao Pendulo).
const SUBCATEGORY_PT = {
  normal: 'Normal', continuous: 'Contínua', quickplay: 'Rápida', equip: 'Equipamento',
  field: 'de Campo', ritual: 'Ritual', counter: 'Resposta',
}

const EXTRA_DECK_TYPES = ['fusion', 'synchro', 'xyz', 'link']

const isExtraDeckCard = (card) => {
  const mct = card?.monsterCardTypes
  return Array.isArray(mct) && mct.some(t => EXTRA_DECK_TYPES.includes(t))
}

const DECK_LIMITS = { main: 60, extra: 15, side: 15 }
const DECK_SECTION_LABELS = { main: 'Main Deck', extra: 'Extra Deck', side: 'Side Deck' }
const MAX_COPIES = 3
const ZONE_TO_TYPE = { 'main-deck-zone': 'main', 'extra-deck-zone': 'extra', 'side-deck-zone': 'side' }
const sectionOf = (entry) => entry.deckType || 'main'
const copiesInDeck = (deck, cardId) => deck.reduce((sum, c) => (c.id === cardId ? sum + c.qty : sum), 0)

// Funcoes puras de deck: devolvem o novo deck ou { error } com o motivo.
// O limite de 3 copias vale para o deck inteiro (main + extra + side).
function tryAddToDeck(deck, card, deckType) {
  const target = deckType || (isExtraDeckCard(card) ? 'extra' : 'main')
  if (target === 'extra' && !isExtraDeckCard(card)) {
    return { error: 'Apenas monstros Fusão, Synchro, Xyz ou Link podem ficar no Extra Deck.' }
  }
  if (target === 'main' && isExtraDeckCard(card)) {
    return { error: 'Monstros Fusão, Synchro, Xyz e Link vão no Extra Deck (ou no Side Deck).' }
  }
  if (copiesInDeck(deck, card.id) >= MAX_COPIES) {
    return { error: `Máximo de ${MAX_COPIES} cópias da mesma carta no deck.` }
  }
  const sectionTotal = deck.reduce((sum, c) => (sectionOf(c) === target ? sum + c.qty : sum), 0)
  if (sectionTotal >= DECK_LIMITS[target]) {
    return { error: `${DECK_SECTION_LABELS[target]} cheio (máx ${DECK_LIMITS[target]} cartas).` }
  }
  const idx = deck.findIndex(c => c.id === card.id && sectionOf(c) === target)
  if (idx >= 0) return { deck: deck.map((c, i) => (i === idx ? { ...c, qty: c.qty + 1 } : c)) }
  return { deck: [...deck, { ...card, qty: 1, deckType: target }] }
}

// Remove 1 copia; sem deckType, tira da ultima secao onde a carta aparece.
function removeOneFromDeck(deck, cardId, deckType) {
  let idx = -1
  for (let i = deck.length - 1; i >= 0; i--) {
    if (deck[i].id === cardId && (!deckType || sectionOf(deck[i]) === deckType)) { idx = i; break }
  }
  if (idx < 0) return deck
  const entry = deck[idx]
  return entry.qty <= 1
    ? deck.filter((_, i) => i !== idx)
    : deck.map((c, i) => (i === idx ? { ...c, qty: c.qty - 1 } : c))
}

const cardNameKey = (card) => (card?._ptName || card?.text?.en?.name || card?.id || '').toLowerCase()

// Paginacao com janela ao redor da pagina atual (antes so mostrava 1..10).
function Pagination({ currentPage, totalPages, setCurrentPage, scrollTop = true, compact = false }) {
  if (totalPages <= 1) return null
  if (compact) {
    return (
      <nav className="pagination" aria-label="Paginação">
        <button className="page-btn" disabled={currentPage === 1} onClick={() => setCurrentPage(currentPage - 1)} aria-label="Página anterior">&laquo;</button>
        <span className="page-info">{currentPage} / {totalPages}</span>
        <button className="page-btn" disabled={currentPage === totalPages} onClick={() => setCurrentPage(currentPage + 1)} aria-label="Próxima página">&raquo;</button>
      </nav>
    )
  }
  const pages = []
  const start = Math.max(1, Math.min(currentPage - 2, totalPages - 4))
  const end = Math.min(totalPages, start + 4)
  for (let p = start; p <= end; p++) pages.push(p)
  const go = (p) => {
    setCurrentPage(p)
    if (scrollTop) window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  return (
    <nav className="pagination" aria-label="Paginação">
      <button className="page-btn" disabled={currentPage === 1} onClick={() => go(currentPage - 1)} aria-label="Página anterior">&laquo;</button>
      {start > 1 && <button className="page-btn" onClick={() => go(1)}>1</button>}
      {start > 2 && <span className="page-ellipsis">…</span>}
      {pages.map(p => (
        <button key={p} className={`page-btn ${currentPage === p ? 'active' : ''}`} onClick={() => go(p)}>{p}</button>
      ))}
      {end < totalPages - 1 && <span className="page-ellipsis">…</span>}
      {end < totalPages && <button className="page-btn" onClick={() => go(totalPages)}>{totalPages}</button>}
      <button className="page-btn" disabled={currentPage === totalPages} onClick={() => go(currentPage + 1)} aria-label="Próxima página">&raquo;</button>
    </nav>
  )
}

const DEFAULT_EXPORT_OPTIONS = {
  groupDuplicates: true,
  enumerate: true,
  includeSections: true,
  summary: true,
  namePT: true,
  nameEN: false,
  effect: false,
  cardType: false,
  level: false,
  attribute: false,
  race: false,
  atk: false,
  def: false,
  image: false
}

const ExportCheckbox = ({ label, checked, onChange, hint }) => (
  <label className="export-option">
    <input type="checkbox" checked={checked} onChange={onChange} />
    <span className="export-option-text">
      <span className="export-option-label">{label}</span>
      {hint && <span className="export-option-hint">{hint}</span>}
    </span>
  </label>
)

function ExportDeckModal({ open, options, onChange, preview, canExport, onExport, onClose }) {
  if (!open) return null
  const toggle = (key) => onChange({ ...options, [key]: !options[key] })
  const setDetails = (value) => onChange({
    ...options,
    effect: value, cardType: value, level: value, attribute: value,
    race: value, atk: value, def: value, image: value
  })
  const detailKeys = ['effect', 'cardType', 'level', 'attribute', 'race', 'atk', 'def', 'image']
  const allDetailsOn = detailKeys.every(k => options[k])
  const allDetailsOff = detailKeys.every(k => !options[k])

  return (
    <div className="modal active export-modal" onClick={onClose}>
      <div className="modal-content export-modal-content" onClick={e => e.stopPropagation()}>
        <button className="modal-close" onClick={onClose}>&times;</button>
        <div className="export-modal-header">
          <h2>Exportar Deck (.txt)</h2>
          <p>Escolha como as cartas devem ser organizadas no arquivo.</p>
        </div>
        <div className="export-modal-body">
          <div className="export-options-grid">
            <div className="export-section">
              <h4>Formato</h4>
              <ExportCheckbox
                label="Agrupar cópias de cartas iguais"
                hint="ex: Carta (QUANTIDADE DESEJADA: 3x)"
                checked={options.groupDuplicates}
                onChange={() => toggle('groupDuplicates')}
              />
              <ExportCheckbox
                label="Enumerar cartas (1, 2, 3...)"
                checked={options.enumerate}
                onChange={() => toggle('enumerate')}
              />
              <ExportCheckbox
                label="Dividir em Main / Extra / Side"
                checked={options.includeSections}
                onChange={() => toggle('includeSections')}
              />
              <ExportCheckbox
                label="Incluir resumo / estatísticas do deck"
                checked={options.summary}
                onChange={() => toggle('summary')}
              />
            </div>
            <div className="export-section">
              <h4>Nome da carta</h4>
              <ExportCheckbox
                label="Nome em português"
                checked={options.namePT}
                onChange={() => toggle('namePT')}
              />
              <ExportCheckbox
                label="Nome em inglês"
                hint="exibido junto ao nome em PT"
                checked={options.nameEN}
                onChange={() => toggle('nameEN')}
              />
              <h4 className="export-details-title">Detalhes da carta</h4>
              <div className="export-details-actions">
                <button type="button" className="btn-link" onClick={() => setDetails(!allDetailsOn)} disabled={allDetailsOn}>
                  Marcar todos
                </button>
                <button type="button" className="btn-link" onClick={() => setDetails(false)} disabled={allDetailsOff}>
                  Desmarcar todos
                </button>
              </div>
              <ExportCheckbox label="Efeito da carta" checked={options.effect} onChange={() => toggle('effect')} />
              <ExportCheckbox label="Tipo da carta" hint="Monstro / Magia / Armadilha" checked={options.cardType} onChange={() => toggle('cardType')} />
              <ExportCheckbox label="Nível" checked={options.level} onChange={() => toggle('level')} />
              <ExportCheckbox label="Atributo" checked={options.attribute} onChange={() => toggle('attribute')} />
              <ExportCheckbox label="Raça" checked={options.race} onChange={() => toggle('race')} />
              <ExportCheckbox label="ATK" checked={options.atk} onChange={() => toggle('atk')} />
              <ExportCheckbox label="DEF" checked={options.def} onChange={() => toggle('def')} />
              <ExportCheckbox label="URL da imagem" checked={options.image} onChange={() => toggle('image')} />
            </div>
          </div>
          <div className="export-preview">
            <h4>Prévia do arquivo</h4>
            <pre>{preview || '(deck vazio)'}</pre>
          </div>
        </div>
        <div className="export-modal-footer">
          <button type="button" className="btn" onClick={onClose}>Cancelar</button>
          <button type="button" className="btn btn-primary" onClick={onExport} disabled={!canExport}>Exportar .txt</button>
        </div>
      </div>
    </div>
  )
}

// Simulador de mao inicial (5 cartas) do Main Deck: chances exatas por carta
// (hipergeometrica) e sorteio visual de uma mao de exemplo.
// Simulador de mão visual estilo Master Duel com painel de inspeção à esquerda e cartas na mão
function HandSimulatorModal({ open, deckArray, onClose, lang = 'pt' }) {
  const [hand, setHand] = useState([])
  const [remainingDeck, setRemainingDeck] = useState([])
  const [selectedCard, setSelectedCard] = useState(null)
  const [cardLang, setCardLang] = useState(lang)
  const [showOdds, setShowOdds] = useState(false)
  const [handSize, setHandSize] = useState(5)

  useEffect(() => {
    setCardLang(lang)
  }, [lang])

  const total = useMemo(() => deckArray.reduce((sum, c) => sum + c.qty, 0), [deckArray])
  const odds = useMemo(() => {
    if (!total) return []
    return deckArray
      .map((c) => ({ card: c, prob: probAtLeastOne(total, c.qty, handSize) }))
      .sort((a, b) => b.prob - a.prob || b.card.qty - a.card.qty)
  }, [deckArray, total, handSize])

  const handleDraw = useCallback((count) => {
    if (!deckArray.length) return
    setHandSize(count)
    const result = drawIndividualHand(deckArray, count)
    setHand(result.hand)
    setRemainingDeck(result.remaining)
    if (result.hand.length > 0) {
      setSelectedCard(result.hand[0])
    }
  }, [deckArray])

  // Ao abrir o modal, sorteia automaticamente a mão inicial de 5 cartas
  useEffect(() => {
    if (open && total > 0 && hand.length === 0) {
      handleDraw(5)
    }
  }, [open, total, hand.length, handleDraw])

  const handleDrawOneMore = () => {
    if (remainingDeck.length === 0) return
    const nextCard = remainingDeck[0]
    setHand(prev => [...prev, nextCard])
    setRemainingDeck(prev => prev.slice(1))
    setSelectedCard(nextCard)
  }

  const close = () => {
    setHand([])
    setRemainingDeck([])
    setSelectedCard(null)
    setShowOdds(false)
    onClose()
  }

  const cardName = selectedCard
    ? (cardLang === 'pt'
        ? (selectedCard._ptName || selectedCard.text?.pt?.name || selectedCard.text?.en?.name)
        : (selectedCard.text?.en?.name || selectedCard._ptName))
    : ''

  const cardEffect = selectedCard
    ? (cardLang === 'pt'
        ? (selectedCard.text?.pt?.effect || selectedCard.text?.en?.effect || selectedCard.effect || 'Sem descrição ou efeito.')
        : (selectedCard.text?.en?.effect || selectedCard.text?.pt?.effect || selectedCard.effect || 'No effect text available.'))
    : ''

  const cardType = selectedCard?.cardType || ''
  const isMonster = cardType === 'monster' || (cardType !== 'spell' && cardType !== 'trap')
  const attrKey = selectedCard?.attribute?.toLowerCase() || (cardType === 'spell' ? 'spell' : cardType === 'trap' ? 'trap' : '')
  const banStatus = selectedCard ? banStatusFor(selectedCard) : 'unlimited'

  const getTypeBandLabel = (c) => {
    if (!c) return ''
    if (c.cardType === 'spell') {
      const sub = c.subcategory && c.subcategory !== 'normal' ? ` / ${c.subcategory}` : ''
      return `[Carta Mágica${sub}]`
    }
    if (c.cardType === 'trap') {
      const sub = c.subcategory && c.subcategory !== 'normal' ? ` / ${c.subcategory}` : ''
      return `[Carta Armadilha${sub}]`
    }
    const race = c.type || 'Monstro'
    const classList = Array.isArray(c.classifications)
      ? c.classifications.map(cl => cl.charAt(0).toUpperCase() + cl.slice(1)).join(' / ')
      : (c._cardType ? c._cardType.toUpperCase() : '')
    return `[${race}${classList ? ' / ' + classList : ''}]`
  }

  const getTypeBandClass = (c) => {
    if (!c) return ''
    if (c.cardType === 'spell') return 'band-spell'
    if (c.cardType === 'trap') return 'band-trap'
    const t = (c._cardType || '').toLowerCase()
    if (t === 'xyz') return 'band-xyz'
    if (t === 'synchro') return 'band-synchro'
    if (t === 'fusion') return 'band-fusion'
    if (t === 'ritual') return 'band-ritual'
    if (t === 'link') return 'band-link'
    if (c.classifications?.includes('normal')) return 'band-normal'
    return 'band-effect'
  }

  return (
    <div className={`modal md-hand-sim-modal ${open ? 'active' : ''}`} onClick={close}>
      <div className="modal-content md-hand-sim-content" onClick={(e) => e.stopPropagation()}>
        <button className="modal-close" onClick={close}>&times;</button>

        {total === 0 ? (
          <div className="md-hand-sim-empty">
            <h3>Simulador de Mão</h3>
            <p>Adicione cartas ao Main Deck para poder simular a mão inicial.</p>
          </div>
        ) : (
          <div className="md-hand-sim-layout">
            {/* PAINEL ESQUERDO: INSPEÇÃO DA CARTA ESTILO MASTER DUEL */}
            <aside className="md-sim-left-panel">
              {selectedCard ? (
                <div className="md-card-inspector">
                  {/* Cabeçalho do painel: Nome + Atributo */}
                  <div className="md-insp-header">
                    <h3 className="md-insp-name" title={cardName}>{cardName}</h3>
                    {attrKey && (
                      <img
                        className="md-insp-attr"
                        src={`/cardmaker/attributes/${attrKey}.png`}
                        alt={attrKey}
                        onError={(e) => { e.currentTarget.style.display = 'none' }}
                      />
                    )}
                  </div>

                  {/* Linha da imagem e atributos rápidos */}
                  <div className="md-insp-preview-row">
                    <div className="md-insp-img-box">
                      <CardImage card={selectedCard} alt={cardName} />
                      {selectedCard._rarity && (
                        <span className={`deck-card-rarity rarity-${selectedCard._rarity}`}>
                          {selectedCard._rarity.toUpperCase()}
                        </span>
                      )}
                      {banStatus !== 'unlimited' && (
                        <span className={`deck-card-ban ${banStatus}`}>
                          {BAN_SHORT_LABELS[banStatus]}
                        </span>
                      )}
                    </div>
                    <div className="md-insp-stats-box">
                      {isMonster ? (
                        <>
                          <div className="md-insp-stat-item level">
                            <img src="/cardmaker/other/Star.png" alt="★" className="md-insp-star" />
                            <span>{selectedCard.rank ? `Classe ${selectedCard.rank}` : selectedCard.linkRating ? `Link-${selectedCard.linkRating}` : `Nível ${selectedCard.level || 0}`}</span>
                          </div>
                          <div className="md-insp-stat-item atk">
                            <span className="md-insp-label">ATK</span>
                            <span className="md-insp-val">{selectedCard.atk !== undefined ? selectedCard.atk : '?'}</span>
                          </div>
                          <div className="md-insp-stat-item def">
                            <span className="md-insp-label">DEF</span>
                            <span className="md-insp-val">{selectedCard.def !== undefined ? selectedCard.def : (selectedCard.cardType === 'link' ? '-' : '?')}</span>
                          </div>
                          {selectedCard.scale !== undefined && (
                            <div className="md-insp-stat-item scale">
                              <span className="md-insp-label">Escala</span>
                              <span className="md-insp-val">{selectedCard.scale}</span>
                            </div>
                          )}
                        </>
                      ) : (
                        <div className="md-insp-stat-item type">
                          <span className="md-insp-label">{selectedCard.cardType === 'spell' ? 'Mágica' : 'Armadilha'}</span>
                          <span className="md-insp-val">{selectedCard.subcategory || 'Normal'}</span>
                        </div>
                      )}
                      {selectedCard._rarity && (
                        <div className="md-insp-rarity-row">
                          <span className={`md-rarity-badge ${selectedCard._rarity}`}>{selectedCard._rarity.toUpperCase()}</span>
                          <span className="md-insp-rarity-text">
                            {selectedCard._rarity === 'ur' ? 'Ultra Rara' : selectedCard._rarity === 'sr' ? 'Super Rara' : selectedCard._rarity === 'r' ? 'Rara' : 'Normal'}
                          </span>
                        </div>
                      )}
                      {banStatus !== 'unlimited' && (
                        <div className="md-insp-ban-row">
                          <span className={`deck-card-ban ${banStatus}`}>{BAN_SHORT_LABELS[banStatus]}</span>
                          <span className="md-insp-ban-text">{BAN_LABELS[banStatus]}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Faixa horizontal de Tipo/Classificação */}
                  <div className={`md-insp-type-band ${getTypeBandClass(selectedCard)}`}>
                    {getTypeBandLabel(selectedCard)}
                  </div>

                  {/* Seletor de idioma do efeito */}
                  <div className="md-insp-lang-row">
                    <span>Descrição / Efeito</span>
                    <div className="lang-toggle mini">
                      <button type="button" className={cardLang === 'pt' ? 'active' : ''} onClick={() => setCardLang('pt')}>PT</button>
                      <button type="button" className={cardLang === 'en' ? 'active' : ''} onClick={() => setCardLang('en')}>EN</button>
                    </div>
                  </div>

                  {/* Caixa de Texto do Efeito */}
                  <div className="md-insp-effect-box">
                    {cardEffect}
                  </div>
                </div>
              ) : (
                <div className="md-insp-placeholder">
                  <p>Passe o mouse ou toque em uma carta da mão para ver sua descrição completa aqui.</p>
                </div>
              )}
            </aside>

            {/* PAINEL DIREITO: ARENA DE DUELO E MÃO */}
            <main className="md-sim-main-panel">
              <div className="md-sim-topbar">
                <div className="md-sim-topbar-info">
                  <span className="md-sim-badge">Main Deck: {total} cartas</span>
                  <span className="md-sim-remaining">Restantes no Deck: {remainingDeck.length}</span>
                </div>
                <div className="md-sim-actions">
                  <button type="button" className={`md-sim-action-btn ${handSize === 5 ? 'active' : ''}`} onClick={() => handleDraw(5)}>
                    Sortear 5 Cartas (1º)
                  </button>
                  <button type="button" className={`md-sim-action-btn ${handSize === 6 ? 'active' : ''}`} onClick={() => handleDraw(6)}>
                    Sortear 6 Cartas (2º)
                  </button>
                  <button type="button" className="md-sim-action-btn draw-one" onClick={handleDrawOneMore} disabled={remainingDeck.length === 0} title="Comprar 1 carta a mais do deck">
                    +1 Carta ({remainingDeck.length})
                  </button>
                  <button type="button" className={`md-sim-action-btn odds-btn ${showOdds ? 'active' : ''}`} onClick={() => setShowOdds(p => !p)}>
                    {showOdds ? 'Ocultar Chances' : 'Chances (%)'}
                  </button>
                </div>
              </div>

              {/* Arena do Duelo com a Mão */}
              <div className="md-sim-duel-arena">
                <div className="md-sim-arena-header">
                  <span>Mão de Duelo ({hand.length} cartas)</span>
                  <span className="md-sim-arena-hint">Passe o mouse ou toque para inspecionar</span>
                </div>

                <div className="md-sim-hand-cards">
                  {hand.map((card, idx) => {
                    const isSelected = selectedCard && (selectedCard.id === card.id || selectedCard === card)
                    const ban = banStatusFor(card)
                    return (
                      <div
                        key={`${card.id}_${idx}`}
                        className={`md-sim-hand-card ${isSelected ? 'active-card' : ''}`}
                        onMouseEnter={() => setSelectedCard(card)}
                        onClick={() => setSelectedCard(card)}
                      >
                        <div className="md-sim-card-slot">
                          <CardImage card={card} />
                          {card._rarity && (
                            <span className={`deck-card-rarity rarity-${card._rarity}`}>
                              {card._rarity.toUpperCase()}
                            </span>
                          )}
                          {ban !== 'unlimited' && (
                            <span className={`deck-card-ban ${ban}`}>
                              {BAN_SHORT_LABELS[ban]}
                            </span>
                          )}
                          <span className="md-sim-slot-num">#{idx + 1}</span>
                        </div>
                        <div className="md-sim-card-name" title={card._ptName}>{card._ptName}</div>
                      </div>
                    )
                  })}
                </div>
              </div>

              {/* Seção Opcional de Probabilidades Hipergeométricas */}
              {showOdds && (
                <div className="md-sim-odds-section">
                  <h4>Chance exata de abrir com pelo menos 1 cópia nas {handSize} primeiras cartas:</h4>
                  <div className="hand-sim-list">
                    {odds.map(({ card, prob }) => (
                      <div
                        key={card.id}
                        className="hand-sim-row"
                        style={{ cursor: 'pointer' }}
                        onClick={() => setSelectedCard(card)}
                      >
                        <span className="hand-sim-bar" style={{ width: `${Math.max(2, prob * 100)}%` }} />
                        <span className="hand-sim-name">{card._ptName}</span>
                        <span className="hand-sim-copies">x{card.qty}</span>
                        <span className="hand-sim-prob">{formatPercent(prob)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </main>
          </div>
        )}
      </div>
    </div>
  )
}

// Imagem da carta com fallback: sem internet (APK offline) as imagens do
// YGOPRODeck nao carregam, entao mostramos o nome em um "verso" estilizado.
function CardImage({ card, alt, className = '' }) {
  const [failed, setFailed] = useState(false)
  if (!card?._image || failed) {
    return (
      <div className={`card-img-fallback ${className}`} title={alt || card?._ptName}>
        <span>{alt || card?._ptName}</span>
      </div>
    )
  }
  return (
    <img
      className={className}
      src={card._image}
      alt={alt || card._ptName}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
    />
  )
}

const SimpleCard = ({ card, onClick }) => (
  <div className="simple-card" onClick={() => onClick(card)}>
    <div className="deck-card-badges">
      {card._rarity && (
        <span className={`deck-card-rarity rarity-${card._rarity}`} title={`Raridade Master Duel: ${card._rarity.toUpperCase()}`}>
          {card._rarity.toUpperCase()}
        </span>
      )}
    </div>
    <CardImage card={card} />
  </div>
)

const MemoSimpleCard = memo(SimpleCard)

// ---- Filtros em dropdown (Raridade / Banlist / Opcoes) para a biblioteca ----
const RARITY_OPTS = [
  { key: 'n', code: 'N', label: 'Normal' },
  { key: 'r', code: 'R', label: 'Rara' },
  { key: 'sr', code: 'SR', label: 'Super Rara' },
  { key: 'ur', code: 'UR', label: 'Ultra Rara' },
  { key: 'none', code: '—', label: 'Sem raridade' },
]
const ALL_RARITY_KEYS = RARITY_OPTS.map((o) => o.key)

const BAN_OPTS = [
  { key: 'unlimited', short: '3', label: 'Ilimitada', tip: 'Ilimitada (Liberada): até 3 cópias da mesma carta no deck.' },
  { key: 'limited', short: '1', label: 'Limitada', tip: 'Limitada: no máximo 1 cópia da mesma carta no deck.' },
  { key: 'semilimited', short: '2', label: 'Semi', tip: 'Semi-limitada: pode ter até 2 cópias da mesma carta no deck.' },
  { key: 'forbidden', short: '0', label: 'Proibida', tip: 'Proibida (banida): não pode ter nenhuma cópia no deck.' },
]
const ALL_BAN_KEYS = BAN_OPTS.map((o) => o.key)

function useOutsideClose(open, setOpen) {
  const ref = useRef(null)
  useEffect(() => {
    if (!open) return undefined
    const onDoc = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [open, setOpen])
  return ref
}

function RarityDropdown({ value, onChange }) {
  const [open, setOpen] = useState(false)
  const ref = useOutsideClose(open, setOpen)
  const selected = ALL_RARITY_KEYS.filter((k) => value.includes(k))
  const allOn = selected.length === ALL_RARITY_KEYS.length
  const toggle = (key) => {
    const next = selected.includes(key)
      ? selected.filter((k) => k !== key)
      : ALL_RARITY_KEYS.filter((k) => selected.includes(k) || k === key)
    onChange(next)
  }
  return (
    <div className="lib-dropdown" ref={ref}>
      <button
        type="button"
        className={`lib-dropdown-btn${allOn ? '' : ' has-value'}`}
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        title="Filtrar por raridade"
      >
        <span className="lib-dropdown-lead">
          <span className="md-rarity-icon ur">UR</span>
          <span>{allOn ? 'Raridade' : `Raridade (${selected.length})`}</span>
        </span>
        <span className="lib-dropdown-caret">▾</span>
      </button>
      {open && (
        <div className="lib-dropdown-menu">
          {RARITY_OPTS.map((opt) => (
            <label key={opt.key} className="lib-dropdown-check" title={opt.label}>
              <span className={`md-rarity-badge ${opt.key}`}>{opt.code}</span>
              <span>{opt.label}</span>
              <input type="checkbox" checked={value.includes(opt.key)} onChange={() => toggle(opt.key)} />
            </label>
          ))}
        </div>
      )}
    </div>
  )
}

function BanDropdown({ value, onChange }) {
  const [open, setOpen] = useState(false)
  const ref = useOutsideClose(open, setOpen)
  const selected = ALL_BAN_KEYS.filter((k) => value.includes(k))
  const allOn = selected.length === ALL_BAN_KEYS.length
  const toggle = (key) => {
    const next = selected.includes(key)
      ? selected.filter((k) => k !== key)
      : ALL_BAN_KEYS.filter((k) => selected.includes(k) || k === key)
    onChange(next)
  }
  return (
    <div className="lib-dropdown" ref={ref}>
      <button
        type="button"
        className={`lib-dropdown-btn${allOn ? '' : ' has-value'}`}
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        title="Filtrar por status da banlist"
      >
        <span className="lib-dropdown-lead">
          <span className="md-ban-icon">!</span>
          <span>{allOn ? 'Banlist' : `Banlist (${selected.length})`}</span>
        </span>
        <span className="lib-dropdown-caret">▾</span>
      </button>
      {open && (
        <div className="lib-dropdown-menu">
          {BAN_OPTS.map((opt) => (
            <label key={opt.key} className="lib-dropdown-check" title={opt.tip}>
              <span className={`md-ban-badge ${opt.key}`}>{opt.short}</span>
              <span>{opt.label}</span>
              <input type="checkbox" checked={value.includes(opt.key)} onChange={() => toggle(opt.key)} />
            </label>
          ))}
        </div>
      )}
    </div>
  )
}

function LibraryOptionsDropdown({ options, setOptions, onChange }) {
  const [open, setOpen] = useState(false)
  const ref = useOutsideClose(open, setOpen)
  const items = [
    { key: 'groupDuplicates', label: 'Agrupar cartas repetidas' },
    { key: 'hideInDeck', label: 'Ocultar cartas já no deck', reset: true },
    { key: 'hideForbidden', label: 'Ocultar cartas proibidas', reset: true, title: `Oculta as cartas proibidas na banlist TCG ${BANLIST_EFFECTIVE}` },
    { key: 'compactGrid', label: 'Modo compacto (mais cartas)' },
  ]
  const activeCount = items.filter((i) => options[i.key]).length
  return (
    <div className="lib-dropdown" ref={ref}>
      <button
        type="button"
        className={`lib-dropdown-btn${activeCount ? ' has-value' : ''}`}
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        title="Opções da biblioteca"
      >
        <span className="lib-dropdown-lead">
          <span className="lib-dropdown-caret">⚙</span>
          <span>Opções{activeCount ? ` (${activeCount})` : ''}</span>
        </span>
        <span className="lib-dropdown-caret">▾</span>
      </button>
      {open && (
        <div className="lib-dropdown-menu">
          {items.map((item) => (
            <label key={item.key} className="lib-dropdown-check" title={item.title}>
              <span>{item.label}</span>
              <input
                type="checkbox"
                checked={!!options[item.key]}
                onChange={(e) => {
                  setOptions((prev) => ({ ...prev, [item.key]: e.target.checked }))
                  if (item.reset && onChange) onChange()
                }}
              />
            </label>
          ))}
        </div>
      )}
    </div>
  )
}

function CardsView({ cards, filteredCards, filteredByType, currentPage, setCurrentPage, setModalCard, searchTerm, setSearchTerm, typeFilter, setTypeFilter, raceFilter, setRaceFilter, attrFilter, setAttrFilter, banFilter, setBanFilter, races, lang, setLang, onOpenScanner }) {
  const [expandedTypes, setExpandedTypes] = useState({})

  const totalPages = Math.ceil(filteredCards.length / ITEMS_PER_PAGE)
  const paginatedCards = filteredCards.slice((currentPage - 1) * ITEMS_PER_PAGE, currentPage * ITEMS_PER_PAGE)

  const allCardTypes = [
    { key: 'monster', label: 'Monstros', type: 'monster' },
    { key: 'spell', label: 'Magias', type: 'spell' },
    { key: 'trap', label: 'Armadilhas', type: 'trap' },
    { key: 'xyz', label: 'Xyz', type: 'xyz' },
    { key: 'synchro', label: 'Synchro', type: 'synchro' },
    { key: 'fusion', label: 'Fusão', type: 'fusion' },
    { key: 'ritual', label: 'Ritual', type: 'ritual' },
    { key: 'link', label: 'Link', type: 'link' }
  ]

  // Mostra 20 por grupo e cresce aos poucos (antes "ver todas" renderizava
  // milhares de cartas de uma vez e travava o celular).
  const showMore = (type) => setExpandedTypes(prev => ({ ...prev, [type]: (prev[type] || 20) + 120 }))
  const showLess = (type) => setExpandedTypes(prev => ({ ...prev, [type]: 20 }))

  const raceOptions = useMemo(
    () => Array.from(races).map(race => ({ race, label: translateRacePT(race) })).sort((a, b) => a.label.localeCompare(b.label, 'pt-BR')),
    [races]
  )

  const hasFilter = searchTerm || typeFilter || raceFilter || attrFilter || banFilter

  return (
    <section className="view active">
      <div className="search-container">
        <div className="search-box">
          <input 
            type="text" 
            className="search-input" 
            placeholder="Buscar por nome, efeito ou qualquer texto (ex: yubel, destruir)..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
          <div className="lang-toggle">
            <button className={lang === 'pt' ? 'active' : ''} onClick={() => setLang('pt')}>PT</button>
            <button className={lang === 'en' ? 'active' : ''} onClick={() => setLang('en')}>EN</button>
            <button className={lang === 'ja' ? 'active' : ''} onClick={() => setLang('ja')}>JP</button>
          </div>
        </div>
        <button className="scanner-open-btn" onClick={onOpenScanner}>
          <span className="scanner-open-btn-icon">📷</span>
          <span>Escanear Carta</span>
        </button>
        <div className="filter-group">
          <select className="filter-select" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
            <option value="">Todos os Tipos</option>
            <option value="monster">Monstro</option>
            <option value="spell">Magia</option>
            <option value="trap">Armadilha</option>
            <option value="xyz">Xyz</option>
            <option value="synchro">Synchro</option>
            <option value="fusion">Fusão</option>
            <option value="ritual">Ritual</option>
            <option value="link">Link</option>
            <option value="token">Ficha (Token)</option>
          </select>
          <select className="filter-select" value={raceFilter} onChange={(e) => setRaceFilter(e.target.value)}>
            <option value="">Todas as Raças</option>
            {raceOptions.map(({ race, label }) => (
              <option key={race} value={race}>{label}</option>
            ))}
          </select>
          <select className="filter-select" value={attrFilter} onChange={(e) => setAttrFilter(e.target.value)}>
            <option value="">Todos os Atributos</option>
            <option value="LIGHT">Luz</option>
            <option value="DARK">Trevas</option>
            <option value="WATER">Água</option>
            <option value="FIRE">Fogo</option>
            <option value="EARTH">Terra</option>
            <option value="WIND">Vento</option>
            <option value="DIVINE">Divino</option>
          </select>
          <select
            className="filter-select"
            value={banFilter}
            onChange={(e) => setBanFilter(e.target.value)}
            title={`Banlist TCG ${BANLIST_EFFECTIVE}`}
          >
            <option value="">Todas as listas ({BANLIST_EFFECTIVE})</option>
            <option value="forbidden">Proibidas (0)</option>
            <option value="limited">Limitadas (1)</option>
            <option value="semilimited">Semi-limitadas (2)</option>
            <option value="unlimited">Liberadas (3)</option>
          </select>
        </div>
      </div>

      {hasFilter ? (
        filteredCards.length === 0 ? (
          <div className="no-cards"><h3>Nenhuma carta encontrada</h3><p>Tente ajustar seus filtros de busca</p></div>
        ) : (
          <>
            <div className="cards-section">
              {allCardTypes.map(({ key, label, type }) => {
                const group = filteredByType[type]
                if (!group || group.length === 0) return null
                const paginated = paginatedCards.filter(c => c._cardType === type)
                if (paginated.length === 0 && group.length > 0 && currentPage !== 1) return null
                return (
                  <div key={key} className="cards-group">
                    <h3 className="group-title">{label} ({group.length})</h3>
                    <div className="simple-card-grid">
                      {paginated.map(card => (
                        <MemoSimpleCard key={card.id} card={card} onClick={setModalCard} />
                      ))}
                    </div>
                  </div>
                )
              })}
            </div>
            <Pagination currentPage={currentPage} totalPages={totalPages} setCurrentPage={setCurrentPage} />
          </>
        )
      ) : (
        <div className="cards-section">
          {allCardTypes.map(({ key, label, type }) => {
            const typeCards = cards._byType?.[type] || []
            const shown = expandedTypes[key] || 20
            const displayCards = typeCards.slice(0, shown)
            if (typeCards.length === 0) return null
            
            return (
              <div key={key} className="cards-group">
                <div className="group-header">
                  <h3 className="group-title">{label} ({typeCards.length})</h3>
                  <div className="group-header-actions">
                    {shown > 20 && (
                      <button className="view-all-btn ghost" onClick={() => showLess(key)}>Ver menos</button>
                    )}
                    {typeCards.length > shown && (
                      <button className="view-all-btn" onClick={() => showMore(key)}>
                        Ver mais ({typeCards.length - shown} restantes)
                      </button>
                    )}
                  </div>
                </div>
                <div className="simple-card-grid">
                  {displayCards.map(card => (
                    <MemoSimpleCard key={card.id} card={card} onClick={setModalCard} />
                  ))}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}

// Fora do DeckPage (antes era recriado a cada render, remontando todas as
// cartas da biblioteca e recarregando as imagens).
const DeckLibraryCard = memo(function DeckLibraryCard({ card, onAdd, onIncrement, onDecrement, isInDeck, qty, onClick }) {
  const { attributes, listeners, setNodeRef, transform } = useDraggable({ id: card.id })
  const banStatus = banStatusFor(card)
  const banOver = banStatus !== 'unlimited' && qty > BAN_MAX_COPIES[banStatus]
  
  const style = transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` } : undefined
  
  return (
    <div 
      ref={setNodeRef} 
      className="deck-library-card"
      style={style}
      {...listeners}
      {...attributes}
      onClick={() => onClick(card)}
    >
      <div className="deck-card-thumb">
        <div className="deck-card-badges">
          {card._rarity && (
            <span className={`deck-card-rarity rarity-${card._rarity}`} title={`Raridade Master Duel: ${card._rarity.toUpperCase()}`}>
              {card._rarity.toUpperCase()}
            </span>
          )}
          {banStatus !== 'unlimited' && (
            <span
              className={`deck-card-ban ${banStatus}${banOver ? ' over' : ''}`}
              title={`${BAN_LABELS[banStatus]} — banlist TCG ${BANLIST_EFFECTIVE} (máx ${BAN_MAX_COPIES[banStatus]} cópia(s))`}
            >
              {BAN_SHORT_LABELS[banStatus]}
            </span>
          )}
        </div>
        <CardImage card={card} />
      </div>
      <div className="deck-library-card-name">{card._ptName}</div>
      <div className="deck-library-controls">
        {isInDeck ? (
          <>
            <button 
              className="deck-library-btn decrement" 
              onClick={(e) => { e.stopPropagation(); onDecrement(card.id) }}
            >
              -1
            </button>
            <span className="deck-library-qty">{qty}/{MAX_COPIES}</span>
            <button 
              className={`deck-library-btn increment ${qty >= MAX_COPIES ? 'disabled' : ''}`}
              disabled={qty >= MAX_COPIES}
              onClick={(e) => { e.stopPropagation(); onIncrement(card) }}
            >
              +1
            </button>
          </>
        ) : (
          <button className="deck-library-btn add" onClick={(e) => { e.stopPropagation(); onAdd(card) }}>
            + Adicionar
          </button>
        )}
      </div>
    </div>
  )
})

const DeckCard = memo(function DeckCard({ card, qty, onClick, onRemove, dragId }) {
  const { attributes, listeners, setNodeRef, transform } = useDraggable({ id: dragId })
  const banStatus = banStatusFor(card)
  const banOver = banStatus !== 'unlimited' && qty > BAN_MAX_COPIES[banStatus]
  const style = transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` } : undefined
  return (
    <div
      className="deck-card-item"
      ref={setNodeRef}
      style={style}
      {...listeners}
      {...attributes}
    >
      <div className="deck-card-badges">
        {card._rarity && (
          <span className={`deck-card-rarity rarity-${card._rarity}`} title={`Raridade Master Duel: ${card._rarity.toUpperCase()}`}>
            {card._rarity.toUpperCase()}
          </span>
        )}
        {banStatus !== 'unlimited' && (
          <span
            className={`deck-card-ban ${banStatus}${banOver ? ' over' : ''}`}
            title={`${BAN_LABELS[banStatus]} — banlist TCG ${BANLIST_EFFECTIVE} (máx ${BAN_MAX_COPIES[banStatus]} cópia(s))`}
          >
            {BAN_SHORT_LABELS[banStatus]}
          </span>
        )}
      </div>
      <div className="deck-card-image-wrapper" onClick={(e) => { e.stopPropagation(); onClick(card) }}>
        <CardImage card={card} />
        {qty > 1 && <span className="deck-card-qty">{qty}</span>}
        <div className="deck-card-tooltip">
          <div className="tooltip-name">{card._ptName}</div>
          <div className="tooltip-type">{getTypeLabelPT(card._cardType)}</div>
          {card.atk !== undefined && <div className="tooltip-stat">ATK: {card.atk}</div>}
          {card.def !== undefined && <div className="tooltip-stat">DEF: {card.def}</div>}
          {banStatus !== 'unlimited' && (
            <div className="tooltip-stat ban">
              {BAN_LABELS[banStatus]} (máx {BAN_MAX_COPIES[banStatus]})
            </div>
          )}
        </div>
      </div>
      <button className="deck-card-remove" onClick={(e) => { e.stopPropagation(); onRemove(card.id) }}>×</button>
    </div>
  )
})

function DeckZone({ title, deckArray, zoneId, stats, onEmptyClick, isMobile, showDetailed = false, groupDuplicates = true, onCardClick, onRemoveGrouped, onDecrement }) {
  const zoneType = ZONE_TO_TYPE[zoneId]
  const { setNodeRef, isOver } = useDroppable({ id: zoneId })
  const maxCards = DECK_LIMITS[zoneType]
  const isMain = zoneType === 'main'

  const groupedCards = useMemo(() => {
    const map = new Map()
    for (const card of deckArray) {
      const key = cardNameKey(card)
      if (map.has(key)) {
        const g = map.get(key)
        g.qty += card.qty
        g.entries.push(card)
      } else {
        map.set(key, { key, card, qty: card.qty, entries: [card] })
      }
    }
    return [...map.values()]
  }, [deckArray])

  const zoneCards = groupDuplicates
    ? groupedCards.map(g => (
      <DeckCard
        key={g.entries.map(e => e.id).join('-')}
        card={g.card}
        qty={g.qty}
        dragId={`deck:${g.card.id}:${zoneType}`}
        onClick={onCardClick}
        onRemove={() => onRemoveGrouped(deckArray, g.key, zoneType)}
      />
    ))
    : deckArray.flatMap(card => Array.from({ length: card.qty }, (_, i) => (
      <DeckCard
        key={`${card.id}-${i}`}
        card={card}
        qty={1}
        dragId={`deck:${card.id}:${zoneType}:${i}`}
        onClick={onCardClick}
        onRemove={id => onDecrement(id, zoneType)}
      />
    )))

  return (
    <div 
      className={`deck-zone ${isOver ? 'drag-over' : ''} ${deckArray.length === 0 ? 'empty' : ''} ${isMobile ? 'tap-to-add' : ''}`}
      ref={setNodeRef}
      onClick={isMobile ? onEmptyClick : undefined}
      role={isMobile ? 'button' : undefined}
      title={isMobile ? 'Toque para abrir a biblioteca de cartas' : undefined}
    >
      <div className="deck-zone-header">
        <h4>{title}</h4>
        <div className="deck-zone-header-right">
          {isMobile && (
            <button
              type="button"
              className="deck-zone-add"
              onClick={(e) => { e.stopPropagation(); onEmptyClick?.() }}
              title="Adicionar cartas a este deck"
            >
              + Adicionar
            </button>
          )}
          <span className={`deck-count ${stats.total > maxCards ? 'error' : isMain && stats.total >= 40 ? 'warning' : isMain && stats.total < 40 ? 'warning' : 'ok'}`}>
            {stats.total}/{maxCards}
          </span>
        </div>
      </div>
      <div className="deck-cards-container">
        {deckArray.length === 0 ? (
          <p className="empty-msg">
            {isMobile ? 'Arraste cartas aqui ou toque para abrir a biblioteca' : 'Arraste cartas aqui'}
          </p>
        ) : (
          zoneCards
        )}
      </div>
      {deckArray.length > 0 && (
        <div className="deck-zone-stats">
          {showDetailed && !isMain ? (
            <>
              <span>F: {stats.fusion}</span>
              <span>S: {stats.synchro}</span>
              <span>X: {stats.xyz}</span>
              <span>L: {stats.link}</span>
              <span>R: {stats.ritual}</span>
            </>
          ) : (
            <>
              <span>M: {stats.monsters}</span>
              <span>S: {stats.spells}</span>
              <span>T: {stats.traps}</span>
            </>
          )}
        </div>
      )}
    </div>
  )
}

function DeckPage({ cards, deck, setDeck, deckSearchTerm, setDeckSearchTerm, deckTypeFilter, setDeckTypeFilter, deckLevelFilter, setDeckLevelFilter, deckRarityFilter, setDeckRarityFilter, deckBanFilter, setDeckBanFilter, setModalCard, savedDecks, setSavedDecks, lang, setLang, isMobile, deckIdSet, sharedDeckName = '' }) {
  const [activeId, setActiveId] = useState(null)
  const [deckNameOverride, setDeckName] = useState('')
  // Nome vindo de um link compartilhado (prop) quando o usuario ainda nao
  // digitou um nome proprio.
  const deckName = deckNameOverride || sharedDeckName || ''
  const [currentPage, setCurrentPage] = useState(1)
  const [exportModalOpen, setExportModalOpen] = useState(false)
  const [simOpen, setSimOpen] = useState(false)
  const [exportOptions, setExportOptions] = useState(DEFAULT_EXPORT_OPTIONS)
  const [libraryOptions, setLibraryOptions] = useState({ groupDuplicates: true, hideInDeck: false, compactGrid: false, hideForbidden: false })
  const [mobileLibraryOpen, setMobileLibraryOpen] = useState(false)
  const fileInputRef = useRef(null)
  // Busca da biblioteca sem travar a digitacao (14 mil cartas).
  const deferredDeckSearch = useDeferredValue(deckSearchTerm)
  const cardsById = useMemo(() => new Map(cards.map(c => [c.id, c])), [cards])
  const deckQtyById = useMemo(() => {
    const map = new Map()
    for (const d of deck) map.set(d.id, (map.get(d.id) || 0) + d.qty)
    return map
  }, [deck])

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } })
  )

  const mainDeck = deck.filter(c => c.deckType === 'main' || !c.deckType)
  const extraDeck = deck.filter(c => c.deckType === 'extra')
  const sideDeck = deck.filter(c => c.deckType === 'side')

  // Checagem da banlist TCG: cartas restritas e violacoes de limite de copias
  // (o limite vale para o deck inteiro, somando main/extra/side).
  const deckBanInfo = useMemo(() => {
    const totals = new Map()
    for (const entry of deck) {
      const info = totals.get(entry.id) || { card: cardsById.get(entry.id) || entry, copies: 0, status: 'unlimited' }
      info.copies += entry.qty
      info.status = banStatusFor(info.card)
      totals.set(entry.id, info)
    }
    const issues = []
    let restricted = 0
    for (const info of totals.values()) {
      if (info.status === 'unlimited') continue
      restricted += info.copies
      const max = BAN_MAX_COPIES[info.status]
      if (info.copies > max) {
        issues.push({ name: info.card?._ptName || '?', status: info.status, copies: info.copies, max })
      }
    }
    return { restricted, issues }
  }, [deck, cardsById])

  const filteredCards = useMemo(() => {
    if (!cards.length) return []
    const terms = searchTerms(deferredDeckSearch)
    const hasSearch = terms.length > 0
    const hasType = !!deckTypeFilter
    const hasLevel = !!deckLevelFilter
    const hasRarity = deckRarityFilter.length > 0
    const hasBan = deckBanFilter.length > 0
    
    const list = cards.filter(card => {
      if (hasSearch && !cardSearchScore(card, terms)) return false
      if (libraryOptions.hideInDeck && deckIdSet.has(card.id)) return false
      if (libraryOptions.hideForbidden && banStatusFor(card) === 'forbidden') return false
      if (hasBan && !deckBanFilter.includes(banStatusFor(card))) return false
      if (hasType) {
        // "Monstro" inclui os do Extra Deck (Fusão, Xyz...), que tem _cardType proprio.
        const type = deckTypeFilter === 'monster' ? card.cardType : card._cardType
        if (deckTypeFilter !== type) return false
      }
      if (hasLevel) {
        const level = card.level || card.rank || 0
        const type = card._cardType
        if (deckLevelFilter === '1-3' && (level < 1 || level > 3)) return false
        if (deckLevelFilter === '4-6' && (level < 4 || level > 6)) return false
        if (deckLevelFilter === '7+' && level < 7) return false
        if (deckLevelFilter === 'spell' && type !== 'spell') return false
        if (deckLevelFilter === 'trap' && type !== 'trap') return false
      }
      if (hasRarity && !deckRarityFilter.includes(card._rarity || 'none')) return false
      return true
    })
    if (hasSearch) sortBySearchScore(list)
    return list
  }, [cards, deferredDeckSearch, deckTypeFilter, deckLevelFilter, deckRarityFilter, deckBanFilter, libraryOptions.hideInDeck, libraryOptions.hideForbidden, deckIdSet])

  const totalPages = Math.ceil(filteredCards.length / ITEMS_PER_PAGE)
  const paginatedCards = filteredCards.slice((currentPage - 1) * ITEMS_PER_PAGE, currentPage * ITEMS_PER_PAGE)

  const handleDragStart = (event) => setActiveId(event.active.id)
  
  const addToDeck = (card, deckType) => {
    const result = tryAddToDeck(deck, card, deckType)
    if (result.error) { alert(result.error); return }
    setDeck(result.deck)
  }

  const handleDragEnd = (event) => {
    const { active, over } = event
    setActiveId(null)
    if (!over) return

    // ids: "<cardId>" (biblioteca), "deck:<cardId>:<secao>" (grupo) ou
    // "deck:<cardId>:<secao>:<n>" (copia avulsa).
    const dragId = String(active.id)
    const fromDeck = dragId.startsWith('deck:')
    const parts = dragId.split(':')
    const baseCardId = fromDeck ? parts[1] : dragId
    const fromType = fromDeck ? parts[2] : null
    const isSingleCopy = fromDeck && parts.length > 3

    const card = cardsById.get(baseCardId)
    const targetType = ZONE_TO_TYPE[over.id]
    if (!card || !targetType) return

    if (!fromDeck) {
      addToDeck(card, targetType)
      return
    }
    if (fromType === targetType) return

    const entry = deck.find(d => d.id === baseCardId && sectionOf(d) === fromType)
    if (!entry) return
    const count = isSingleCopy ? 1 : entry.qty
    let next = deck
    for (let n = 0; n < count; n++) {
      next = removeOneFromDeck(next, baseCardId, fromType)
      const result = tryAddToDeck(next, card, targetType)
      if (result.error) { alert(result.error); return }
      next = result.deck
    }
    setDeck(next)
  }

  const incrementInDeck = (card) => {
    const entry = deck.find(c => c.id === card.id)
    addToDeck(card, entry ? sectionOf(entry) : undefined)
  }

  const decrementInDeck = (cardId, deckType) => setDeck(prev => removeOneFromDeck(prev, cardId, deckType))

  const removeGroupedCopy = (zoneEntries, nameKey, zoneType) => {
    const matches = zoneEntries.filter(c => cardNameKey(c) === nameKey)
    const target = [...matches].reverse().find(c => c.qty > 0)
    if (!target) return
    setDeck(prev => removeOneFromDeck(prev, target.id, zoneType))
  }

  const saveDeck = () => {
    const name = deckName.trim() || `Deck ${savedDecks.length + 1}`
    if (mainDeck.length === 0) { alert('Adicione cartas ao deck principal!'); return }
    const mainTotal = mainDeck.reduce((sum, c) => sum + c.qty, 0)
    const extraTotal = extraDeck.reduce((sum, c) => sum + c.qty, 0)
    const sideTotal = sideDeck.reduce((sum, c) => sum + c.qty, 0)
    const violations = []
    if (mainTotal > 60) violations.push(`Main Deck: ${mainTotal}/60`)
    if (extraTotal > 15) violations.push(`Extra Deck: ${extraTotal}/15`)
    if (sideTotal > 15) violations.push(`Side Deck: ${sideTotal}/15`)
    for (const issue of deckBanInfo.issues) {
      violations.push(`${issue.name}: ${BAN_LABELS[issue.status]} (${issue.copies}/${issue.max})`)
    }
    if (violations.length > 0) {
      alert(`Deck não poderá ser utilizado em duelos, pois excede o valor permitido:\n\n${violations.join('\n')}\n\nO deck foi salvo mesmo assim, mas lembre-se de ajustá-lo antes de duelar.`)
    }
    const deckData = {
      id: Date.now(), name,
      main: mainDeck.map(c => ({ id: c.id, qty: c.qty })),
      extra: extraDeck.map(c => ({ id: c.id, qty: c.qty })),
      side: sideDeck.map(c => ({ id: c.id, qty: c.qty })),
      date: new Date().toISOString()
    }
    const sameName = savedDecks.find(d => d.name.trim().toLowerCase() === name.toLowerCase())
    if (sameName && !confirm(`Já existe um deck chamado "${name}". Substituir?`)) return
    const newSavedDecks = sameName
      ? savedDecks.map(d => (d.id === sameName.id ? { ...deckData, id: sameName.id } : d))
      : [...savedDecks, deckData]
    setSavedDecks(newSavedDecks)
    try {
      localStorage.setItem('ygoSavedDecks', JSON.stringify(newSavedDecks))
      alert('Deck salvo com sucesso!')
    } catch {
      alert('Não foi possível salvar: armazenamento do navegador cheio.')
    }
  }

  const loadDeck = (deckId) => {
    const deckData = savedDecks.find(d => d.id === deckId)
    if (!deckData) return
    const buildDeckArray = (arr) => arr.map(c => {
      const card = cardsById.get(c.id)
      return card ? { ...card, qty: c.qty } : null
    }).filter(Boolean)
    const newDeck = [
      ...buildDeckArray(deckData.main).map(c => ({ ...c, deckType: 'main' })),
      ...buildDeckArray(deckData.extra).map(c => ({ ...c, deckType: 'extra' })),
      ...buildDeckArray(deckData.side).map(c => ({ ...c, deckType: 'side' }))
    ]
    setDeck(newDeck)
    setDeckName(deckData.name)
  }

  const deleteDeck = (deckId) => {
    const newSavedDecks = savedDecks.filter(d => d.id !== deckId)
    setSavedDecks(newSavedDecks)
    localStorage.setItem('ygoSavedDecks', JSON.stringify(newSavedDecks))
  }

  const clearDeck = () => { if (confirm('Limpar deck?')) { setDeck([]); setDeckName('') } }

  const exportDeckJson = () => {
    if (mainDeck.length === 0 && extraDeck.length === 0 && sideDeck.length === 0) { alert('Adicione cartas ao deck!'); return }
    const name = deckName.trim() || 'ygo-deck'
    const exportItem = (c) => ({
      id: c.id,
      qty: c.qty,
      name: c.text?.en?.name || c._ptName || '',
      passcode: cardPasscode(c) || ''
    })
    const deckData = {
      name,
      exportedAt: new Date().toISOString(),
      main: mainDeck.map(exportItem),
      extra: extraDeck.map(exportItem),
      side: sideDeck.map(exportItem)
    }
    downloadFile(JSON.stringify(deckData, null, 2), 'application/json', `${name}.json`)
  }

  // Exporta no formato YDK (YGOPro/EDOPro): passcodes por secao, repetidos
  // conforme a quantidade.
  const exportDeckYdk = () => {
    const isEmpty = mainDeck.length === 0 && extraDeck.length === 0 && sideDeck.length === 0
    if (isEmpty) { alert('Adicione cartas ao deck!'); return }
    let skipped = 0
    const passcodesOf = (arr) => {
      const out = []
      for (const c of arr) {
        const pass = cardPasscode(c)
        if (!pass) { skipped += c.qty; continue }
        for (let i = 0; i < c.qty; i++) out.push(pass)
      }
      return out
    }
    const main = passcodesOf(mainDeck)
    const extra = passcodesOf(extraDeck)
    const side = passcodesOf(sideDeck)
    if (main.length + extra.length + side.length === 0) {
      alert('Nenhuma carta do deck tem código oficial (passcode) para exportar em .ydk.')
      return
    }
    const name = deckName.trim() || 'ygo-deck'
    const content = [
      '#created by yugidex',
      '#main',
      ...main,
      '#extra',
      ...extra,
      '!side',
      ...side,
      ''
    ].join('\n')
    downloadFile(content, 'text/plain;charset=utf-8', `${name}.ydk`)
    if (skipped > 0) alert(`${skipped} carta(s) sem código oficial foram omitidas do .ydk.`)
  }

  // Gera um link com o deck embutido (passcodes em base64) e copia para a area
  // de transferencia.
  const shareDeck = async () => {
    const isEmpty = mainDeck.length === 0 && extraDeck.length === 0 && sideDeck.length === 0
    if (isEmpty) { alert('Adicione cartas ao deck!'); return }
    let skipped = 0
    const collect = (arr) => {
      const out = []
      for (const c of arr) {
        const pass = cardPasscode(c)
        if (!pass) { skipped += c.qty; continue }
        for (let i = 0; i < c.qty; i++) out.push(String(pass))
      }
      return out
    }
    const code = encodeDeckCode({
      main: collect(mainDeck),
      extra: collect(extraDeck),
      side: collect(sideDeck),
    })
    const url = `${PUBLIC_SITE_URL}/deck#deck=${code}`
    const note = skipped > 0 ? `\n\n(${skipped} carta(s) sem código oficial ficaram de fora do link.)` : ''
    try {
      await navigator.clipboard.writeText(url)
      alert(`Link do deck copiado! Cole no WhatsApp/Discord para compartilhar.${note}`)
    } catch {
      prompt('Copie o link do deck:', url)
    }
  }

  const getDetailedDeckStats = useCallback((deckArray) => {
    let monsters = 0, spells = 0, traps = 0
    let fusion = 0, synchro = 0, xyz = 0, link = 0, ritual = 0
    for (const c of deckArray) {
      const t = c._cardType
      if (t === 'monster') monsters += c.qty
      else if (t === 'spell') spells += c.qty
      else if (t === 'trap') traps += c.qty
      else if (t === 'fusion') fusion += c.qty
      else if (t === 'synchro') synchro += c.qty
      else if (t === 'xyz') xyz += c.qty
      else if (t === 'link') link += c.qty
      else if (t === 'ritual') ritual += c.qty
    }
    return { monsters, spells, traps, fusion, synchro, xyz, link, ritual, total: monsters + spells + traps + fusion + synchro + xyz + link + ritual }
  }, [])

  const buildDeckExportTxt = useCallback((opts) => {
    const isEmpty = mainDeck.length === 0 && extraDeck.length === 0 && sideDeck.length === 0
    if (isEmpty) return ''

    const name = deckName.trim() || 'ygo-deck'
    const allCards = [...mainDeck, ...extraDeck, ...sideDeck]
    const stats = getDetailedDeckStats(allCards)

    let content = `========================================\n`
    content += `       INFORMAÇÕES DO DECK: ${name.toUpperCase()}\n`
    content += `========================================\n\n`

    content += `NOME DO DECK: ${name}\n`
    content += `DATA DE EXPORTAÇÃO: ${new Date().toLocaleString('pt-BR')}\n\n`

    content += `========================================\n`
    content += `           CARTAS DO DECK\n`
    content += `========================================\n\n`

    const sections = [
      { title: 'MAIN DECK', cards: mainDeck },
      { title: 'EXTRA DECK', cards: extraDeck },
      { title: 'SIDE DECK', cards: sideDeck }
    ]

    let cardNumber = 1
    sections.forEach(section => {
      if (section.cards.length === 0) return

      if (opts.includeSections) {
        content += `--- ${section.title} (${section.cards.reduce((sum, c) => sum + c.qty, 0)} cartas) ---\n\n`
      }

      const cards = opts.groupDuplicates
        ? section.cards
        : section.cards.flatMap(c => Array.from({ length: c.qty }, () => ({ ...c })))

      cards.forEach(card => {
        const prefix = opts.enumerate ? `${cardNumber}. ` : ''
        const qtySuffix = opts.groupDuplicates ? ` (QUANTIDADE DESEJADA: ${card.qty}x)` : ''
        const nameParts = []
        if (opts.namePT) nameParts.push(card._ptName)
        if (opts.nameEN && card.text?.en?.name && card.text?.en?.name.toLowerCase() !== card._ptName.toLowerCase()) {
          nameParts.push(card.text.en.name)
        }
        const displayName = nameParts.join(' / ') || card.text?.en?.name || card._ptName

        content += `${prefix}${displayName}${qtySuffix}\n`

        const details = []
        const indentMultiline = (value) => String(value).replace(/\r?\n/g, '\n   ')
        if (opts.effect) details.push(`   EFEITO: ${indentMultiline(card.text?.pt?.effect || card.text?.en?.effect || '')}`)
        if (opts.cardType) details.push(`   TIPO: ${getTypeLabelPT(card._cardType)}`)
        if (opts.level && card.level) details.push(`   NÍVEL: ${card.level}`)
        if (opts.attribute && card.attribute) details.push(`   ATRIBUTO: ${translateAttribute(card.attribute)}`)
        if (opts.race && card.type) details.push(`   RAÇA: ${translateRacePT(card.type)}`)
        if (opts.atk && card.atk !== undefined) details.push(`   ATK: ${card.atk}`)
        if (opts.def && card.def !== undefined) details.push(`   DEF: ${card.def}`)
        if (opts.image) details.push(`   IMAGEM DA CARTA: ${card._image}`)
        if (details.length > 0) content += `${details.join('\n')}\n`

        content += `\n`
        cardNumber++
      })
    })

    if (opts.summary) {
      content += `========================================\n`
      content += `           RESUMO DO DECK\n`
      content += `========================================\n\n`
      content += `TOTAL DE CARTAS: ${stats.total}\n\n`
      content += `Monstros Normais/Efeito: ${stats.monsters}\n`
      content += `Cartas Mágicas: ${stats.spells}\n`
      content += `Cartas Armadilhas: ${stats.traps}\n`
      content += `Fusão: ${stats.fusion}\n`
      content += `Synchro: ${stats.synchro}\n`
      content += `XYZ: ${stats.xyz}\n`
      content += `Link: ${stats.link}\n`
      content += `Ritual: ${stats.ritual}\n\n`

      content += `========================================\n`
      content += `       RESUMO POR TIPO DE DECK\n`
      content += `========================================\n\n`

      const mainStats = getDetailedDeckStats(mainDeck)
      const extraStats = getDetailedDeckStats(extraDeck)
      const sideStats = getDetailedDeckStats(sideDeck)

      content += `MAIN DECK: ${mainStats.total}/60\n`
      content += `  Monstros: ${mainStats.monsters} | Mágicas: ${mainStats.spells} | Armadilhas: ${mainStats.traps}\n`
      content += `  Fusion: ${mainStats.fusion} | Synchro: ${mainStats.synchro} | XYZ: ${mainStats.xyz} | Link: ${mainStats.link} | Ritual: ${mainStats.ritual}\n\n`

      content += `EXTRA DECK: ${extraStats.total}/15\n`
      content += `  Fusion: ${extraStats.fusion} | Synchro: ${extraStats.synchro} | XYZ: ${extraStats.xyz} | Link: ${extraStats.link} | Ritual: ${extraStats.ritual}\n\n`

      content += `SIDE DECK: ${sideStats.total}/15\n`
      content += `  Monstros: ${sideStats.monsters} | Mágicas: ${sideStats.spells} | Armadilhas: ${sideStats.traps}\n`
      content += `  Fusion: ${sideStats.fusion} | Synchro: ${sideStats.synchro} | XYZ: ${sideStats.xyz} | Link: ${sideStats.link} | Ritual: ${sideStats.ritual}\n\n`
    }

    content += `========================================\n`
    content += `       FIM DA EXPORTAÇÃO\n`
    content += `========================================\n`
    return content
  }, [deckName, getDetailedDeckStats, mainDeck, extraDeck, sideDeck])

  const downloadDeckTxt = () => {
    const content = buildDeckExportTxt(exportOptions)
    if (!content) { alert('Adicione cartas ao deck!'); return }
    const name = deckName.trim() || 'ygo-deck'
    downloadFile(content, 'text/plain;charset=utf-8', `${name}.txt`)
    setExportModalOpen(false)
  }

  const previewTxt = useMemo(
    () => buildDeckExportTxt(exportOptions),
    [exportOptions, buildDeckExportTxt]
  )

  const canExportTxt = mainDeck.length > 0 || extraDeck.length > 0 || sideDeck.length > 0

  const importDeck = (event) => {
    const file = event.target.files?.[0]
    if (!file) return
    const isJson = file.name.toLowerCase().endsWith('.json')
    const isTxt = file.name.toLowerCase().endsWith('.txt')
    const isYdk = file.name.toLowerCase().endsWith('.ydk')
    if (!isJson && !isTxt && !isYdk) { alert('Apenas arquivos .json, .txt ou .ydk são suportados!'); return }

    if (!cards || cards.length === 0) {
      alert('As cartas ainda estão sendo carregadas! Por favor, aguarde alguns segundos e tente novamente.')
      event.target.value = ''
      return
    }

    const findCard = (c) => {
      if (!c) return null
      if (typeof c === 'string' || typeof c === 'number') {
        const valStr = String(c).trim()
        const valLower = valStr.toLowerCase()
        return cards.find(card => 
          String(card.id) === valStr ||
          (card.passwords && card.passwords.some(p => String(p) === valStr)) ||
          (card._ptName && card._ptName.toLowerCase() === valLower) ||
          (card.text?.en?.name && card.text.en.name.toLowerCase() === valLower)
        ) || null
      }

      const idStr = String(c.id || c.cardId || c.code || c.passcode || c.password || c.konami_id || '').trim()
      if (idStr) {
        const byId = cards.find(card => String(card.id) === idStr)
        if (byId) return byId
        const byPass = cards.find(card => card.passwords && card.passwords.some(p => String(p) === idStr))
        if (byPass) return byPass
      }

      if (c.imageUrl) {
        const imageUrl = String(c.imageUrl).trim()
        const byImage = cards.find(card => card._image === imageUrl)
        if (byImage) return byImage
      }

      // O .txt exportado pode trazer "Nome PT / Nome EN"; tenta o nome completo
      // e cada parte separadamente.
      const rawName = String(c.name || c.cardName || c.title || c._ptName || '').trim()
      if (rawName) {
        const names = [rawName, ...rawName.split(' / ')]
          .map(n => n.trim().toLowerCase())
          .filter(Boolean)
        for (const nameStr of names) {
          const byName = cards.find(card =>
            (card._ptName && card._ptName.toLowerCase() === nameStr) ||
            (card.text?.en?.name && card.text.en.name.toLowerCase() === nameStr)
          )
          if (byName) return byName
        }
      }

      return null
    }

    const reader = new FileReader()
    reader.onload = (e) => {
      try {
        let mainRaw = []
        let extraRaw = []
        let sideRaw = []
        let importedDeckName = ''

        const content = String(e.target.result || '').replace(/^\uFEFF/, '')

        if (isJson) {
          const parsed = JSON.parse(content)
          importedDeckName = parsed.name || parsed.deckName || parsed.title || ''

          if (Array.isArray(parsed)) {
            parsed.forEach(item => {
              const type = item.deckType || item.section || 'main'
              if (type === 'extra') extraRaw.push(item)
              else if (type === 'side') sideRaw.push(item)
              else mainRaw.push(item)
            })
          } else {
            mainRaw = parsed.main || parsed.main_deck || parsed.mainDeck || parsed.cards || []
            extraRaw = parsed.extra || parsed.extra_deck || parsed.extraDeck || []
            sideRaw = parsed.side || parsed.side_deck || parsed.sideDeck || []
          }
        } else if (isYdk) {
          // Parse YDK (YGOPro/EDOPro): secoes #main/#extra/!side com passcodes
          const lines = content.split(/\r?\n/)
          let currentSection = 'main'

          for (const line of lines) {
            const trimmed = line.trim()
            if (!trimmed) continue
            const lower = trimmed.toLowerCase()

            if (lower.startsWith('#main')) { currentSection = 'main'; continue }
            if (lower.startsWith('#extra')) { currentSection = 'extra'; continue }
            if (lower.startsWith('!side') || lower.startsWith('#side')) { currentSection = 'side'; continue }
            if (trimmed.startsWith('#') || trimmed.startsWith('!')) continue

            const match = trimmed.match(/^(\d{5,9})\b/)
            if (!match) continue
            const passcode = match[1]
            if (currentSection === 'extra') extraRaw.push(passcode)
            else if (currentSection === 'side') sideRaw.push(passcode)
            else mainRaw.push(passcode)
          }
        } else {
          // Parse TXT (formato exportado pelo /deck). Aceita o modo agrupado
          // ("1. Nome (QUANTIDADE DESEJADA: 2x)") e o expandido (uma linha
          // "1. Nome" por copia), com ou sem secoes e numeracao.
          const lines = content.split(/\r?\n/)
          let currentSection = 'main'
          // Arquivos exportados tem o cabecalho "CARTAS DO DECK"; arquivos
          // manuais sem cabecalho continuam aceitos.
          const hasCardsHeader = /^\s*CARTAS DO DECK\s*$/im.test(content)
          let inCards = !hasCardsHeader

          const sectionFromLine = (t) => {
            if (t.startsWith('--- MAIN DECK')) return 'main'
            if (t.startsWith('--- EXTRA DECK')) return 'extra'
            if (t.startsWith('--- SIDE DECK')) return 'side'
            return null
          }

          for (let i = 0; i < lines.length; i++) {
            const raw = lines[i]
            const trimmed = raw.trim()

            if (trimmed.startsWith('NOME DO DECK:')) {
              importedDeckName = trimmed.replace('NOME DO DECK:', '').trim()
              continue
            }
            const section = sectionFromLine(trimmed)
            if (section) {
              currentSection = section
              continue
            }
            if (/^\s*CARTAS DO DECK\s*$/i.test(trimmed)) {
              inCards = true
              continue
            }
            if (/^(RESUMO DO DECK|FIM DA EXPORTAÇÃO|FIM DA EXPORTACAO)$/i.test(trimmed)) {
              inCards = false
              continue
            }
            if (!inCards || !trimmed) continue
            // Detalhes (EFEITO, TIPO, IMAGEM...) vem indentados; ignora.
            if (/^\s{2,}/.test(raw)) continue
            if (/^[=-]{3,}$/.test(trimmed)) continue

            // Remove a numeracao ("1. ") e o sufixo de quantidade agrupada.
            const numbered = trimmed.match(/^\d+\.\s+(.*)$/)
            let lineText = numbered ? numbered[1] : trimmed
            let qty = 1
            const qtyMatch = lineText.match(/^(.*?)\s*\(QUANTIDADE DESEJADA:\s*(\d+)x\)\s*$/i)
            if (qtyMatch) {
              lineText = qtyMatch[1].trim()
              const parsedQty = parseInt(qtyMatch[2], 10)
              qty = Number.isFinite(parsedQty) && parsedQty > 0 ? Math.min(parsedQty, 99) : 1
            }
            if (!lineText) continue
            // Linhas de continuacao (ex.: efeito multilinha) nao devem virar
            // cartas. Aceita nomes conhecidos ou linhas que parecem cabecalho
            // de carta (com quantidade ou seguidas de detalhes indentados).
            const knownCard = findCard({ name: lineText })
            const nextLine = lines[i + 1] || ''
            const looksLikeHeader = !!qtyMatch || /^\s{2,}\S/.test(nextLine)
            if (!knownCard && !looksLikeHeader) continue

            // A imagem pode vir na linha seguinte (quando exportada).
            let imageUrl = null
            if (i + 1 < lines.length) {
              const nextLine = lines[i + 1].trim()
              if (nextLine.startsWith('IMAGEM DA CARTA:')) {
                imageUrl = nextLine.replace('IMAGEM DA CARTA:', '').trim()
              }
            }

            const targetObj = { name: lineText, qty, imageUrl }
            if (currentSection === 'extra') extraRaw.push(targetObj)
            else if (currentSection === 'side') sideRaw.push(targetObj)
            else mainRaw.push(targetObj)
          }
        }

        let notFoundCount = 0

        const buildSection = (arr, defaultType) => {
          const result = []
          for (const item of arr) {
            const card = findCard(item)
            const rawQty = typeof item === 'object' && item !== null
              ? parseInt(item.qty || item.quantity || item.count || item.amount || 1, 10)
              : 1
            const qty = Number.isFinite(rawQty) && rawQty > 0 ? Math.min(rawQty, 99) : 1
            if (card) {
              result.push({ ...card, qty, deckType: defaultType })
            } else {
              notFoundCount++
            }
          }
          return result
        }

        const mainDeckCards = buildSection(mainRaw, 'main')
        const extraDeckCards = buildSection(extraRaw, 'extra')
        const sideDeckCards = buildSection(sideRaw, 'side')

        const newDeck = [...mainDeckCards, ...extraDeckCards, ...sideDeckCards]

        if (newDeck.length === 0) {
          alert('Nenhuma carta válida pôde ser importada do arquivo!')
          return
        }

        setDeck(newDeck)
        setDeckName(importedDeckName || file.name.replace(/\.(json|txt|ydk)$/i, '') || 'Deck Importado')

        const mainQty = mainDeckCards.reduce((sum, c) => sum + c.qty, 0)
        const extraQty = extraDeckCards.reduce((sum, c) => sum + c.qty, 0)
        const sideQty = sideDeckCards.reduce((sum, c) => sum + c.qty, 0)

        let msg = `Deck importado com sucesso!\n\nMain Deck: ${mainQty} carta(s)\nExtra Deck: ${extraQty} carta(s)\nSide Deck: ${sideQty} carta(s)`
        if (notFoundCount > 0) {
          msg += `\n\nAviso: ${notFoundCount} carta(s) não foram encontradas no banco de dados.`
        }
        alert(msg)
      } catch (err) { 
        console.error(err)
        alert('Erro ao importar deck! Verifique o formato do arquivo.') 
      }
    }
    reader.readAsText(file)
    event.target.value = ''
  }

  const stats = getDetailedDeckStats(mainDeck)
  const extraStats = getDetailedDeckStats(extraDeck)
  const sideStats = getDetailedDeckStats(sideDeck)
  const activeCard = useMemo(() => {
    if (activeId == null) return null
    const s = String(activeId)
    const id = s.startsWith('deck:') ? s.split(':')[1] : s
    return cardsById.get(id) || null
  }, [activeId, cardsById])

  return (
    <DndContext sensors={sensors} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
      <div className="deck-page">
        <div className="deck-builder-layout">
          <div className="deck-zones">
            <div className="deck-name-section">
              <input type="text" className="deck-name-input" placeholder="Nome do Deck" value={deckName} onChange={(e) => setDeckName(e.target.value)} />
            </div>
            
            <DeckZone title="Main Deck (40-60)" deckArray={mainDeck} zoneId="main-deck-zone" stats={stats} onEmptyClick={() => setMobileLibraryOpen(true)} isMobile={isMobile} showDetailed={false} groupDuplicates={libraryOptions.groupDuplicates} onCardClick={setModalCard} onRemoveGrouped={removeGroupedCopy} onDecrement={decrementInDeck} />
            <DeckZone title="Extra Deck (0-15)" deckArray={extraDeck} zoneId="extra-deck-zone" stats={extraStats} onEmptyClick={() => setMobileLibraryOpen(true)} isMobile={isMobile} showDetailed={true} groupDuplicates={libraryOptions.groupDuplicates} onCardClick={setModalCard} onRemoveGrouped={removeGroupedCopy} onDecrement={decrementInDeck} />
            <DeckZone title="Side Deck (0-15)" deckArray={sideDeck} zoneId="side-deck-zone" stats={sideStats} onEmptyClick={() => setMobileLibraryOpen(true)} isMobile={isMobile} showDetailed={false} groupDuplicates={libraryOptions.groupDuplicates} onCardClick={setModalCard} onRemoveGrouped={removeGroupedCopy} onDecrement={decrementInDeck} />

            <div className="deck-rules-info">
              <h4>Regras do Deck</h4>
              <ul>
                <li className={stats.total < 40 ? 'rule-error' : stats.total <= 60 ? 'rule-ok' : 'rule-error'}>
                  Main Deck: {stats.total}/60 {stats.total < 40 ? '(Mínimo 40!)' : stats.total > 60 ? '(Máximo 60!)' : '✓'}
                </li>
                <li className={extraStats.total <= 15 ? 'rule-ok' : 'rule-error'}>Extra Deck: {extraStats.total}/15</li>
                <li className={sideStats.total <= 15 ? 'rule-ok' : 'rule-error'}>Side Deck: {sideStats.total}/15</li>
                <li>Cópias por carta: máx {MAX_COPIES} (somando Main, Extra e Side)</li>
                <li className={deckBanInfo.issues.length ? 'rule-error' : 'rule-ok'}>
                  Banlist TCG ({BANLIST_EFFECTIVE}): {deckBanInfo.restricted} restrita(s)
                  {deckBanInfo.issues.length ? ` — ${deckBanInfo.issues.length} acima do limite` : ' ✓'}
                </li>
                {deckBanInfo.issues.map(issue => (
                  <li key={`ban-${issue.name}`} className="rule-error">
                    {issue.name}: {BAN_LABELS[issue.status]} ({issue.copies}/{issue.max})
                  </li>
                ))}
              </ul>
            </div>

            <div className="deck-actions">
              <button className="btn btn-primary" onClick={saveDeck}>Salvar Deck</button>
              <button className="btn" onClick={() => setExportModalOpen(true)}>Exportar .txt</button>
              <button className="btn" onClick={() => setSimOpen(true)}>Simulador de Mão</button>
              <button className="btn" onClick={exportDeckJson}>EXPORTAR DECK (JSON)</button>
              <button className="btn" onClick={exportDeckYdk}>EXPORTAR DECK (.YDK)</button>
              <button className="btn" onClick={shareDeck}>COMPARTILHAR LINK</button>
              <button className="btn" onClick={() => fileInputRef.current?.click()}>IMPORTAR DECK (JSON/TXT/YDK)</button>
              <input type="file" ref={fileInputRef} onChange={importDeck} accept=".json,.txt,.ydk" style={{ display: 'none' }} />
              <button className="btn btn-danger" onClick={clearDeck}>Limpar</button>
            </div>

            <section className="saved-decks-section" aria-labelledby="saved-decks-title">
              <div className="saved-decks-header">
                <h4 id="saved-decks-title">Decks Salvos</h4>
                {savedDecks.length > 0 && <span className="saved-decks-count">{savedDecks.length}</span>}
              </div>
              {savedDecks.length === 0 ? (
                <div className="saved-decks-empty">
                  <div className="saved-decks-empty-icon" aria-hidden="true">🗂️</div>
                  <p className="saved-decks-empty-title">Nenhum deck salvo ainda</p>
                  <p className="saved-decks-empty-hint">Dê um nome ao deck, adicione cartas e toque em <strong>Salvar Deck</strong>. Ele fica guardado neste aparelho.</p>
                </div>
              ) : (
                <ul className="saved-decks-list">
                  {[...savedDecks].sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))).map(d => {
                    const main = deckEntriesTotal(d.main)
                    const extra = deckEntriesTotal(d.extra)
                    const side = deckEntriesTotal(d.side)
                    return (
                      <li key={d.id} className="saved-deck-card">
                        <button type="button" className="saved-deck-main" onClick={() => loadDeck(d.id)} title={`Carregar "${d.name}"`}>
                          <span className="saved-deck-name">{d.name}</span>
                          <span className="saved-deck-meta">
                            <span className="saved-deck-chip">Main {main}</span>
                            <span className="saved-deck-chip">Extra {extra}</span>
                            {side > 0 && <span className="saved-deck-chip">Side {side}</span>}
                            {d.date && <span className="saved-deck-date">{new Date(d.date).toLocaleDateString('pt-BR')}</span>}
                          </span>
                        </button>
                        <div className="saved-deck-actions">
                          <button type="button" className="btn btn-primary btn-sm" onClick={() => loadDeck(d.id)}>Carregar</button>
                          <button
                            type="button"
                            className="btn btn-danger btn-sm btn-icon"
                            onClick={() => { if (confirm(`Excluir o deck "${d.name}"?`)) deleteDeck(d.id) }}
                            aria-label={`Excluir ${d.name}`}
                            title="Excluir deck"
                          >
                            ✕
                          </button>
                        </div>
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>
          </div>

          <div className={`card-search-panel ${mobileLibraryOpen ? 'open' : ''}`}>
            <div className="search-panel-header">
              <h3>Biblioteca de Cartas</h3>
              <div className="search-panel-header-right">
                <div className="lang-toggle">
                  <button className={lang === 'pt' ? 'active' : ''} onClick={() => setLang('pt')}>PT</button>
                  <button className={lang === 'en' ? 'active' : ''} onClick={() => setLang('en')}>EN</button>
                  <button className={lang === 'ja' ? 'active' : ''} onClick={() => setLang('ja')}>JP</button>
                </div>
                <button className="library-close" onClick={() => setMobileLibraryOpen(false)}>&times;</button>
              </div>
            </div>
            <div className="search-panel-filters">
              <input type="text" className="search-input" placeholder="Buscar nome/efeito (ex: yubel, destroy)..." value={deckSearchTerm} onChange={(e) => { setDeckSearchTerm(e.target.value); setCurrentPage(1) }} />
              <select className="filter-select" value={deckTypeFilter} onChange={(e) => { setDeckTypeFilter(e.target.value); setCurrentPage(1) }}>
                <option value="">Todos os Tipos</option>
                <option value="monster">Monstro</option>
                <option value="spell">Magia</option>
                <option value="trap">Armadilha</option>
                <option value="token">Ficha (Token)</option>
              </select>
              <select className="filter-select" value={deckLevelFilter} onChange={(e) => { setDeckLevelFilter(e.target.value); setCurrentPage(1) }}>
                <option value="">Todos os Níveis</option>
                <option value="1-3">Nível 1-3</option>
                <option value="4-6">Nível 4-6</option>
                <option value="7+">Nível 7+</option>
                <option value="spell">Magias</option>
                <option value="trap">Armadilhas</option>
              </select>

              {/* Filtros em dropdown: Raridade, Banlist e Opções */}
              <div className="lib-filter-dropdowns">
                <RarityDropdown value={deckRarityFilter} onChange={(v) => { setDeckRarityFilter(v); setCurrentPage(1) }} />
                <BanDropdown value={deckBanFilter} onChange={(v) => { setDeckBanFilter(v); setCurrentPage(1) }} />
                <LibraryOptionsDropdown
                  options={libraryOptions}
                  setOptions={setLibraryOptions}
                  onChange={() => setCurrentPage(1)}
                />
              </div>
            </div>
            <div className="search-results-count">{filteredCards.length} cartas encontradas</div>
            <div className={`library-grid ${libraryOptions.compactGrid ? 'compact' : ''}`}>
              {paginatedCards.map(card => {
                const qty = deckQtyById.get(card.id) || 0
                return (
                  <DeckLibraryCard
                    key={card.id}
                    card={card}
                    onAdd={addToDeck}
                    onIncrement={incrementInDeck}
                    onDecrement={decrementInDeck}
                    isInDeck={qty > 0}
                    qty={qty}
                    onClick={setModalCard}
                  />
                )
              })}
            </div>
            <Pagination currentPage={currentPage} totalPages={totalPages} setCurrentPage={setCurrentPage} scrollTop={false} compact />
          </div>
        </div>
      </div>

      <DragOverlay>
        {activeCard && (
          <div style={{ width: 120, borderRadius: 8, overflow: 'hidden', border: '2px solid var(--gold)', boxShadow: '0 10px 30px rgba(0,0,0,0.5)' }}>
            <CardImage card={activeCard} />
          </div>
        )}
      </DragOverlay>

      <ExportDeckModal
        open={exportModalOpen}
        options={exportOptions}
        onChange={setExportOptions}
        preview={previewTxt}
        canExport={canExportTxt}
        onExport={downloadDeckTxt}
        onClose={() => setExportModalOpen(false)}
      />

      <HandSimulatorModal
        open={simOpen}
        deckArray={mainDeck}
        onClose={() => setSimOpen(false)}
        lang={lang}
      />
    </DndContext>
  )
}

// Link compartilhado (#deck=<codigo>): monta o deck a partir dos passcodes.
function parseSharedDeck(loadedCards) {
  const params = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  const code = params.get('deck')
  if (!code) return null
  const parsed = decodeDeckCode(code)
  if (!parsed) return null
  const byPass = new Map()
  const byId = new Map()
  for (const card of loadedCards) {
    byId.set(card.id, card)
    for (const p of card.passwords || []) {
      const key = String(p)
      if (!byPass.has(key)) byPass.set(key, card)
    }
  }
  const buildSection = (list, deckType) => {
    const counts = new Map()
    for (const p of list) {
      const card = byPass.get(String(p))
      if (card) counts.set(card.id, (counts.get(card.id) || 0) + 1)
    }
    return [...counts.entries()].map(([id, qty]) => ({ ...byId.get(id), qty, deckType }))
  }
  const shared = [
    ...buildSection(parsed.main, 'main'),
    ...buildSection(parsed.extra, 'extra'),
    ...buildSection(parsed.side, 'side'),
  ]
  if (!shared.length) {
    alert('O link do deck compartilhado não trouxe cartas conhecidas.')
    return null
  }
  alert(`Deck compartilhado carregado: ${shared.reduce((sum, c) => sum + c.qty, 0)} carta(s).`)
  return shared
}

function enrichCard(card) {
  const text = card.text || {}
  const ptName = text.pt?.name || text.en?.name || Object.values(text)[0]?.name || 'Sem nome'
  return {
    ...card,
    _ptName: ptName,
    _image: card.images?.[0]?.card || card.images?.[0]?.art || '',
    // Nomes em todos os idiomas: a busca usa isto para mostrar primeiro as
    // cartas cujo NOME casa com o texto digitado.
    _normalizedNames: normalizeText(Object.values(text).map(t => t?.name || '').join(' ')),
    _search: buildSearchBlob(card),
    _cardType: getCardTypeRaw(card),
    _rarity: card.masterDuel?.rarity?.toLowerCase() || '',
  }
}

// Categoria usada nos filtros/grupos. Antes era deduzida do NOME em ingles
// (ex.: "Synchro Fusionist" virava Synchro); agora usa os tipos reais.
function getCardTypeRaw(card) {
  const ct = card.cardType
  if (ct !== 'monster') return ct
  const mct = card.monsterCardTypes || []
  if (mct.includes('link')) return 'link'
  if (mct.includes('xyz')) return 'xyz'
  if (mct.includes('synchro')) return 'synchro'
  if (mct.includes('fusion')) return 'fusion'
  if (mct.includes('ritual')) return 'ritual'
  return 'monster'
}

const CURRENT_DECK_KEY = 'ygoCurrentDeck'

// "2002-03-08" -> "08/03/2002"
const formatDateBR = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''))
  return m ? `${m[3]}/${m[2]}/${m[1]}` : (iso || '')
}

const deckEntriesTotal = (list) => (list || []).reduce((sum, c) => sum + (Number(c.qty) || 0), 0)

const readSavedDecks = () => {
  try {
    const parsed = JSON.parse(localStorage.getItem('ygoSavedDecks') || '[]')
    return Array.isArray(parsed) ? parsed : []
  } catch {
    localStorage.removeItem('ygoSavedDecks')
    return []
  }
}

// Deck em montagem fica salvo (so ids/quantidades) para nao sumir ao fechar
// o app ou recarregar a pagina.
const readCurrentDeck = (byId) => {
  try {
    const parsed = JSON.parse(localStorage.getItem(CURRENT_DECK_KEY) || '[]')
    if (!Array.isArray(parsed)) return []
    return parsed
      .map(e => (byId.has(e.id) ? { ...byId.get(e.id), qty: e.qty, deckType: e.deckType || 'main' } : null))
      .filter(Boolean)
  } catch {
    return []
  }
}

// Nome/efeito no idioma escolhido (PT/EN/JP), caindo para PT e EN.
const cardTextIn = (card, lang) => {
  const t = card?.text || {}
  const pick = t[lang] || {}
  return {
    name: pick.name || card?._ptName || t.en?.name || '',
    effect: pick.effect || t.pt?.effect || t.en?.effect || '',
    pendulumEffect: pick.pendulumEffect || t.pt?.pendulumEffect || t.en?.pendulumEffect || '',
  }
}

function App() {
  const [cards, setCards] = useState([])
  const [races, setRaces] = useState(() => new Set())
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const [deck, setDeck] = useState([])
  const [deckRestored, setDeckRestored] = useState(false)
  const [sharedDeckName, setSharedDeckName] = useState('')
  const [savedDecks, setSavedDecks] = useState(readSavedDecks)
  const [modalCard, setModalCard] = useState(null)
  const [marketInfo, setMarketInfo] = useState(null)
  const [printInfo, setPrintInfo] = useState(null)
  const [searchTerm, setSearchTerm] = useState('')
  const [deckSearchTerm, setDeckSearchTerm] = useState('')
  const [typeFilter, setTypeFilter] = useState('')
  const [raceFilter, setRaceFilter] = useState('')
  const [attrFilter, setAttrFilter] = useState('')
  const [banFilter, setBanFilter] = useState('')
  const [deckTypeFilter, setDeckTypeFilter] = useState('')
  const [deckLevelFilter, setDeckLevelFilter] = useState('')
  const [deckRarityFilter, setDeckRarityFilter] = useState(ALL_RARITY_KEYS)
  const [deckBanFilter, setDeckBanFilter] = useState(ALL_BAN_KEYS)
  const [lang, setLang] = useState('pt')
  const [isMobile, setIsMobile] = useState(() => window.innerWidth <= 768)
  const [scannerOpen, setScannerOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)

  useEffect(() => {
    const checkMobile = () => setIsMobile(window.innerWidth <= 768)
    window.addEventListener('resize', checkMobile)
    return () => window.removeEventListener('resize', checkMobile)
  }, [])

  // Carrega o banco enxuto (cards-lite.json, gerado no build).
  useEffect(() => {
    let alive = true
    fetch('/json/cards-lite.json')
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        return response.json()
      })
      .then((data) => {
        if (!alive) return
        const enriched = data.map(enrichCard)
        const byType = { monster: [], spell: [], trap: [], xyz: [], synchro: [], fusion: [], ritual: [], link: [] }
        const raceSet = new Set()
        const byId = new Map()
        for (const card of enriched) {
          byType[card._cardType]?.push(card)
          if (card.type) raceSet.add(card.type)
          byId.set(card.id, card)
        }
        enriched._byType = byType

        const shared = parseSharedDeck(enriched)
        setCards(enriched)
        setRaces(raceSet)
        if (shared) {
          setDeck(shared)
          setSharedDeckName('Deck Compartilhado')
        } else {
          setDeck(readCurrentDeck(byId))
        }
        setDeckRestored(true)
        setLoadError(false)
        setLoading(false)
      })
      .catch((error) => {
        console.error('Erro ao carregar cartas:', error)
        if (!alive) return
        setLoadError(true)
        setLoading(false)
      })
    return () => { alive = false }
  }, [reloadKey])

  useEffect(() => {
    if (!deckRestored) return
    try {
      localStorage.setItem(CURRENT_DECK_KEY, JSON.stringify(deck.map(c => ({ id: c.id, qty: c.qty, deckType: c.deckType || 'main' }))))
    } catch { /* armazenamento cheio: segue sem salvar */ }
  }, [deck, deckRestored])

  useEffect(() => {
    if (!modalCard) return
    const passcode = cardPasscode(modalCard)
    if (!passcode) return
    let alive = true
    fetchMarketInfo(passcode)
      .then((info) => { if (alive) setMarketInfo({ cardId: modalCard.id, ...info }) })
      .catch((err) => { if (alive) setMarketInfo({ cardId: modalCard.id, error: true, offline: !!err?.offline }) })
    return () => { alive = false }
  }, [modalCard])

  // Codigo de set (ex.: LOB-EN001) e ano da 1a impressao, do printings.json
  // local (funciona offline; carregado so quando um modal abre).
  useEffect(() => {
    if (!modalCard) return
    let alive = true
    import('./printingsData')
      .then((m) => m.loadPrintings().then(() => {
        if (!alive) return
        const all = m.printingsForCard(modalCard.id)
        const def = m.defaultPrinting(modalCard.id) || all[0] || null
        const years = all.map(p => p.year).filter(Boolean)
        setPrintInfo({
          cardId: modalCard.id,
          code: def?.code || '',
          setName: def?.setName || '',
          firstYear: years.length ? Math.min(...years) : null,
          total: all.length,
        })
      }))
      .catch(() => { if (alive) setPrintInfo({ cardId: modalCard.id, error: true }) })
    return () => { alive = false }
  }, [modalCard])

  const getAttributeNamePT = (attr) => translateAttribute(attr)

  const getRacePT = (race) => translateRacePT(race)

  const debouncedSearchTerm = useDebounce(searchTerm, 200)

  // Filtro derivado (useMemo) em vez de effect + setState: um render a menos
  // a cada tecla.
  const { filteredByType, filteredCards } = useMemo(() => {
    const result = { monster: [], spell: [], trap: [], xyz: [], synchro: [], fusion: [], ritual: [], link: [] }
    const flat = []
    if (!cards.length) return { filteredByType: result, filteredCards: flat }

    const terms = searchTerms(debouncedSearchTerm)
    const hasSearch = terms.length > 0
    const lowerAttr = attrFilter?.toLowerCase()

    for (const card of cards) {
      if (hasSearch && !cardSearchScore(card, terms)) continue
      if (typeFilter && card._cardType !== typeFilter) continue
      if (raceFilter && card.type !== raceFilter) continue
      if (attrFilter && card.attribute?.toLowerCase() !== lowerAttr) continue
      if (banFilter && banStatusFor(card) !== banFilter) continue
      result[card._cardType]?.push(card)
      flat.push(card)
    }

    if (hasSearch) {
      sortBySearchScore(flat)
      for (const key of Object.keys(result)) sortBySearchScore(result[key])
    }
    return { filteredByType: result, filteredCards: flat }
  }, [cards, debouncedSearchTerm, typeFilter, raceFilter, attrFilter, banFilter])

  // Pagina volta para 1 sempre que os filtros mudam (sem effect).
  const filterKey = `${debouncedSearchTerm}|${typeFilter}|${raceFilter}|${attrFilter}|${banFilter}`
  const [pageState, setPageState] = useState({ key: '', page: 1 })
  const currentPage = pageState.key === filterKey ? pageState.page : 1
  const setCurrentPage = useCallback((value) => {
    setPageState((prev) => {
      const base = prev.key === filterKey ? prev.page : 1
      return { key: filterKey, page: typeof value === 'function' ? value(base) : value }
    })
  }, [filterKey])

  const deckIdSet = useMemo(() => {
    const set = new Set()
    for (const d of deck) set.add(d.id)
    return set
  }, [deck])

  const addCardFromModal = (card) => {
    const result = tryAddToDeck(deck, card)
    if (result.error) { alert(result.error); return }
    setDeck(result.deck)
  }

  const handleTranslate = () => {
    window.open(`https://translate.google.com/translate?sl=auto&tl=pt&u=${encodeURIComponent(window.location.href)}`, '_blank')
  }

  if (loading) {
    return (
      <div className="loading-overlay">
        <img src="/loading-kaiba.gif" alt="Kaiba" className="loading-kaiba" />
        <div className="loading-text">Carregando as Cartas...</div>
      </div>
    )
  }

  if (loadError) {
    return (
      <div className="loading-overlay">
        <div className="loading-text">Não foi possível carregar o banco de cartas.</div>
        <button className="btn btn-primary" onClick={() => { setLoading(true); setReloadKey(k => k + 1) }}>Tentar novamente</button>
      </div>
    )
  }

  return (
    <BrowserRouter>
      <div className="app">
        <header className="header">
          <div className="header-content">
            <div className="logo">
              <img src="/yugidex-icon.png" alt="Yugidex" className="logo-icon" />
              <h1>Yugioh <span>Dex</span></h1>
            </div>
            {isMobile ? (
              <>
                <button
                  className={`hamburger-btn ${menuOpen ? 'open' : ''}`}
                  onClick={() => setMenuOpen(prev => !prev)}
                  aria-label="Menu"
                  aria-expanded={menuOpen}
                >
                  <span></span>
                  <span></span>
                  <span></span>
                </button>
                <nav className={`nav-tabs mobile-menu ${menuOpen ? 'open' : ''}`}>
                  <NavLink end to="/" className="nav-tab" onClick={() => setMenuOpen(false)}>Cartas</NavLink>
                  <NavLink to="/deck" className="nav-tab" onClick={() => setMenuOpen(false)}>Monte seu Deck</NavLink>
                  <NavLink to="/batalha" className="nav-tab" onClick={() => setMenuOpen(false)}>Pontos de Vida</NavLink>
                  <NavLink to="/criar-card" className="nav-tab" onClick={() => setMenuOpen(false)}>Criação de Cards</NavLink>
                  <NavLink to="/noite-da-rapaziada" className="nav-tab" onClick={() => setMenuOpen(false)}>Noite da Rapaziada</NavLink>
                </nav>
              </>
            ) : (
              <nav className="nav-tabs">
                <NavLink end to="/" className="nav-tab">Cartas</NavLink>
                <NavLink to="/deck" className="nav-tab">Monte seu Deck</NavLink>
                <NavLink to="/batalha" className="nav-tab">Pontos de Vida</NavLink>
                <NavLink to="/criar-card" className="nav-tab">Criação de Cards</NavLink>
                <NavLink to="/noite-da-rapaziada" className="nav-tab">Noite da Rapaziada</NavLink>
              </nav>
            )}
          </div>
          {isMobile && menuOpen && <div className="mobile-menu-backdrop" onClick={() => setMenuOpen(false)} />}
        </header>

        <main className="main-content">
          <Suspense fallback={<PageFallback />}>
          <Routes>
            <Route path="/" element={<CardsView cards={cards} filteredCards={filteredCards} filteredByType={filteredByType} currentPage={currentPage} setCurrentPage={setCurrentPage} setModalCard={setModalCard} searchTerm={searchTerm} setSearchTerm={setSearchTerm} typeFilter={typeFilter} setTypeFilter={setTypeFilter} raceFilter={raceFilter} setRaceFilter={setRaceFilter} attrFilter={attrFilter} setAttrFilter={setAttrFilter} banFilter={banFilter} setBanFilter={setBanFilter} races={races} lang={lang} setLang={setLang} onOpenScanner={() => setScannerOpen(true)} />} />
            <Route path="/deck" element={<DeckPage cards={cards} deck={deck} setDeck={setDeck} deckSearchTerm={deckSearchTerm} setDeckSearchTerm={setDeckSearchTerm} deckTypeFilter={deckTypeFilter} setDeckTypeFilter={setDeckTypeFilter} deckLevelFilter={deckLevelFilter} setDeckLevelFilter={setDeckLevelFilter} deckRarityFilter={deckRarityFilter} setDeckRarityFilter={setDeckRarityFilter} deckBanFilter={deckBanFilter} setDeckBanFilter={setDeckBanFilter} setModalCard={setModalCard} savedDecks={savedDecks} setSavedDecks={setSavedDecks} lang={lang} setLang={setLang} isMobile={isMobile} deckIdSet={deckIdSet} onOpenScanner={() => setScannerOpen(true)} sharedDeckName={sharedDeckName} />} />
            <Route path="/batalha" element={<BattlePage cards={cards} />} />
            <Route path="/criar-card" element={<CardMakerPage cards={cards} />} />
            <Route path="/noite-da-rapaziada" element={<NoiteDaRapaziada />} />
          </Routes>
          </Suspense>
        </main>

        <div className={`modal ${modalCard ? 'active' : ''}`} onClick={() => setModalCard(null)}>
          {modalCard && (() => {
            const shown = cardTextIn(modalCard, lang)
            const subtitle = lang === 'en' ? modalCard._ptName : modalCard.text?.en?.name
            const isMonster = modalCard.cardType === 'monster'
            const linkRating = modalCard.linkArrows?.length || 0
            const qty = copiesInDeck(deck, modalCard.id)
            const info = marketInfo && marketInfo.cardId === modalCard.id ? marketInfo : null
            const typeLine = isMonster
              ? translateMonsterType(modalCard.type, modalCard.classifications) || getTypeLabelPT(modalCard._cardType)
              : [getTypeLabelPT(modalCard._cardType), SUBCATEGORY_PT[modalCard.subcategory]].filter(Boolean).join(' · ')
            return (
              <div className="modal-content" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={shown.name}>
                <button className="modal-close" onClick={() => setModalCard(null)} aria-label="Fechar">&times;</button>
                <div className="card-detail">
                  <div className="card-detail-image">
                    <CardImage card={modalCard} alt={shown.name} />
                  </div>
                  <div className="card-detail-info">
                    <div className="lang-toggle modal-lang">
                      <button className={lang === 'pt' ? 'active' : ''} onClick={() => setLang('pt')}>PT</button>
                      <button className={lang === 'en' ? 'active' : ''} onClick={() => setLang('en')}>EN</button>
                      <button className={lang === 'ja' ? 'active' : ''} onClick={() => setLang('ja')}>JP</button>
                    </div>
                    <h2>{shown.name}</h2>
                    {subtitle && subtitle !== shown.name && <p className="card-detail-subtitle">({subtitle})</p>}
                    <div className="card-detail-meta">
                      <div className="meta-item"><span className="meta-label">Tipo:</span><span className="meta-value">{typeLine}</span></div>
                      {isMonster && <div className="meta-item"><span className="meta-label">Categoria:</span><span className="meta-value">{getTypeLabelPT(modalCard._cardType)}</span></div>}
                      {modalCard.level ? <div className="meta-item"><span className="meta-label">Nível:</span><span className="meta-value">{'★'.repeat(Math.min(modalCard.level, 13))} ({modalCard.level})</span></div> : null}
                      {modalCard.rank ? <div className="meta-item"><span className="meta-label">Classe:</span><span className="meta-value">{modalCard.rank}</span></div> : null}
                      {linkRating ? <div className="meta-item"><span className="meta-label">Link:</span><span className="meta-value">{linkRating}</span></div> : null}
                      {modalCard.scale !== undefined && <div className="meta-item"><span className="meta-label">Escala:</span><span className="meta-value">{modalCard.scale}</span></div>}
                      {modalCard.attribute && <div className="meta-item"><span className="meta-label">Atributo:</span><span className="meta-value">{getAttributeNamePT(modalCard.attribute)}</span></div>}
                      {modalCard.type && <div className="meta-item"><span className="meta-label">Raça:</span><span className="meta-value">{getRacePT(modalCard.type)}</span></div>}
                      {modalCard.atk !== undefined && <div className="meta-item"><span className="meta-label">ATK:</span><span className="meta-value">{modalCard.atk}</span></div>}
                      {modalCard.def !== undefined && !linkRating && <div className="meta-item"><span className="meta-label">DEF:</span><span className="meta-value">{modalCard.def}</span></div>}
                    </div>
                    {shown.pendulumEffect && (
                      <div className="card-effect">
                        <h4>Efeito de Pêndulo</h4>
                        <p>{shown.pendulumEffect}</p>
                      </div>
                    )}
                    <div className="card-effect">
                      <h4>{modalCard.classifications?.includes('normal') ? 'Descrição' : 'Efeito'}</h4>
                      <p>{shown.effect || 'Sem efeito disponível'}</p>
                    </div>
                    {(() => {
                      const passcode = cardPasscode(modalCard)
                      const prints = printInfo && printInfo.cardId === modalCard.id ? printInfo : null
                      const banStatus = banStatusFor(modalCard)
                      const banChange = banChangeFor(modalCard)
                      const releaseDate = info?.tcgDate
                        ? formatDateBR(info.tcgDate)
                        : !passcode || info
                          ? (prints?.firstYear ? `${prints.firstYear} (1ª impressão)` : '—')
                          : 'Consultando...'
                      return (
                        <div className="card-info-panel">
                          <h4>Informações da carta</h4>
                          <dl className="card-info-grid">
                            <dt>Lançamento (TCG)</dt>
                            <dd>{releaseDate}</dd>
                            <dt>Código (senha)</dt>
                            <dd className="mono">{passcode || '—'}</dd>
                            <dt>Código do set</dt>
                            <dd className="mono">
                              {prints ? (prints.code || '—') : 'Carregando...'}
                              {prints?.setName && <span className="card-info-sub">{prints.setName}</span>}
                            </dd>
                            <dt>Banlist TCG</dt>
                            <dd>
                              <span className={`ban-pill ${banStatus}`}>
                                {BAN_LABELS[banStatus] || banStatus}
                                {banStatus in BAN_MAX_COPIES && ` · máx ${BAN_MAX_COPIES[banStatus]}`}
                              </span>
                              <span className="card-info-sub">Lista de {BANLIST_EFFECTIVE}</span>
                              {banChange && (
                                <span className="card-info-sub ban-change">
                                  Mudou: era {BAN_LABELS[banChange.from] || banChange.from} (lista de {BANLIST_PREVIOUS_EFFECTIVE})
                                </span>
                              )}
                            </dd>
                          </dl>
                        </div>
                      )
                    })()}
                    <div className="deck-modal-actions">
                      {qty > 0 ? (
                        <>
                          <button className="btn" onClick={() => setDeck(prev => removeOneFromDeck(prev, modalCard.id))}>
                            {qty <= 1 ? 'Remover' : '−1'}
                          </button>
                          <span className="deck-modal-qty">{qty}/{MAX_COPIES}</span>
                          <button className="btn btn-primary" disabled={qty >= MAX_COPIES} onClick={() => {
                            const entry = deck.find(c => c.id === modalCard.id)
                            const result = tryAddToDeck(deck, modalCard, entry ? sectionOf(entry) : undefined)
                            if (result.error) { alert(result.error); return }
                            setDeck(result.deck)
                          }}>
                            +1
                          </button>
                        </>
                      ) : (
                        <button className="btn btn-primary deck-modal-add" onClick={() => addCardFromModal(modalCard)}>
                          Adicionar ao Deck
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )
          })()}
        </div>

        {scannerOpen && (
          <Suspense fallback={null}>
            <CardScanner
              cards={cards}
              onSelect={(card) => {
                setSearchTerm(card._ptName || card.text?.en?.name || '')
                setScannerOpen(false)
              }}
              onClose={() => setScannerOpen(false)}
            />
          </Suspense>
        )}

        {!isNativeApp && (
          <button className="translate-btn" onClick={handleTranslate} title="Traduzir página">

          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M12.87 15.07l-2.54-2.51.03-.03c1.74-1.94 2.98-4.17 3.71-6.53H17V4h-7V2H8v2H1v2h11.17C11.5 7.92 10.44 9.75 9 11.35 8.07 10.32 7.3 9.19 6.69 8h-2c.73 1.63 1.73 3.17 2.98 4.56l-5.09 5.02L4 19l5-5 3.11 3.11.76-2.04zM18.5 10h-2L12 22h2l1.12-3h4.75L21 22h2l-4.5-12zm-2.62 7l1.62-4.33L19.12 17h-3.24z"/>
          </svg>
          </button>
        )}

        <div className="pyramid-bg"></div>
      </div>
    </BrowserRouter>
  )
}

export default App
