import { supabase } from '../auth/supabase'
import { STUDY_DOCUMENT_COLUMNS } from './studyDocuments'

export const MAX_FLASHCARDS_PER_DECK = 200
export const MAX_FLASHCARD_DOCUMENTS = 3
export const FLASHCARD_DIFFICULTIES = ['Easy', 'Medium', 'Hard', 'Mixed']
export const FLASHCARD_STYLES = [
  { value: 'question_answer', label: 'Question and Answer' },
  { value: 'definition', label: 'Definition' },
  { value: 'formula_application', label: 'Formula and Application' },
  { value: 'concept_example', label: 'Concept and Example' },
  { value: 'mixed', label: 'Mixed' },
]

const isRecord = value => Boolean(value && typeof value === 'object' && !Array.isArray(value))

export function validateFlashcards(value, expectedCount) {
  if (!Array.isArray(value) || value.length !== expectedCount) {
    throw new Error('The AI returned an unexpected number of flashcards. Please try again.')
  }

  return value.map((card, index) => {
    if (!isRecord(card)) throw new Error(`Flashcard ${index + 1} was not valid.`)
    const front = typeof card.front === 'string' ? card.front.trim() : ''
    const back = typeof card.back === 'string' ? card.back.trim() : ''
    if (!front || front.length > 2000 || !back || back.length > 4000) {
      throw new Error(`Flashcard ${index + 1} was incomplete or too long. Please regenerate it.`)
    }
    return { id: `draft-${globalThis.crypto.randomUUID()}`, front, back, sourceReference: '' }
  })
}

async function readFunctionError(error, data, fallback) {
  if (typeof data?.error === 'string') return data.error
  if (error?.context && typeof error.context.clone === 'function') {
    try {
      const body = await error.context.clone().json()
      if (typeof body?.error === 'string') return body.error
    } catch (parseError) {
      if (!(parseError instanceof SyntaxError)) return fallback
    }
  }
  return error?.message || fallback
}

export async function invokeFlashcardsAI(body) {
  if (!supabase) throw new Error('Supabase is not configured.')
  const { data, error } = await supabase.functions.invoke('ai-chat', { body })
  if (error) throw new Error(await readFunctionError(error, data, 'The secure StudyMate AI service is unavailable.'))
  if (typeof data?.error === 'string') throw new Error(data.error)
  return data
}

export async function getFlashcardLibrary(userId) {
  if (!supabase) throw new Error('Supabase is not configured.')
  if (!userId) throw new Error('Sign in to load your flashcards.')

  const [deckResult, cardResult, reviewResult] = await Promise.all([
    supabase.from('flashcard_decks').select('*').eq('user_id', userId).order('updated_at', { ascending: false }).limit(5000),
    supabase.from('flashcards').select('*').eq('user_id', userId).order('position').limit(10000),
    supabase.from('flashcard_reviews').select('*').eq('user_id', userId).order('reviewed_at', { ascending: false }).limit(20000),
  ])
  for (const result of [deckResult, cardResult, reviewResult]) {
    if (result.error) {
      if (result.error.code === '42P01' || result.error.code === 'PGRST205') {
        throw new Error('Flashcards storage is not set up yet. Run the provided Flashcards database migration in Supabase.')
      }
      throw new Error(`Could not load your flashcards: ${result.error.message}`)
    }
  }

  const latestReviewByCard = new Map()
  for (const review of reviewResult.data || []) {
    if (!latestReviewByCard.has(review.flashcard_id)) latestReviewByCard.set(review.flashcard_id, review)
  }
  const cardsByDeck = new Map()
  for (const card of cardResult.data || []) {
    const latestReview = latestReviewByCard.get(card.id) || null
    const decoratedCard = { ...card, latestReview }
    const cards = cardsByDeck.get(card.deck_id) || []
    cards.push(decoratedCard)
    cardsByDeck.set(card.deck_id, cards)
  }
  const decks = (deckResult.data || []).map(deck => ({
    ...deck,
    cards: cardsByDeck.get(deck.id) || [],
  }))

  const now = Date.now()
  const allCards = decks.flatMap(deck => deck.cards)
  return {
    decks,
    stats: {
      totalCards: allCards.length,
      totalDecks: decks.length,
      mastered: allCards.filter(card => card.latestReview?.response === 'know_it').length,
      due: allCards.filter(card => (
        !card.latestReview || new Date(card.latestReview.next_review_at).getTime() <= now
      )).length,
    },
  }
}

export async function getOwnedStudyDocuments(userId) {
  if (!supabase) throw new Error('Supabase is not configured.')
  const { data, error } = await supabase
    .from('documents')
    .select(STUDY_DOCUMENT_COLUMNS)
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(500)
  if (error) throw new Error(`Could not load My Documents: ${error.message}`)
  return data || []
}

export async function saveFlashcardDeck(userId, draft) {
  if (!supabase) throw new Error('Supabase is not configured.')
  if (!userId) throw new Error('Sign in to save this deck.')
  const cards = Array.isArray(draft.cards) ? draft.cards : []
  if (cards.length < 1 || cards.length > MAX_FLASHCARDS_PER_DECK) {
    throw new Error(`A deck must contain between 1 and ${MAX_FLASHCARDS_PER_DECK} cards.`)
  }
  if (cards.some(card => !card.front?.trim() || !card.back?.trim())) {
    throw new Error('Every flashcard needs both a front and a back.')
  }

  const { data, error } = await supabase.rpc('save_flashcard_deck', {
    p_deck_id: draft.id || null,
    p_title: draft.title.trim(),
    p_subject: draft.subject?.trim() || '',
    p_topic: draft.topic?.trim() || '',
    p_difficulty: draft.difficulty || 'Mixed',
    p_card_style: draft.cardStyle || 'question_answer',
    p_source_document_ids: [...new Set(draft.sourceDocumentIds || [])],
    p_cards: cards.map(card => ({
      ...(card.id && !card.id.startsWith('draft-') ? { id: card.id } : {}),
      front: card.front.trim(),
      back: card.back.trim(),
      sourceReference: card.sourceReference || '',
    })),
  })
  if (error) throw new Error(`Could not save your deck: ${error.message}`)
  return Array.isArray(data) ? data[0] : data
}

export async function deleteFlashcardDeck(userId, deckId) {
  if (!supabase) throw new Error('Supabase is not configured.')
  const { error } = await supabase.from('flashcard_decks').delete().eq('id', deckId).eq('user_id', userId)
  if (error) throw new Error(`Could not delete this deck: ${error.message}`)
}

export async function recordFlashcardReview(flashcardId, response) {
  if (!supabase) throw new Error('Supabase is not configured.')
  const { data, error } = await supabase.rpc('record_flashcard_review', {
    p_flashcard_id: flashcardId,
    p_response: response,
  })
  if (error) throw new Error(`Could not save your review: ${error.message}`)
  return data
}
