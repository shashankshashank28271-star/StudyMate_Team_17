import { supabase } from '../auth/supabase'

export const MISTAKE_CATEGORIES = [
  { value: 'concept', label: 'Concept not understood' },
  { value: 'calculation', label: 'Calculation error' },
  { value: 'formula', label: 'Formula forgotten' },
  { value: 'misread', label: 'Misread the question' },
  { value: 'careless', label: 'Careless mistake' },
  { value: 'wrong_method', label: 'Wrong method' },
  { value: 'other', label: 'Other' },
]

export const MISTAKE_STATUSES = [
  { value: 'new', label: 'New' },
  { value: 'needs_review', label: 'Needs review' },
  { value: 'practising', label: 'Practising' },
  { value: 'improving', label: 'Improving' },
  { value: 'mastered', label: 'Mastered' },
]

const STORAGE_VERSION = 1
const LOCAL_LIMIT = 2000
const ATTEMPT_LIMIT = 8000
const storageKey = userId => `studymate-mistake-book-v${STORAGE_VERSION}:${userId}`

export function createMistakeBookId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, token => {
    const random = Math.floor(Math.random() * 16)
    return (token === 'x' ? random : (random & 0x3) | 0x8).toString(16)
  })
}

export function createEmptyMistakeBookData() {
  return { items: [], attempts: [], pendingDeletes: [] }
}

export function readMistakeBookLocalData(userId) {
  if (!userId) throw new Error('Sign in before opening your Mistake Book.')
  const raw = window.localStorage.getItem(storageKey(userId))
  if (!raw) return createEmptyMistakeBookData()
  let saved
  try {
    saved = JSON.parse(raw)
  } catch {
    throw new Error('Your saved Mistake Book data is unreadable in this browser.')
  }
  if (saved?.version !== STORAGE_VERSION || !saved.data || typeof saved.data !== 'object') {
    throw new Error('Your saved Mistake Book data has an unsupported format.')
  }
  return {
    ...createEmptyMistakeBookData(),
    ...saved.data,
    items: Array.isArray(saved.data.items) ? saved.data.items : [],
    attempts: Array.isArray(saved.data.attempts) ? saved.data.attempts : [],
    pendingDeletes: Array.isArray(saved.data.pendingDeletes) ? saved.data.pendingDeletes : [],
  }
}

export function saveMistakeBookLocalData(userId, data) {
  if (!userId) throw new Error('Sign in before saving your Mistake Book.')
  const items = [...(data.items || [])]
    .sort((left, right) => String(right.updatedAt || '').localeCompare(String(left.updatedAt || '')))
    .slice(0, LOCAL_LIMIT)
  const itemIds = new Set(items.map(item => item.id))
  const attempts = [...(data.attempts || [])]
    .filter(attempt => itemIds.has(attempt.mistakeId))
    .sort((left, right) => String(right.createdAt || '').localeCompare(String(left.createdAt || '')))
    .slice(0, ATTEMPT_LIMIT)
  window.localStorage.setItem(storageKey(userId), JSON.stringify({
    version: STORAGE_VERSION,
    data: { ...data, items, attempts },
  }))
}

function itemFromRow(row) {
  return {
    id: row.id,
    userId: row.user_id,
    sourceActivity: row.source_activity,
    sourceSessionId: row.source_session_id || '',
    sourceQuestionId: row.source_question_id || '',
    sourceDetails: row.source_details || {},
    subject: row.subject || '',
    topic: row.topic || '',
    question: row.question,
    questionType: row.question_type || 'short_answer',
    questionData: row.question_data || {},
    incorrectAnswer: row.incorrect_answer,
    correctAnswer: row.correct_answer,
    explanation: row.explanation || '',
    difficulty: row.difficulty || 'Medium',
    mistakeCategory: row.mistake_category || '',
    notes: row.notes || '',
    reviewStatus: row.review_status || 'needs_review',
    attemptCount: Number(row.attempt_count || 0),
    correctAttemptStreak: Number(row.correct_attempt_streak || 0),
    firstRecordedAt: row.first_recorded_at,
    lastAttemptedAt: row.last_attempted_at,
    masteredAt: row.mastered_at || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function itemToRow(userId, item) {
  return {
    id: item.id,
    user_id: userId,
    source_activity: item.sourceActivity || 'manual',
    source_session_id: item.sourceSessionId || null,
    source_question_id: item.sourceQuestionId || null,
    source_details: item.sourceDetails || {},
    subject: item.subject || '',
    topic: item.topic || '',
    question: item.question,
    question_type: item.questionType || 'short_answer',
    question_data: item.questionData || {},
    incorrect_answer: item.incorrectAnswer,
    correct_answer: item.correctAnswer,
    explanation: item.explanation || '',
    difficulty: item.difficulty || 'Medium',
    mistake_category: item.mistakeCategory || '',
    notes: item.notes || '',
    review_status: item.reviewStatus || 'needs_review',
    attempt_count: item.attemptCount || 0,
    correct_attempt_streak: item.correctAttemptStreak || 0,
    first_recorded_at: item.firstRecordedAt,
    last_attempted_at: item.lastAttemptedAt,
    mastered_at: item.masteredAt || null,
    created_at: item.createdAt,
    updated_at: item.updatedAt,
  }
}

function attemptFromRow(row) {
  return {
    id: row.id,
    userId: row.user_id,
    mistakeId: row.mistake_id,
    submittedAnswer: row.submitted_answer,
    isCorrect: Boolean(row.is_correct),
    attemptType: row.attempt_type,
    feedback: row.feedback || '',
    questionSnapshot: row.question_snapshot || {},
    createdAt: row.created_at,
  }
}

function attemptToRow(userId, attempt) {
  return {
    id: attempt.id,
    user_id: userId,
    mistake_id: attempt.mistakeId,
    submitted_answer: attempt.submittedAnswer,
    is_correct: attempt.isCorrect,
    attempt_type: attempt.attemptType,
    feedback: attempt.feedback || '',
    question_snapshot: attempt.questionSnapshot || {},
    created_at: attempt.createdAt,
  }
}

function sourceKey(item) {
  return item.sourceSessionId && item.sourceQuestionId
    ? `${item.sourceActivity}:${item.sourceSessionId}:${item.sourceQuestionId}`
    : ''
}

function mergeItems(localItems, remoteItems) {
  const merged = new Map()
  const bySource = new Map()
  const idMap = new Map()
  for (const item of remoteItems) {
    merged.set(item.id, item)
    if (sourceKey(item)) bySource.set(sourceKey(item), item)
  }
  for (const local of localItems) {
    const existing = merged.get(local.id) || (sourceKey(local) ? bySource.get(sourceKey(local)) : null)
    const item = existing
      ? {
          ...(Date.parse(local.updatedAt || '') > Date.parse(existing.updatedAt || '') ? local : existing),
          id: existing.id,
        }
      : local
    merged.set(item.id, item)
    if (sourceKey(item)) bySource.set(sourceKey(item), item)
    idMap.set(local.id, item.id)
  }
  return { items: [...merged.values()], idMap }
}

function mergeAttempts(localAttempts, remoteAttempts, itemIdMap) {
  const merged = new Map(remoteAttempts.map(attempt => [attempt.id, attempt]))
  for (const local of localAttempts) {
    const attempt = { ...local, mistakeId: itemIdMap.get(local.mistakeId) || local.mistakeId }
    if (!merged.has(attempt.id)) merged.set(attempt.id, attempt)
  }
  return [...merged.values()]
}

function applyAttempt(data, item, attempt) {
  const current = data.items.find(existing => existing.id === item.id)
    || data.items.find(existing => sourceKey(item) && sourceKey(existing) === sourceKey(item))
  const savedItem = current || item
  const duplicateAttempt = data.attempts.some(existing => existing.id === attempt.id)
  if (duplicateAttempt) return { ...data, items: current ? data.items : [savedItem, ...data.items] }
  const nextStatus = attempt.attemptType === 'original'
    ? savedItem.attemptCount > 0 ? 'practising' : 'needs_review'
    : attempt.isCorrect
      ? savedItem.reviewStatus === 'mastered' ? 'mastered' : 'improving'
      : 'practising'
  const updatedItem = {
    ...savedItem,
    attemptCount: savedItem.attemptCount + 1,
    correctAttemptStreak: attempt.attemptType === 'retry'
      ? attempt.isCorrect ? savedItem.correctAttemptStreak + 1 : 0
      : savedItem.correctAttemptStreak,
    reviewStatus: nextStatus,
    masteredAt: nextStatus === 'mastered' ? savedItem.masteredAt : '',
    lastAttemptedAt: attempt.createdAt,
    updatedAt: attempt.createdAt,
  }
  return {
    ...data,
    items: [updatedItem, ...data.items.filter(existing => existing.id !== savedItem.id)],
    attempts: [attempt, ...data.attempts],
  }
}

export async function recordMistakeBookEvent(userId, mistakeInput, attemptInput) {
  if (!userId) throw new Error('Sign in before saving a mistake.')
  const now = new Date().toISOString()
  const local = readMistakeBookLocalData(userId)
  const sourceActivity = mistakeInput.sourceActivity || 'manual'
  const matching = local.items.find(item => item.id === mistakeInput.id)
    || local.items.find(item => item.sourceActivity === sourceActivity
      && item.sourceSessionId === (mistakeInput.sourceSessionId || '')
      && item.sourceQuestionId === (mistakeInput.sourceQuestionId || '')
      && item.sourceSessionId)
  const item = {
    id: matching?.id || mistakeInput.id || createMistakeBookId(),
    userId,
    sourceActivity,
    sourceSessionId: mistakeInput.sourceSessionId || '',
    sourceQuestionId: mistakeInput.sourceQuestionId || '',
    sourceDetails: mistakeInput.sourceDetails || {},
    subject: mistakeInput.subject || '',
    topic: mistakeInput.topic || '',
    question: mistakeInput.question,
    questionType: mistakeInput.questionType || 'short_answer',
    questionData: mistakeInput.questionData || {},
    incorrectAnswer: matching?.incorrectAnswer || mistakeInput.incorrectAnswer,
    correctAnswer: mistakeInput.correctAnswer,
    explanation: mistakeInput.explanation || '',
    difficulty: mistakeInput.difficulty || 'Medium',
    mistakeCategory: mistakeInput.mistakeCategory || matching?.mistakeCategory || '',
    notes: mistakeInput.notes || matching?.notes || '',
    reviewStatus: matching?.reviewStatus || mistakeInput.reviewStatus || 'needs_review',
    attemptCount: matching?.attemptCount || 0,
    correctAttemptStreak: matching?.correctAttemptStreak || 0,
    firstRecordedAt: matching?.firstRecordedAt || mistakeInput.firstRecordedAt || now,
    lastAttemptedAt: now,
    masteredAt: matching?.masteredAt || '',
    createdAt: matching?.createdAt || now,
    updatedAt: now,
  }
  const attempt = {
    id: attemptInput.id || createMistakeBookId(),
    userId,
    mistakeId: item.id,
    submittedAnswer: attemptInput.submittedAnswer,
    isCorrect: Boolean(attemptInput.isCorrect),
    attemptType: attemptInput.attemptType || 'original',
    feedback: attemptInput.feedback || '',
    questionSnapshot: attemptInput.questionSnapshot || {},
    createdAt: attemptInput.createdAt || now,
  }
  if (!item.question?.trim() || !item.incorrectAnswer?.trim() || !item.correctAnswer?.trim() || !attempt.submittedAnswer?.trim()) {
    throw new Error('The question and both answers are required to record a mistake.')
  }

  const saved = applyAttempt(local, item, attempt)
  saveMistakeBookLocalData(userId, saved)
  if (!supabase) return { data: saved.items[0], error: null, localOnly: true }

  const { data: response, error } = await supabase.rpc('record_mistake_book_event', {
    p_user_id: userId,
    p_mistake: item,
    p_attempt: attempt,
  })
  if (error) return { data: saved.items[0], error, localOnly: true }
  const remoteItem = response?.item ? itemFromRow(response.item) : null
  const remoteAttempt = response?.attempt ? attemptFromRow(response.attempt) : null
  if (remoteItem) {
    const latest = readMistakeBookLocalData(userId)
    const matchingSource = sourceKey(remoteItem)
    const synced = {
      ...latest,
      items: [remoteItem, ...latest.items.filter(existing => (
        existing.id !== remoteItem.id && (!matchingSource || sourceKey(existing) !== matchingSource)
      ))],
      attempts: remoteAttempt
        ? [remoteAttempt, ...latest.attempts.filter(existing => existing.id !== remoteAttempt.id)]
        : latest.attempts.map(existing => existing.mistakeId === item.id ? { ...existing, mistakeId: remoteItem.id } : existing),
    }
    saveMistakeBookLocalData(userId, synced)
    return { data: remoteItem, error: null, localOnly: false }
  }
  return { data: saved.items[0], error: null, localOnly: false }
}

export async function loadMistakeBookData(userId) {
  let local = readMistakeBookLocalData(userId)
  if (!supabase) return { data: local, error: new Error('Supabase is not configured; Mistake Book changes are saved in this browser.') }
  if (local.pendingDeletes.length) {
    const { error: deleteError } = await supabase.from('mistake_book_items')
      .delete()
      .eq('user_id', userId)
      .in('id', local.pendingDeletes)
    if (!deleteError) {
      local = { ...local, pendingDeletes: [] }
      saveMistakeBookLocalData(userId, local)
    } else {
      return { data: local, error: deleteError }
    }
  }
  const [itemResult, attemptResult] = await Promise.all([
    supabase.from('mistake_book_items').select('*').eq('user_id', userId).order('last_attempted_at', { ascending: false }).limit(LOCAL_LIMIT),
    supabase.from('mistake_book_attempts').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(ATTEMPT_LIMIT),
  ])
  if (itemResult.error || attemptResult.error) {
    return { data: local, error: itemResult.error || attemptResult.error }
  }
  const remoteItems = (itemResult.data || []).map(itemFromRow)
  const remoteAttempts = (attemptResult.data || []).map(attemptFromRow)
  const mergedItems = mergeItems(local.items, remoteItems)
  const attempts = mergeAttempts(local.attempts, remoteAttempts, mergedItems.idMap)
  const data = { ...local, items: mergedItems.items, attempts }
  try {
    saveMistakeBookLocalData(userId, data)
  } catch (error) {
    return { data, error: error instanceof Error ? error : new Error('Mistake Book data could not be cached.') }
  }

  const remoteIds = new Set(remoteItems.map(item => item.id))
  const toSync = mergedItems.items.filter(item => !remoteIds.has(item.id)
    || Date.parse(item.updatedAt || '') > Date.parse(remoteItems.find(remote => remote.id === item.id)?.updatedAt || ''))
  if (toSync.length) {
    const itemSync = await supabase.from('mistake_book_items').upsert(toSync.map(item => itemToRow(userId, item)), { onConflict: 'id' })
    if (itemSync.error) return { data, error: itemSync.error }
  }
  const remoteAttemptIds = new Set(remoteAttempts.map(attempt => attempt.id))
  const toSyncAttempts = attempts.filter(attempt => !remoteAttemptIds.has(attempt.id))
  if (toSyncAttempts.length) {
    const attemptSync = await supabase.from('mistake_book_attempts').upsert(
      toSyncAttempts.map(attempt => attemptToRow(userId, attempt)),
      { onConflict: 'id' },
    )
    if (attemptSync.error) return { data, error: attemptSync.error }
  }
  return { data, error: null }
}

export async function updateMistakeBookItem(userId, itemId, updates) {
  const data = readMistakeBookLocalData(userId)
  const existing = data.items.find(item => item.id === itemId)
  if (!existing) throw new Error('This mistake is no longer in your Mistake Book.')
  const updated = { ...existing, ...updates, id: itemId, userId, updatedAt: new Date().toISOString() }
  const next = { ...data, items: data.items.map(item => item.id === itemId ? updated : item) }
  saveMistakeBookLocalData(userId, next)
  if (!supabase) return { data: updated, error: null, localOnly: true }
  const { data: row, error } = await supabase.from('mistake_book_items')
    .upsert(itemToRow(userId, updated), { onConflict: 'id' })
    .select('*')
    .single()
  return { data: row ? itemFromRow(row) : updated, error, localOnly: Boolean(error) }
}

export async function markMistakeBookItemMastered(userId, itemId) {
  const data = readMistakeBookLocalData(userId)
  const existing = data.items.find(item => item.id === itemId)
  if (!existing) throw new Error('This mistake is no longer in your Mistake Book.')
  if (existing.correctAttemptStreak < 2) {
    throw new Error('Answer the original question correctly twice in a row before marking it mastered.')
  }
  const updated = { ...existing, reviewStatus: 'mastered', masteredAt: new Date().toISOString(), updatedAt: new Date().toISOString() }
  saveMistakeBookLocalData(userId, { ...data, items: data.items.map(item => item.id === itemId ? updated : item) })
  if (!supabase) return { data: updated, error: null, localOnly: true }
  const { data: row, error } = await supabase.rpc('mark_mistake_book_mastered', {
    p_user_id: userId,
    p_mistake_id: itemId,
  })
  return { data: row ? itemFromRow(row) : updated, error, localOnly: Boolean(error) }
}

export async function deleteMistakeBookItem(userId, itemId) {
  const data = readMistakeBookLocalData(userId)
  const next = {
    ...data,
    items: data.items.filter(item => item.id !== itemId),
    attempts: data.attempts.filter(attempt => attempt.mistakeId !== itemId),
    pendingDeletes: [...new Set([...(data.pendingDeletes || []), itemId])],
  }
  saveMistakeBookLocalData(userId, next)
  if (!supabase) return { error: null, localOnly: true }
  const { error } = await supabase.from('mistake_book_items').delete().eq('id', itemId).eq('user_id', userId)
  if (!error) {
    const latest = readMistakeBookLocalData(userId)
    saveMistakeBookLocalData(userId, { ...latest, pendingDeletes: latest.pendingDeletes.filter(id => id !== itemId) })
  }
  return { error, localOnly: Boolean(error) }
}

export async function setMistakeBookReviewLater(userId, itemId) {
  return updateMistakeBookItem(userId, itemId, { reviewStatus: 'needs_review', masteredAt: '' })
}

export function getMistakeAttempts(data, itemId) {
  return (data.attempts || [])
    .filter(attempt => attempt.mistakeId === itemId)
    .sort((left, right) => String(left.createdAt || '').localeCompare(String(right.createdAt || '')))
}
