export const DAILY_QUESTION_SUBJECTS = [
  'Mathematics',
  'Physics',
  'Chemistry',
  'Biology',
  'English',
  'Computer Science',
  'General Knowledge',
]

export const DAILY_QUESTION_DIFFICULTIES = ['Easy', 'Medium', 'Hard']

export const DAILY_QUESTION_POINTS = {
  Easy: 10,
  Medium: 15,
  Hard: 20,
}

const LOCAL_PROGRESS_VERSION = 1
const LOCAL_PROGRESS_LIMIT = 3000

export function getLocalDateKey(date = new Date()) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function getDateKeyForTimeZone(timeZone, date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date)
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]))
  if (!values.year || !values.month || !values.day) throw new Error('Could not determine today’s date for this time zone.')
  return `${values.year}-${values.month}-${values.day}`
}

function questionCacheKey(userId, date, subject, difficulty) {
  return `studymate-qotd-question-v1:${userId}:${date}:${encodeURIComponent(subject)}:${difficulty}`
}

function progressStorageKey(userId) {
  return `studymate-qotd-progress-v${LOCAL_PROGRESS_VERSION}:${userId}`
}

export function readCachedDailyQuestion(userId, date, subject, difficulty, grade = '') {
  if (!userId) return null
  const key = questionCacheKey(userId, date, subject, difficulty)
  const raw = window.localStorage.getItem(key)
  if (!raw) return null
  let entry
  try {
    entry = JSON.parse(raw)
  } catch {
    throw new Error('The saved daily question cache is unreadable. Clear this browser’s StudyMate site data and retry.')
  }
  if (!entry || entry.date !== date || entry.subject !== subject || entry.difficulty !== difficulty) {
    throw new Error('The saved daily question cache has an invalid format.')
  }
  if (grade && (entry.grade || '') !== grade) return null
  return validateDailyQuestion(entry.question)
}

export function saveCachedDailyQuestion(userId, question) {
  if (!userId) throw new Error('Sign in before saving a daily question locally.')
  const validatedQuestion = validateDailyQuestion(question)
  const key = questionCacheKey(
    userId,
    validatedQuestion.date,
    validatedQuestion.subject,
    validatedQuestion.difficulty,
  )
  window.localStorage.setItem(key, JSON.stringify({
    date: validatedQuestion.date,
    subject: validatedQuestion.subject,
    difficulty: validatedQuestion.difficulty,
    grade: validatedQuestion.grade || '',
    question: validatedQuestion,
  }))
  const userPrefix = `studymate-qotd-question-v1:${userId}:`
  for (let index = window.localStorage.length - 1; index >= 0; index -= 1) {
    const storedKey = window.localStorage.key(index)
    if (storedKey?.startsWith(userPrefix) && storedKey.slice(userPrefix.length, userPrefix.length + 10) !== validatedQuestion.date) {
      window.localStorage.removeItem(storedKey)
    }
  }
}

function readLocalQuestionAttempts(userId) {
  if (!userId) return []
  const raw = window.localStorage.getItem(progressStorageKey(userId))
  if (!raw) return []
  let stored
  try {
    stored = JSON.parse(raw)
  } catch {
    throw new Error('Saved Question of the Day progress is unreadable in this browser.')
  }
  if (stored?.version !== LOCAL_PROGRESS_VERSION || !Array.isArray(stored.attempts)) {
    throw new Error('Saved Question of the Day progress has an invalid format.')
  }
  return stored.attempts.map(entry => {
    if (!entry || typeof entry !== 'object' || !entry.question || !entry.attempt) {
      throw new Error('Saved Question of the Day progress has an invalid entry.')
    }
    const question = validateDailyQuestion({ ...entry.question, attempt: entry.attempt })
    return { question, attempt: question.attempt }
  })
}

export function saveLocalQuestionAttempts(userId, entries) {
  if (!userId) throw new Error('Sign in before saving Question of the Day progress.')
  const existing = readLocalQuestionAttempts(userId)
  const merged = new Map(existing.map(entry => [entry.question.id, entry]))
  for (const entry of entries) {
    const question = entry?.question || entry
    const attempt = entry?.attempt || question?.attempt
    if (!question || !attempt) continue
    const validatedQuestion = validateDailyQuestion({ ...question, attempt })
    merged.set(validatedQuestion.id, { question: validatedQuestion, attempt: validatedQuestion.attempt })
  }
  const attempts = [...merged.values()]
    .sort((left, right) => String(right.attempt.submittedAt || '').localeCompare(String(left.attempt.submittedAt || '')))
    .slice(0, LOCAL_PROGRESS_LIMIT)
  window.localStorage.setItem(progressStorageKey(userId), JSON.stringify({
    version: LOCAL_PROGRESS_VERSION,
    attempts,
  }))
  return attempts
}

export function getLocalQuestionProgress(userId, today = getLocalDateKey()) {
  const attempts = readLocalQuestionAttempts(userId)
  const completionDates = attempts.map(entry => entry.question.date)
  const streak = calculateStreakStats(completionDates, today)
  return {
    history: attempts.slice(0, 30),
    stats: {
      currentStreak: streak.currentStreak,
      longestStreak: streak.longestStreak,
      totalAttempted: attempts.length,
      totalCorrect: attempts.filter(entry => entry.attempt.isCorrect).length,
      totalPoints: attempts.reduce((total, entry) => total + Number(entry.attempt.pointsEarned || 0), 0),
      completionDates: streak.completedDays,
    },
    calendar: buildCompletionCalendar(streak.completedDays, today),
  }
}

function shiftDateKey(dateKey, offset) {
  const date = new Date(`${dateKey}T12:00:00Z`)
  date.setUTCDate(date.getUTCDate() + offset)
  return date.toISOString().slice(0, 10)
}

export function calculateStreakStats(completionDates, today) {
  const dates = [...new Set(completionDates.filter(date => /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= today))].sort()
  const completedDays = new Set(dates)

  let longestStreak = 0
  let run = 0
  let previousDate = ''
  for (const date of dates) {
    run = previousDate && shiftDateKey(previousDate, 1) === date ? run + 1 : 1
    longestStreak = Math.max(longestStreak, run)
    previousDate = date
  }

  let currentStreak = 0
  let cursor = completedDays.has(today)
    ? today
    : completedDays.has(shiftDateKey(today, -1))
      ? shiftDateKey(today, -1)
      : ''
  while (cursor && completedDays.has(cursor)) {
    currentStreak += 1
    cursor = shiftDateKey(cursor, -1)
  }

  return { currentStreak, longestStreak, completedDays: dates }
}

export function buildCompletionCalendar(completionDates, today, dayCount = 14) {
  const completedDays = new Set(completionDates)
  return Array.from({ length: dayCount }, (_, index) => {
    const date = shiftDateKey(today, index - dayCount + 1)
    return { date, completed: completedDays.has(date), isToday: date === today }
  })
}

export function formatDailyDate(dateKey, locale) {
  const date = new Date(`${dateKey}T12:00:00Z`)
  if (Number.isNaN(date.getTime())) return 'Date unavailable'
  return new Intl.DateTimeFormat(locale, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date)
}

export function getDailyPoints(difficulty, isCorrect) {
  if (!isCorrect) return 0
  return DAILY_QUESTION_POINTS[difficulty] || 0
}

export function validateDailyQuestion(question) {
  if (
    !question
    || typeof question.id !== 'string'
    || !/^\d{4}-\d{2}-\d{2}$/.test(question.date)
    || !DAILY_QUESTION_SUBJECTS.includes(question.subject)
    || !DAILY_QUESTION_DIFFICULTIES.includes(question.difficulty)
    || typeof question.topic !== 'string'
    || typeof question.prompt !== 'string'
    || !question.prompt.trim()
    || !['multiple_choice', 'short_answer', 'numerical', 'true_false'].includes(question.type)
    || !Array.isArray(question.options)
    || !Number.isInteger(question.points)
  ) {
    throw new Error('The daily question service returned an invalid question.')
  }

  if (question.type === 'multiple_choice') {
    if (
      question.options.length !== 4
      || question.options.some(option => !option || typeof option.id !== 'string' || typeof option.text !== 'string')
      || new Set(question.options.map(option => option.id)).size !== 4
    ) {
      throw new Error('The daily question has invalid multiple-choice options.')
    }
  } else if (question.type === 'true_false') {
    if (question.options.some(option => !option || typeof option.id !== 'string' || typeof option.text !== 'string')) {
      throw new Error('The daily question has invalid true-or-false options.')
    }
    const optionIds = question.options.map(option => option.id)
    if (optionIds.length !== 2 || !optionIds.includes('true') || !optionIds.includes('false')) {
      throw new Error('The daily question has invalid true-or-false options.')
    }
  } else if (question.options.length) {
    throw new Error('This daily question returned unexpected answer options.')
  }

  if (question.attempt !== undefined && question.attempt !== null) {
    const attempt = question.attempt
    if (
      typeof attempt !== 'object'
      || typeof attempt.answer !== 'string'
      || typeof attempt.isCorrect !== 'boolean'
      || !Number.isInteger(attempt.pointsEarned)
      || typeof attempt.feedback !== 'string'
      || typeof question.correctAnswer !== 'string'
      || typeof question.explanation !== 'string'
    ) {
      throw new Error('The daily question service returned an invalid answer result.')
    }
  }

  return question
}
