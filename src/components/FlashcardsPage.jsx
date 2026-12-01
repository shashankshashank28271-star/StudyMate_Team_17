import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle, ArrowLeft, ArrowRight, BookOpen, Check, CheckCircle2, Clock3,
  FileText, Layers, LoaderCircle, Pencil, Plus, RotateCcw, Search, Shuffle,
  Sparkles, Trash2, Trophy, Upload, X,
} from 'lucide-react'
import { supabase } from '../auth/supabase'
import {
  ACCEPTED_STUDY_DOCUMENTS, uploadStudyDocument, validateStudyDocument,
} from '../services/studyDocuments'
import {
  FLASHCARD_DIFFICULTIES, FLASHCARD_STYLES, MAX_FLASHCARD_DOCUMENTS,
  MAX_FLASHCARDS_PER_DECK, deleteFlashcardDeck, getFlashcardLibrary,
  getOwnedStudyDocuments, invokeFlashcardsAI, recordFlashcardReview,
  saveFlashcardDeck, validateFlashcards,
} from '../services/flashcards'

const AI_DOCUMENT_LIMIT = 8 * 1024 * 1024
const formatSize = bytes => {
  if (!Number.isFinite(Number(bytes)) || Number(bytes) < 0) return '—'
  if (Number(bytes) < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB']
  let size = Number(bytes) / 1024
  let index = 0
  while (size >= 1024 && index < units.length - 1) {
    size /= 1024
    index += 1
  }
  return `${size.toFixed(size < 10 ? 1 : 0)} ${units[index]}`
}

const makeCard = () => ({ id: `draft-${globalThis.crypto.randomUUID()}`, front: '', back: '', sourceReference: '' })
const isValidPageRange = value => {
  if (!/^\d+(?:-\d+)?(?:\s*,\s*\d+(?:-\d+)?)*$/.test(value)) return false
  return value.split(',').every(part => {
    const [startText, endText = startText] = part.trim().split('-')
    const start = Number(startText)
    const end = Number(endText)
    return Number.isSafeInteger(start) && Number.isSafeInteger(end) && start >= 1 && end >= start && end - start < 100
  })
}
const makeDraft = mode => ({
  mode,
  id: null,
  title: '',
  subject: '',
  topic: '',
  grade: '',
  board: '',
  difficulty: 'Medium',
  cardStyle: 'question_answer',
  count: 10,
  pageRange: '',
  sourceDocumentIds: [],
  cards: mode === 'manual' ? [makeCard()] : [],
})
const formatDate = value => value ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(value)) : 'Not studied yet'
const deckProgress = deck => deck.cards.length
  ? Math.round((deck.cards.filter(card => card.latestReview?.response === 'know_it').length / deck.cards.length) * 100)
  : 0

function shuffle(items) {
  const result = [...items]
  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = Math.floor(Math.random() * (index + 1))
    ;[result[index], result[other]] = [result[other], result[index]]
  }
  return result
}

function makeStudyOrder(cards) {
  const priority = { need_practice: 0, review_again: 1 }
  return [...cards].sort((a, b) => {
    const aPriority = priority[a.latestReview?.response] ?? 2
    const bPriority = priority[b.latestReview?.response] ?? 2
    if (aPriority !== bPriority) return aPriority - bPriority
    const aDue = a.latestReview?.next_review_at ? new Date(a.latestReview.next_review_at).getTime() : 0
    const bDue = b.latestReview?.next_review_at ? new Date(b.latestReview.next_review_at).getTime() : 0
    return aDue - bDue
  })
}

function StatCard({ icon: Icon, label, value, note, tint }) {
  return (
    <article className={`fc-stat-card ${tint || ''}`}>
      <span className="fc-stat-icon"><Icon size={18} /></span>
      <div><small>{label}</small><strong>{value}</strong><span>{note}</span></div>
    </article>
  )
}

function FlashcardStudy({ session, onClose, onReview, onRestart, onStudyDifficult, onAssist }) {
  const [index, setIndex] = useState(0)
  const [flipped, setFlipped] = useState(false)
  const [reviewed, setReviewed] = useState({})
  const [phase, setPhase] = useState('study')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [startedAt] = useState(() => Date.now())
  const [durationNow, setDurationNow] = useState(startedAt)
  const [finishedAt, setFinishedAt] = useState(null)
  const [assistantOpen, setAssistantOpen] = useState(false)
  const card = session.cards[index]
  const total = session.cards.length
  const reviewedCount = Object.keys(reviewed).length
  const progress = total ? Math.round((reviewedCount / total) * 100) : 0
  const durationSeconds = Math.max(0, Math.floor(((finishedAt || durationNow) - startedAt) / 1000))
  const results = Object.values(reviewed)

  const close = useCallback(() => {
    if (reviewedCount > 0 && reviewedCount < total && !window.confirm('Your answers are already saved. Exit this study session?')) return
    onClose()
  }, [onClose, reviewedCount, total])

  useEffect(() => {
    if (phase !== 'study') return undefined
    const timer = window.setInterval(() => setDurationNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [phase])

  useEffect(() => {
    function handleKeys(event) {
      if (event.key === 'Escape') {
        event.preventDefault()
        close()
        return
      }
      if (phase !== 'study' || event.target?.closest?.('button, input, textarea, select')) return
      if (event.key === ' ' || event.key === 'Enter') {
        event.preventDefault()
        setFlipped(value => !value)
      } else if (event.key === 'ArrowLeft') {
        setIndex(value => Math.max(0, value - 1))
        setFlipped(false)
      } else if (event.key === 'ArrowRight') {
        setIndex(value => Math.min(total - 1, value + 1))
        setFlipped(false)
      }
    }
    document.addEventListener('keydown', handleKeys)
    return () => document.removeEventListener('keydown', handleKeys)
  }, [close, phase, total])

  async function submitReview(response) {
    if (!card || saving) return
    setSaving(true)
    setError('')
    try {
      await onReview(card.id, response)
      const nextReviewed = { ...reviewed, [card.id]: response }
      setReviewed(nextReviewed)
      setFlipped(false)
      if (Object.keys(nextReviewed).length === total) {
        setFinishedAt(Date.now())
        setPhase('results')
      } else {
        for (let offset = 1; offset <= total; offset += 1) {
          const next = (index + offset) % total
          if (!nextReviewed[session.cards[next].id]) {
            setIndex(next)
            break
          }
        }
      }
    } catch (reviewError) {
      setError(reviewError instanceof Error ? reviewError.message : 'Your review was not saved. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  function restart(cards = session.cards) {
    setReviewed({})
    setIndex(0)
    setFlipped(false)
    setFinishedAt(null)
    setDurationNow(Date.now())
    setPhase('study')
    onRestart(cards)
  }

  const resultCounts = {
    know_it: results.filter(value => value === 'know_it').length,
    need_practice: results.filter(value => value === 'need_practice').length,
    review_again: results.filter(value => value === 'review_again').length,
  }

  return (
    <div className="fc-study-backdrop" role="presentation">
      <section className="fc-study-dialog" role="dialog" aria-modal="true" aria-labelledby="fc-study-title">
        <header className="fc-study-header">
          <div className="fc-study-title"><span><Layers size={18} /></span><div><h2 id="fc-study-title">{session.deck.title}</h2><p>{session.deck.subject || 'Flashcard review'}{session.deck.topic ? ` · ${session.deck.topic}` : ''}</p></div></div>
          <div className="fc-study-tools">
            {phase === 'study' && <button type="button" className="fc-icon-button" onClick={() => setAssistantOpen(value => !value)} aria-label="Open flashcard assistant"><Sparkles size={17} /></button>}
            {phase === 'study' && <button type="button" className="fc-icon-button" onClick={() => restart(shuffle(session.cards))} aria-label="Shuffle cards"><Shuffle size={17} /></button>}
            {phase === 'study' && <button type="button" className="fc-icon-button" onClick={() => restart()} aria-label="Restart deck"><RotateCcw size={17} /></button>}
            <button type="button" className="fc-icon-button" onClick={close} aria-label="Exit study mode"><X size={19} /></button>
          </div>
        </header>

        {phase === 'study' ? (
          <div className="fc-study-content">
            <div className="fc-session-progress">
              <span>Card {index + 1} of {total}</span><strong>{reviewedCount} reviewed</strong>
              <div className="fc-progress-track"><i style={{ width: `${progress}%` }} /></div>
            </div>
            {assistantOpen && (
              <FlashcardAssistant
                deck={session.deck}
                card={card}
                onAddRelated={onAssist}
                onClose={() => setAssistantOpen(false)}
              />
            )}
            <button
              type="button"
              className={`fc-flip-card ${flipped ? 'is-flipped' : ''}`}
              onClick={() => setFlipped(value => !value)}
              aria-label={flipped ? 'Show the front of the flashcard' : 'Reveal the answer'}
              aria-pressed={flipped}
            >
              <span className="fc-flip-inner">
                <span className="fc-flip-face fc-flip-front"><small>FRONT</small><strong>{card?.front}</strong><span>Click or press Space to reveal</span></span>
                <span className="fc-flip-face fc-flip-back"><small>ANSWER</small><strong>{card?.back}</strong>{card?.source_reference && <span className="fc-source-citation">{card.source_reference}</span>}</span>
              </span>
            </button>
            <div className="fc-study-navigation">
              <button type="button" className="fc-button fc-button-secondary" onClick={() => { setIndex(value => Math.max(0, value - 1)); setFlipped(false) }} disabled={index === 0}><ArrowLeft size={16} /> Previous</button>
              <span>Use ← / → to navigate</span>
              <button type="button" className="fc-button fc-button-secondary" onClick={() => { setIndex(value => Math.min(total - 1, value + 1)); setFlipped(false) }} disabled={index === total - 1}>Next <ArrowRight size={16} /></button>
            </div>
            <div className="fc-response-actions">
              <p>{flipped ? 'How well did you remember it?' : 'Reveal the answer to record your review.'}</p>
              <div>
                <button type="button" className="fc-response know" disabled={!flipped || saving} onClick={() => submitReview('know_it')}><Check size={17} /> Know it</button>
                <button type="button" className="fc-response practice" disabled={!flipped || saving} onClick={() => submitReview('need_practice')}><RotateCcw size={16} /> Need practice</button>
                <button type="button" className="fc-response again" disabled={!flipped || saving} onClick={() => submitReview('review_again')}><Clock3 size={16} /> Review again</button>
              </div>
            </div>
            {saving && <p className="fc-inline-status" role="status"><LoaderCircle size={15} className="fc-spin" /> Saving your review…</p>}
            {error && <p className="fc-inline-error" role="alert"><AlertCircle size={15} />{error}</p>}
          </div>
        ) : (
          <div className="fc-results">
            <span className="fc-results-trophy"><Trophy size={28} /></span>
            <span className="fc-eyebrow">SESSION COMPLETE</span>
            <h2>Nice work!</h2>
            <p>You reviewed {reviewedCount} {reviewedCount === 1 ? 'card' : 'cards'} in {Math.floor(durationSeconds / 60)}m {durationSeconds % 60}s.</p>
            <div className="fc-result-grid">
              <div><strong>{resultCounts.know_it}</strong><span>Know it</span></div>
              <div><strong>{resultCounts.need_practice}</strong><span>Need practice</span></div>
              <div><strong>{resultCounts.review_again}</strong><span>Review again</span></div>
              <div><strong>{Math.round((resultCounts.know_it / Math.max(1, reviewedCount)) * 100)}%</strong><span>Know-it share</span></div>
            </div>
            <div className="fc-results-actions">
              <button type="button" className="fc-button fc-button-primary" onClick={() => restart()}><RotateCcw size={16} /> Study again</button>
              <button
                type="button"
                className="fc-button fc-button-secondary"
                disabled={!session.cards.some(item => reviewed[item.id] !== 'know_it')}
                onClick={() => {
                  const difficult = session.cards.filter(item => reviewed[item.id] && reviewed[item.id] !== 'know_it')
                  onStudyDifficult(difficult)
                }}
              >Review difficult cards</button>
              <button type="button" className="fc-button fc-button-quiet" onClick={onClose}>Return to decks</button>
            </div>
          </div>
        )}
      </section>
    </div>
  )
}

function FlashcardAssistant({ deck, card, onAddRelated, onClose }) {
  const [mode, setMode] = useState('explain')
  const [response, setResponse] = useState('')
  const [relatedCard, setRelatedCard] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  async function requestHelp(nextMode) {
    setMode(nextMode)
    setLoading(true)
    setResponse('')
    setRelatedCard(null)
    setError('')
    try {
      if (nextMode === 'related') {
        const source = deck.source_document_ids?.length ? 'documents' : 'subject'
        const data = await invokeFlashcardsAI({
          action: 'generate-flashcards',
          documentIds: source === 'documents' ? deck.source_document_ids : [],
          flashcards: {
            source,
            subject: deck.subject || 'General learning',
            topic: deck.topic,
            difficulty: deck.difficulty,
            cardStyle: deck.card_style,
            count: 1,
            avoidFronts: [card.front, ...deck.cards.map(item => item.front)],
          },
        })
        setRelatedCard(validateFlashcards(data?.cards, 1)[0])
      } else {
        const data = await invokeFlashcardsAI({
          action: 'flashcard-assistant',
          assistant: { mode: nextMode, subject: deck.subject || 'General learning', topic: deck.topic, card },
        })
        setResponse(typeof data?.response === 'string' ? data.response : '')
      }
    } catch (assistantError) {
      setError(assistantError instanceof Error ? assistantError.message : 'The card assistant is unavailable.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <section className="fc-assistant-panel" aria-label="Flashcard assistant">
      <header><strong><Sparkles size={15} /> AI card assistant</strong><button type="button" onClick={onClose} aria-label="Close assistant"><X size={16} /></button></header>
      <div className="fc-assistant-options">
        {[['explain', 'Explain'], ['simplify', 'Simplify'], ['example', 'Give an example'], ['related', 'Related card']].map(([value, label]) => (
          <button type="button" key={value} className={mode === value ? 'active' : ''} disabled={loading} onClick={() => requestHelp(value)}>{label}</button>
        ))}
      </div>
      {loading && <p className="fc-inline-status"><LoaderCircle size={14} className="fc-spin" /> Thinking…</p>}
      {response && <p className="fc-assistant-response">{response}</p>}
      {relatedCard && <div className="fc-related-card"><strong>{relatedCard.front}</strong><p>{relatedCard.back}</p><button type="button" className="fc-button fc-button-secondary" onClick={() => onAddRelated(deck, relatedCard)}><Plus size={14} /> Add to deck</button></div>}
      {error && <p className="fc-inline-error" role="alert"><AlertCircle size={14} />{error}</p>}
    </section>
  )
}

export default function FlashcardsPage({ user }) {
  const fileInputRef = useRef(null)
  const [library, setLibrary] = useState({ decks: [], stats: { totalCards: 0, totalDecks: 0, mastered: 0, due: 0 } })
  const [loading, setLoading] = useState(true)
  const [clock, setClock] = useState(() => Date.now())
  const [pageError, setPageError] = useState('')
  const [toast, setToast] = useState('')
  const [creator, setCreator] = useState(null)
  const [draft, setDraft] = useState(null)
  const [generationError, setGenerationError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [busy, setBusy] = useState(false)
  const [regenerating, setRegenerating] = useState(null)
  const [availableDocuments, setAvailableDocuments] = useState([])
  const [documentsLoading, setDocumentsLoading] = useState(false)
  const [documentsError, setDocumentsError] = useState('')
  const [documentSearch, setDocumentSearch] = useState('')
  const [uploadRows, setUploadRows] = useState([])
  const [dragging, setDragging] = useState(false)
  const [search, setSearch] = useState('')
  const [subjectFilter, setSubjectFilter] = useState('all')
  const [difficultyFilter, setDifficultyFilter] = useState('all')
  const [sortBy, setSortBy] = useState('recent')
  const [studySession, setStudySession] = useState(null)

  const refresh = useCallback(async () => {
    setPageError('')
    try {
      const next = await getFlashcardLibrary(user?.id)
      setLibrary(next)
    } catch (error) {
      setPageError(error instanceof Error ? error.message : 'Could not load your flashcards.')
    } finally {
      setLoading(false)
    }
  }, [user?.id])

  useEffect(() => { refresh() }, [refresh])
  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 60000)
    return () => window.clearInterval(timer)
  }, [])
  useEffect(() => {
    if (!toast) return undefined
    const timer = window.setTimeout(() => setToast(''), 3500)
    return () => window.clearTimeout(timer)
  }, [toast])

  const subjects = useMemo(() => [...new Set(library.decks.map(deck => deck.subject).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [library.decks])
  const visibleDecks = useMemo(() => {
    const query = search.trim().toLocaleLowerCase()
    const filtered = library.decks.filter(deck => (
      (!query || `${deck.title} ${deck.subject} ${deck.topic}`.toLocaleLowerCase().includes(query))
      && (subjectFilter === 'all' || deck.subject === subjectFilter)
      && (difficultyFilter === 'all' || deck.difficulty === difficultyFilter)
    ))
    return filtered.sort((a, b) => sortBy === 'alphabetical'
      ? a.title.localeCompare(b.title)
      : new Date(b.last_studied_at || b.updated_at).getTime() - new Date(a.last_studied_at || a.updated_at).getTime())
  }, [library.decks, search, subjectFilter, difficultyFilter, sortBy])
  const isCardDue = useCallback(card => (
    !card.latestReview || new Date(card.latestReview.next_review_at).getTime() <= clock
  ), [clock])
  const filteredDocuments = useMemo(() => {
    const query = documentSearch.trim().toLocaleLowerCase()
    return availableDocuments.filter(document => !query || document.name.toLocaleLowerCase().includes(query))
  }, [availableDocuments, documentSearch])

  function openCreator(mode) {
    setCreator(mode)
    setDraft(makeDraft(mode))
    setGenerationError('')
    setSaveError('')
    setUploadRows([])
    setAvailableDocuments([])
    setDocumentsError('')
    setDocumentSearch('')
    if (mode === 'documents') loadDocuments()
  }

  function openDeckEditor(deck, mode = 'edit') {
    setCreator(mode)
    setDraft({
      mode: 'manual',
      id: deck.id,
      title: deck.title,
      subject: deck.subject || '',
      topic: deck.topic || '',
      grade: '',
      board: '',
      difficulty: deck.difficulty,
      cardStyle: deck.card_style,
      count: deck.cards.length,
      pageRange: '',
      sourceDocumentIds: deck.source_document_ids || [],
      cards: deck.cards.map(card => ({
        id: card.id,
        front: card.front,
        back: card.back,
        sourceReference: card.source_reference || '',
      })),
    })
    setGenerationError('')
    setSaveError('')
    setUploadRows([])
  }

  function closeCreator() {
    if (busy) return
    setCreator(null)
    setDraft(null)
  }

  function updateDraft(patch) {
    setDraft(current => ({ ...current, ...patch }))
  }

  function updateCard(index, patch) {
    setDraft(current => ({
      ...current,
      cards: current.cards.map((card, cardIndex) => cardIndex === index ? { ...card, ...patch } : card),
    }))
  }

  function removeDraftCard(index) {
    setDraft(current => ({ ...current, cards: current.cards.filter((_, cardIndex) => cardIndex !== index) }))
  }

  async function loadDocuments() {
    setDocumentsLoading(true)
    setDocumentsError('')
    try {
      setAvailableDocuments(await getOwnedStudyDocuments(user?.id))
    } catch (error) {
      setDocumentsError(error instanceof Error ? error.message : 'Could not load My Documents.')
    } finally {
      setDocumentsLoading(false)
    }
  }

  function toggleDocument(document) {
    setDocumentsError('')
    setDraft(current => {
      const selected = current.sourceDocumentIds.includes(document.id)
      if (selected) return { ...current, sourceDocumentIds: current.sourceDocumentIds.filter(id => id !== document.id) }
      if (current.sourceDocumentIds.length >= MAX_FLASHCARD_DOCUMENTS) {
        setDocumentsError(`Select up to ${MAX_FLASHCARD_DOCUMENTS} documents per deck.`)
        return current
      }
      return { ...current, sourceDocumentIds: [...current.sourceDocumentIds, document.id] }
    })
  }

  function updateUploadRow(key, patch) {
    setUploadRows(current => current.map(row => row.key === key ? { ...row, ...patch } : row))
  }

  async function uploadFiles(fileList) {
    const files = Array.from(fileList || [])
    if (!files.length) return
    const alreadySelected = draft?.sourceDocumentIds?.length || 0
    if (files.length + alreadySelected > MAX_FLASHCARD_DOCUMENTS) {
      setGenerationError(`Use no more than ${MAX_FLASHCARD_DOCUMENTS} source documents at a time.`)
      return
    }
    setGenerationError('')
    const rows = files.map(file => ({
      key: globalThis.crypto.randomUUID(),
      name: file.name,
      size: file.size,
      progress: 0,
      status: 'queued',
      message: 'Waiting to upload.',
      documentId: '',
    }))
    setUploadRows(current => [...rows, ...current])
    for (let index = 0; index < files.length; index += 1) {
      const file = files[index]
      const row = rows[index]
      const invalid = validateStudyDocument(file)
      if (invalid) {
        updateUploadRow(row.key, { status: 'error', message: invalid })
        continue
      }
      if (file.size > AI_DOCUMENT_LIMIT) {
        updateUploadRow(row.key, {
          status: 'error',
          message: `AI document processing is limited to ${formatSize(AI_DOCUMENT_LIMIT)} per file.`,
        })
        continue
      }
      updateUploadRow(row.key, { status: 'uploading', message: 'Uploading to your private My Documents library…' })
      try {
        const document = await uploadStudyDocument({
          userId: user.id,
          file,
          subject: draft.subject.trim() || 'Other',
          category: 'Flashcard source',
          onUploadProgress: progress => updateUploadRow(row.key, { progress: progress.percent }),
        })
        setDraft(current => ({ ...current, sourceDocumentIds: [...new Set([...current.sourceDocumentIds, document.id])] }))
        setAvailableDocuments(current => [document, ...current.filter(item => item.id !== document.id)])
        updateUploadRow(row.key, {
          status: 'uploaded',
          message: 'Uploaded. Text will be extracted securely when you generate cards.',
          documentId: document.id,
          progress: 100,
        })
      } catch (error) {
        updateUploadRow(row.key, {
          status: 'error',
          message: error instanceof Error ? error.message : 'Upload failed.',
        })
      }
    }
  }

  function buildGenerationRequest(count) {
    if (creator === 'documents') {
      if (!draft.sourceDocumentIds.length) throw new Error('Upload a study material or choose a file from My Documents.')
    } else if (!draft.subject.trim()) {
      throw new Error('Enter any subject you want to study.')
    }
    if (!Number.isInteger(Number(count)) || Number(count) < 1 || Number(count) > 30) {
      throw new Error('Choose between 1 and 30 flashcards.')
    }
    if (draft.pageRange.trim() && !isValidPageRange(draft.pageRange.trim())) {
      throw new Error('Enter pages like 2-5 or 2,4,6.')
    }
    return {
      source: creator === 'documents' ? 'documents' : 'subject',
      subject: draft.subject.trim(),
      topic: draft.topic.trim(),
      grade: draft.grade.trim(),
      board: draft.board.trim(),
      difficulty: draft.difficulty,
      cardStyle: draft.cardStyle,
      count: Number(count),
      pageRange: draft.pageRange.trim(),
      avoidFronts: draft.cards.map(card => card.front).filter(Boolean),
    }
  }

  async function processSelectedDocuments(documentIds) {
    if (!supabase) throw new Error('Supabase is not configured.')
    const { data, error } = await supabase.functions.invoke('ai-chat', {
      body: { action: 'process-documents', documentIds },
    })
    if (error) throw new Error(typeof data?.error === 'string' ? data.error : error.message)
    if (!Array.isArray(data?.documents)) throw new Error('The secure document processor returned an invalid response.')
    for (const result of data.documents) {
      const row = uploadRows.find(item => item.documentId === result.documentId)
      if (row) updateUploadRow(row.key, {
        status: result.status === 'ready' ? 'ready' : 'error',
        message: result.status === 'ready' ? 'Processed and ready for flashcard generation.' : result.error || 'This file could not be processed.',
      })
    }
    const failed = data.documents.find(result => result.status !== 'ready')
    if (failed) throw new Error(`${failed.name || 'A selected document'}: ${failed.error || 'This file could not be read.'}`)
  }

  async function generateCards(replaceIndex = null, all = false) {
    setGenerationError('')
    let request
    try {
      request = buildGenerationRequest(replaceIndex !== null ? 1 : draft.count)
    } catch (error) {
      setGenerationError(error instanceof Error ? error.message : 'Check the flashcard settings.')
      return
    }
    if (replaceIndex !== null) setRegenerating(replaceIndex)
    else setBusy(true)
    try {
      const documentIds = creator === 'documents' ? draft.sourceDocumentIds : []
      if (documentIds.length) {
        setUploadRows(current => current.map(row => documentIds.includes(row.documentId) ? {
          ...row,
          status: 'processing',
          message: 'Extracting text securely…',
        } : row))
        await processSelectedDocuments(documentIds)
      }
      const data = await invokeFlashcardsAI({
        action: 'generate-flashcards',
        documentIds,
        flashcards: {
          ...request,
          avoidFronts: replaceIndex !== null
            ? draft.cards.filter((_, index) => index !== replaceIndex).map(card => card.front)
            : all ? draft.cards.map(card => card.front) : request.avoidFronts,
        },
      })
      const cards = validateFlashcards(data?.cards, replaceIndex === null ? request.count : 1)
      if (replaceIndex !== null) {
        setDraft(current => ({
          ...current,
          cards: current.cards.map((card, index) => index === replaceIndex
            ? { ...cards[0], sourceReference: data.cards[0]?.sourceReference || '' }
            : card),
        }))
      } else {
        const generatedCards = cards.map((card, index) => ({
          ...card,
          sourceReference: data.cards[index]?.sourceReference || '',
        }))
        setDraft(current => ({
          ...current,
          title: current.title || data.topic?.trim() || (data.subject ? `${data.subject} Flashcards` : 'Study Material Flashcards'),
          subject: current.subject || data.subject || '',
          cards: generatedCards,
        }))
      }
      setUploadRows(current => current.map(row => documentIds.includes(row.documentId) ? {
        ...row,
        status: 'ready',
        message: 'Processed and used for these flashcards.',
      } : row))
    } catch (error) {
      setGenerationError(error instanceof Error ? error.message : 'Flashcard generation failed. Please try again.')
      const ids = draft.sourceDocumentIds
      setUploadRows(current => current.map(row => ids.includes(row.documentId) && row.status === 'processing' ? {
        ...row,
        status: 'error',
        message: error instanceof Error ? error.message : 'Document processing failed.',
      } : row))
    } finally {
      setBusy(false)
      setRegenerating(null)
    }
  }

  async function saveDraft(startStudy = false) {
    setSaveError('')
    if (!draft.title.trim()) {
      setSaveError('Add a title for this deck.')
      return
    }
    if (!draft.cards.length || draft.cards.length > MAX_FLASHCARDS_PER_DECK) {
      setSaveError(`A deck must contain between 1 and ${MAX_FLASHCARDS_PER_DECK} cards.`)
      return
    }
    setBusy(true)
    try {
      await saveFlashcardDeck(user.id, draft)
      const previousDeckId = draft.id
      const refreshed = await getFlashcardLibrary(user.id)
      setLibrary(refreshed)
      setCreator(null)
      setDraft(null)
      setToast(previousDeckId ? 'Your deck has been updated.' : 'Your flashcard deck is saved.')
      if (startStudy) {
        const deck = refreshed.decks.find(item => item.id === previousDeckId)
          || refreshed.decks.find(item => item.title === draft.title.trim() && item.created_at)
        if (deck?.cards.length) startStudySession(deck)
      }
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Could not save this deck.')
    } finally {
      setBusy(false)
    }
  }

  function startStudySession(deck, cards = deck.cards) {
    const ordered = makeStudyOrder(cards)
    setStudySession({ deck, cards: ordered })
  }

  async function addRelatedCard(deck, card) {
    try {
      const updatedDeck = { ...deck, cards: [...deck.cards, { ...card, id: `draft-${globalThis.crypto.randomUUID()}` }] }
      await saveFlashcardDeck(user.id, updatedDeck)
      await refresh()
      setToast('The related card has been added to your deck.')
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'Could not add the related card.')
    }
  }

  async function removeDeck(deck) {
    if (!window.confirm(`Delete “${deck.title}” and its cards? This cannot be undone.`)) return
    try {
      await deleteFlashcardDeck(user.id, deck.id)
      await refresh()
      setToast('Deck deleted.')
    } catch (error) {
      setPageError(error instanceof Error ? error.message : 'Could not delete this deck.')
    }
  }

  async function answerFlashcard(flashcardId, response) {
    const savedReview = await recordFlashcardReview(flashcardId, response)
    const review = Array.isArray(savedReview) ? savedReview[0] : savedReview
    if (!review?.reviewed_at || !review?.next_review_at) throw new Error('The saved review response was incomplete. Refresh your decks and try again.')
    setLibrary(current => ({
      ...current,
      decks: current.decks.map(deck => ({
        ...deck,
        last_studied_at: deck.cards.some(card => card.id === flashcardId) ? review.reviewed_at : deck.last_studied_at,
        cards: deck.cards.map(card => card.id === flashcardId
          ? {
            ...card,
            latestReview: review,
          }
          : card),
      })),
    }))
  }

  async function changeAssistantCard(deck, card) {
    await addRelatedCard(deck, card)
  }

  return (
    <section className="flashcards-page">
      <header className="fc-page-heading">
        <div><span className="fc-eyebrow"><Layers size={14} /> YOUR STUDY SPACE</span><h1>Flashcards</h1><p>Remember more. Learn smarter.</p></div>
        <button type="button" className="fc-button fc-button-primary" onClick={() => openCreator('manual')}><Plus size={17} /> Create flashcards</button>
      </header>

      <div className="fc-stats-grid">
        <StatCard icon={Layers} label="Total flashcards" value={loading ? '—' : library.stats.totalCards} note="Across all your decks" tint="blue" />
        <StatCard icon={BookOpen} label="Total decks" value={loading ? '—' : library.stats.totalDecks} note="Your saved collections" tint="lavender" />
        <StatCard icon={CheckCircle2} label="Cards mastered" value={loading ? '—' : library.stats.mastered} note="Latest response: Know it" tint="sage" />
        <StatCard icon={Clock3} label="Due for review" value={loading ? '—' : library.stats.due} note="Includes cards not yet studied" tint="peach" />
      </div>

      <section className="fc-create-section">
        <div className="fc-section-title"><div><span className="fc-eyebrow">BUILD YOUR MEMORY</span><h2>Create a deck</h2></div><p>Start with your own notes, any topic, or a blank set.</p></div>
        <div className="fc-create-grid">
          <button type="button" className="fc-create-card upload" onClick={() => openCreator('documents')}>
            <span className="fc-create-icon"><Upload size={20} /></span><strong>Upload &amp; create</strong><span>Turn your actual study materials into cards.</span><small>PDF, DOC, DOCX, PPT, PPTX, TXT, JPG, PNG</small>
          </button>
          <button type="button" className="fc-create-card ai" onClick={() => openCreator('ai')}>
            <span className="fc-create-icon"><Sparkles size={20} /></span><strong>Generate with AI</strong><span>Create cards for any subject or topic you enter.</span><small>Free-text subject · Preview before saving</small>
          </button>
          <button type="button" className="fc-create-card manual" onClick={() => openCreator('manual')}>
            <span className="fc-create-icon"><Pencil size={20} /></span><strong>Create manually</strong><span>Build your own deck one card at a time.</span><small>Write, edit and organize your cards</small>
          </button>
        </div>
      </section>

      <section className="fc-deck-section">
        <div className="fc-section-title">
          <div><span className="fc-eyebrow">YOUR COLLECTION</span><h2>My flashcard decks</h2></div>
          {library.stats.due > 0 && <span className="fc-due-pill"><Clock3 size={14} /> {library.stats.due} due to review</span>}
        </div>
        <div className="fc-deck-toolbar">
          <label className="fc-search"><Search size={16} /><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search decks, subjects or topics" aria-label="Search flashcard decks" /></label>
          <select value={subjectFilter} onChange={event => setSubjectFilter(event.target.value)} aria-label="Filter by subject">
            <option value="all">All subjects</option>{subjects.map(subject => <option value={subject} key={subject}>{subject}</option>)}
          </select>
          <select value={difficultyFilter} onChange={event => setDifficultyFilter(event.target.value)} aria-label="Filter by difficulty">
            <option value="all">All difficulties</option>{FLASHCARD_DIFFICULTIES.map(difficulty => <option key={difficulty}>{difficulty}</option>)}
          </select>
          <select value={sortBy} onChange={event => setSortBy(event.target.value)} aria-label="Sort decks">
            <option value="recent">Recently studied</option><option value="alphabetical">Alphabetical</option>
          </select>
        </div>

        {pageError && <div className="fc-alert" role="alert"><AlertCircle size={17} /><span>{pageError}</span><button type="button" onClick={refresh}>Retry</button></div>}
        {loading ? (
          <div className="fc-deck-grid" aria-label="Loading decks">{[1, 2, 3].map(index => <div className="fc-deck-skeleton" key={index}><i /><i /><i /></div>)}</div>
        ) : !pageError && !library.decks.length ? (
          <div className="fc-empty-state"><span><Layers size={26} /></span><h3>Your first deck starts here</h3><p>Create cards manually, generate a deck on any subject, or use your own study notes.</p><div><button type="button" className="fc-button fc-button-primary" onClick={() => openCreator('ai')}><Sparkles size={16} /> Generate with AI</button><button type="button" className="fc-button fc-button-secondary" onClick={() => openCreator('documents')}><Upload size={16} /> Use my materials</button></div></div>
        ) : !pageError && !visibleDecks.length ? (
          <div className="fc-filter-empty"><p>No decks match these filters.</p><button type="button" onClick={() => { setSearch(''); setSubjectFilter('all'); setDifficultyFilter('all') }}>Clear filters</button></div>
        ) : (
          <div className="fc-deck-grid">
            {visibleDecks.map(deck => {
              const mastered = deck.cards.filter(card => card.latestReview?.response === 'know_it').length
              const due = deck.cards.filter(isCardDue).length
              const progress = deckProgress(deck)
              return (
                <article className="fc-deck-card" key={deck.id}>
                  <div className="fc-deck-card-top"><span className="fc-deck-mark"><Layers size={19} /></span><span className="fc-difficulty">{deck.difficulty}</span></div>
                  <h3>{deck.title}</h3>
                  <p className="fc-deck-subtitle">{[deck.subject, deck.topic].filter(Boolean).join(' · ') || 'Personal study deck'}</p>
                  <div className="fc-deck-metrics"><span><strong>{deck.cards.length}</strong> cards</span><span><strong>{mastered}</strong> mastered</span><span><strong>{due}</strong> due</span></div>
                  <div className="fc-deck-progress"><div><span>Progress</span><strong>{progress}%</strong></div><div className="fc-progress-track"><i style={{ width: `${progress}%` }} /></div></div>
                  <p className="fc-last-studied"><Clock3 size={13} /> {deck.last_studied_at ? `Last studied ${formatDate(deck.last_studied_at)}` : 'Not studied yet'}</p>
                  <div className="fc-deck-actions">
                    <button type="button" className="fc-button fc-button-primary" disabled={!deck.cards.length} onClick={() => startStudySession(deck)}><BookOpen size={15} /> Study now</button>
                    <button type="button" className="fc-button fc-button-secondary" disabled={!due} onClick={() => startStudySession(deck, makeStudyOrder(deck.cards.filter(isCardDue)))} title="Review cards due now"><Clock3 size={15} /> Due ({due})</button>
                  </div>
                  <div className="fc-deck-manage">
                    <button type="button" onClick={() => openDeckEditor(deck, 'edit')}><Pencil size={14} /> Edit deck</button>
                    <button type="button" onClick={() => openDeckEditor(deck, 'rename')}><FileText size={14} /> Rename</button>
                    <button type="button" onClick={() => openDeckEditor(deck, 'add')}><Plus size={14} /> Add cards</button>
                    <button type="button" className="danger" onClick={() => removeDeck(deck)}><Trash2 size={14} /> Delete</button>
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </section>

      {creator && draft && (
        <div className="fc-modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) closeCreator() }}>
          <section className="fc-creator-dialog" role="dialog" aria-modal="true" aria-labelledby="fc-creator-title">
            <header className="fc-creator-header">
              <div><span className="fc-eyebrow">{creator === 'documents' ? 'FROM YOUR MATERIALS' : creator === 'ai' ? 'AI-POWERED CREATION' : 'YOUR OWN CARDS'}</span><h2 id="fc-creator-title">{creator === 'documents' ? 'Upload & create' : creator === 'ai' ? 'Generate flashcards' : creator === 'rename' ? 'Rename deck' : creator === 'add' ? 'Add cards to deck' : draft.id ? 'Edit deck' : 'Create manually'}</h2></div>
              <button type="button" className="fc-icon-button" onClick={closeCreator} disabled={busy} aria-label="Close dialog"><X size={19} /></button>
            </header>

            {creator !== 'rename' && <div className="fc-creator-fields">
              <label>Deck title<input maxLength={120} value={draft.title} onChange={event => updateDraft({ title: event.target.value })} placeholder="e.g. Biology: Cell Structure" /></label>
              <div className="fc-field-row">
                <label>Subject<input maxLength={120} value={draft.subject} onChange={event => updateDraft({ subject: event.target.value })} placeholder="Any subject" /></label>
                <label>Topic or chapter<input maxLength={200} value={draft.topic} onChange={event => updateDraft({ topic: event.target.value })} placeholder="Optional topic" /></label>
              </div>
              <div className="fc-field-row">
                <label>Difficulty<select value={draft.difficulty} onChange={event => updateDraft({ difficulty: event.target.value })}>{FLASHCARD_DIFFICULTIES.map(item => <option key={item}>{item}</option>)}</select></label>
                <label>Card style<select value={draft.cardStyle} onChange={event => updateDraft({ cardStyle: event.target.value })}>{FLASHCARD_STYLES.map(style => <option value={style.value} key={style.value}>{style.label}</option>)}</select></label>
              </div>
              {(creator === 'ai' || creator === 'documents') && <div className="fc-field-row">
                <label>Grade or level <span>(optional)</span><input maxLength={40} value={draft.grade} onChange={event => updateDraft({ grade: event.target.value })} placeholder="e.g. Grade 10, undergraduate" /></label>
                <label>Board or curriculum <span>(optional)</span><input maxLength={60} value={draft.board} onChange={event => updateDraft({ board: event.target.value })} placeholder="e.g. CBSE, AP, A-levels" /></label>
              </div>}
              {(creator === 'ai' || creator === 'documents') && <div className="fc-field-row">
                <label>Number of cards <span>(1–30)</span><input type="number" min="1" max="30" value={draft.count} onChange={event => updateDraft({ count: event.target.value })} /></label>
                {creator === 'documents' && <label>Pages <span>(optional, when extracted)</span><input value={draft.pageRange} onChange={event => updateDraft({ pageRange: event.target.value })} placeholder="2-5 or 2,4,6" /></label>}
              </div>}
            </div>}

            {creator === 'documents' && (
              <div className="fc-document-source">
                <div
                  className={`fc-dropzone ${dragging ? 'is-dragging' : ''}`}
                  onDragOver={event => { event.preventDefault(); setDragging(true) }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={event => { event.preventDefault(); setDragging(false); uploadFiles(event.dataTransfer.files) }}
                >
                  <Upload size={22} /><strong>Drop study files here</strong><span>or choose files · up to {MAX_FLASHCARD_DOCUMENTS} · 8 MB each for secure AI processing</span>
                  <button type="button" className="fc-button fc-button-secondary" onClick={() => fileInputRef.current?.click()}><Upload size={15} /> Browse files</button>
                  <input ref={fileInputRef} type="file" accept={ACCEPTED_STUDY_DOCUMENTS} multiple hidden onChange={event => { uploadFiles(event.target.files); event.target.value = '' }} />
                </div>
                <div className="fc-document-picker">
                  <div className="fc-doc-heading"><strong>Choose from My Documents</strong><button type="button" onClick={loadDocuments} disabled={documentsLoading}>{documentsLoading ? <LoaderCircle size={14} className="fc-spin" /> : 'Refresh'}</button></div>
                  <label className="fc-search fc-document-search"><Search size={14} /><input value={documentSearch} onChange={event => setDocumentSearch(event.target.value)} placeholder="Find a document" /></label>
                  {documentsLoading ? <p className="fc-helper-message" role="status">Loading your private documents…</p> : documentsError ? <p className="fc-inline-error" role="alert"><AlertCircle size={14} />{documentsError}</p> : filteredDocuments.length ? (
                    <div className="fc-document-list">
                      {filteredDocuments.map(document => <label className="fc-document-option" key={document.id}>
                        <input type="checkbox" checked={draft.sourceDocumentIds.includes(document.id)} onChange={() => toggleDocument(document)} />
                        <FileText size={16} /><span><strong>{document.name}</strong><small>{formatSize(document.size_bytes)} · {formatDate(document.created_at)}</small></span>
                      </label>)}
                    </div>
                  ) : <p className="fc-helper-message">No documents found. Upload a file above or add one on My Documents.</p>}
                </div>
                {uploadRows.length > 0 && <div className="fc-upload-list">{uploadRows.map(row => <div className={`fc-upload-row ${row.status}`} key={row.key}>
                  <FileText size={15} /><span><strong>{row.name}</strong><small>{row.message}</small>{row.status === 'uploading' && <i><b style={{ width: `${row.progress}%` }} /></i>}</span>
                  <span>{row.status === 'uploading' ? `${row.progress}%` : row.status === 'error' ? <AlertCircle size={15} /> : <CheckCircle2 size={15} />}</span>
                </div>)}</div>}
              </div>
            )}

            {creator === 'ai' && !draft.cards.length && <div className="fc-generation-note"><Sparkles size={17} /><span>Enter any subject and topic. Generated cards are validated and shown here for editing before they are saved.</span></div>}
            {(creator === 'ai' || creator === 'documents') && (
              <button type="button" className="fc-button fc-button-primary fc-generate-button" disabled={busy || regenerating !== null} onClick={() => generateCards()}>
                {busy ? <><LoaderCircle size={16} className="fc-spin" /> {creator === 'documents' ? 'Processing & generating…' : 'Generating…'}</> : <><Sparkles size={16} /> {draft.cards.length ? 'Regenerate all cards' : 'Generate preview'}</>}
              </button>
            )}

            {draft.cards.length > 0 && (
              <div className="fc-preview-section">
                <div className="fc-preview-heading"><div><strong>Preview and edit</strong><small>{draft.cards.length} cards · Answers are shown only in this editor and when you flip each study card.</small></div><button type="button" className="fc-button fc-button-secondary" disabled={draft.cards.length >= MAX_FLASHCARDS_PER_DECK} onClick={() => updateDraft({ cards: [...draft.cards, makeCard()] })}><Plus size={15} /> Add card</button></div>
                <div className="fc-editor-cards">{draft.cards.map((card, index) => (
                  <article className="fc-editor-card" key={card.id || index}>
                    <div className="fc-editor-card-heading"><strong>Card {index + 1}</strong>{card.sourceReference && <small>{card.sourceReference}</small>}<div>
                      {(creator === 'ai' || creator === 'documents') && <button type="button" className="fc-text-action" disabled={regenerating !== null || busy} onClick={() => generateCards(index)}>{regenerating === index ? <LoaderCircle size={14} className="fc-spin" /> : <RotateCcw size={14} />} Regenerate</button>}
                      <button type="button" className="fc-icon-button fc-danger-icon" aria-label={`Remove card ${index + 1}`} onClick={() => removeDraftCard(index)}><Trash2 size={15} /></button>
                    </div></div>
                    <label>Front<textarea maxLength={2000} value={card.front} onChange={event => updateCard(index, { front: event.target.value })} placeholder="Question or concept" rows="2" /></label>
                    <label>Back<textarea maxLength={4000} value={card.back} onChange={event => updateCard(index, { back: event.target.value })} placeholder="Answer or explanation" rows="3" /></label>
                  </article>
                ))}</div>
              </div>
            )}

            {generationError && <p className="fc-inline-error" role="alert"><AlertCircle size={15} />{generationError}</p>}
            {saveError && <p className="fc-inline-error" role="alert"><AlertCircle size={15} />{saveError}</p>}
            {creator === 'rename' && <label className="fc-rename-input">Deck title<input maxLength={120} value={draft.title} onChange={event => updateDraft({ title: event.target.value })} /></label>}
            <footer className="fc-creator-footer">
              <button type="button" className="fc-button fc-button-quiet" onClick={closeCreator} disabled={busy}>Cancel</button>
              <button type="button" className="fc-button fc-button-secondary" onClick={() => saveDraft(false)} disabled={busy || !draft.cards.length}>
                {busy ? <LoaderCircle size={16} className="fc-spin" /> : <Check size={16} />} {creator === 'rename' ? 'Save name' : draft.id ? 'Save changes' : 'Save deck'}
              </button>
              {creator !== 'rename' && <button type="button" className="fc-button fc-button-primary" onClick={() => saveDraft(true)} disabled={busy || !draft.cards.length}><BookOpen size={16} /> Save &amp; study</button>}
            </footer>
          </section>
        </div>
      )}

      {studySession && <FlashcardStudy
        session={studySession}
        onClose={() => setStudySession(null)}
        onReview={answerFlashcard}
        onRestart={cards => setStudySession(current => ({ ...current, cards }))}
        onStudyDifficult={cards => cards.length && setStudySession(current => ({ ...current, cards }))}
        onAssist={changeAssistantCard}
      />}
      {toast && <div className="fc-toast" role="status">{toast}</div>}
    </section>
  )
}
