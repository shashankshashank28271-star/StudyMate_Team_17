export const SPIN_CATEGORIES = [
  { id: 'mathematics', label: 'Mathematics Challenge' },
  { id: 'science', label: 'Science Question' },
  { id: 'quick_revision', label: 'Quick Revision' },
  { id: 'explain_concept', label: 'Explain a Concept' },
  { id: 'solve_problem', label: 'Solve a Problem' },
  { id: 'memory_challenge', label: 'Memory Challenge' },
  { id: 'flashcard_round', label: 'Flashcard Round' },
  { id: 'ai_study_challenge', label: 'AI Study Challenge' },
]

export const POINTS_BY_DIFFICULTY = {
  Easy: 10,
  Medium: 15,
  Hard: 20,
}

export const LOCAL_SPIN_HISTORY_LIMIT = 500
const localHistoryKey = userId => `studymate-spin-history-${userId}`
const historyStatuses = new Set(['started', 'completed', 'timed_out', 'abandoned', 'unavailable', 'error'])

function isValidLocalSession(session, userId) {
  return session
    && typeof session === 'object'
    && session.user_id === userId
    && typeof session.id === 'string'
    && SPIN_CATEGORIES.some(category => category.id === session.category)
    && typeof session.subject === 'string'
    && typeof session.grade === 'string'
    && ['Easy', 'Medium', 'Hard', 'Mixed'].includes(session.difficulty)
    && Number.isInteger(session.question_count)
    && Number.isInteger(session.questions_attempted)
    && Number.isInteger(session.correct_answers)
    && Number.isInteger(session.score)
    && Number.isInteger(session.daily_bonus_points)
    && Number.isInteger(session.duration_seconds)
    && typeof session.challenge_title === 'string'
    && typeof session.challenge_prompt === 'string'
    && historyStatuses.has(session.status)
    && typeof session.created_at === 'string'
}

export function readLocalSpinHistory(userId) {
  if (!userId) return { sessions: [], error: new Error('A signed-in user is required for local study history.') }
  try {
    const raw = window.localStorage.getItem(localHistoryKey(userId))
    if (!raw) return { sessions: [], error: null }
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed) || parsed.some(session => !isValidLocalSession(session, userId))) {
      throw new Error('Saved Spin & Study history has an invalid format.')
    }
    return { sessions: parsed.slice(0, LOCAL_SPIN_HISTORY_LIMIT), error: null }
  } catch (error) {
    return {
      sessions: [],
      error: error instanceof Error ? error : new Error('Unable to read saved Spin & Study history.'),
    }
  }
}

export function writeLocalSpinHistory(userId, sessions) {
  if (!userId) return new Error('A signed-in user is required for local study history.')
  try {
    window.localStorage.setItem(localHistoryKey(userId), JSON.stringify(sessions.slice(0, LOCAL_SPIN_HISTORY_LIMIT)))
    return null
  } catch (error) {
    return error instanceof Error ? error : new Error('Unable to save Spin & Study history in this browser.')
  }
}

export function getSecureRandomIndex(length, cryptoProvider = globalThis.crypto) {
  if (!Number.isInteger(length) || length < 1 || length > 0x100000000) {
    throw new RangeError('Random selection requires a positive, supported number of choices.')
  }
  if (!cryptoProvider || typeof cryptoProvider.getRandomValues !== 'function') {
    throw new Error('Secure random selection is not available in this browser.')
  }

  const range = 0x100000000
  const limit = Math.floor(range / length) * length
  const value = new Uint32Array(1)
  do {
    cryptoProvider.getRandomValues(value)
  } while (value[0] >= limit)
  return value[0] % length
}

export function getWheelRotationTarget(currentRotation, selectedIndex, segmentCount = SPIN_CATEGORIES.length, turns = 5) {
  if (!Number.isFinite(currentRotation) || !Number.isInteger(selectedIndex) || !Number.isInteger(segmentCount)
    || segmentCount < 1 || selectedIndex < 0 || selectedIndex >= segmentCount
    || !Number.isInteger(turns) || turns < 0) {
    throw new RangeError('Wheel rotation requires a valid segment and rotation.')
  }

  const segmentSize = 360 / segmentCount
  const currentAngle = ((currentRotation % 360) + 360) % 360
  const targetAngle = ((360 - ((selectedIndex + 0.5) * segmentSize)) % 360 + 360) % 360
  const adjustment = (targetAngle - currentAngle + 360) % 360
  return currentRotation + (turns * 360) + adjustment
}

export function getSegmentAtPointer(rotation, segmentCount = SPIN_CATEGORIES.length) {
  const segmentSize = 360 / segmentCount
  const angle = ((-rotation % 360) + 360) % 360
  return Math.floor(angle / segmentSize) % segmentCount
}

export function getChallengePoints(results) {
  return results.reduce((total, result) => (
    total + (result.isCorrect ? (POINTS_BY_DIFFICULTY[result.difficulty] || POINTS_BY_DIFFICULTY.Medium) : 0)
  ), 0)
}

export function getLocalDateKey(date = new Date()) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function formatDuration(seconds) {
  const safeSeconds = Math.max(0, Math.floor(Number(seconds) || 0))
  const minutes = Math.floor(safeSeconds / 60)
  const remaining = safeSeconds % 60
  return minutes ? `${minutes}m ${String(remaining).padStart(2, '0')}s` : `${remaining}s`
}
