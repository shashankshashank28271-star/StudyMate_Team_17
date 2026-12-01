export const PROGRESS_RANGES = [
  { value: '7', label: 'Last 7 days' },
  { value: '30', label: 'Last 30 days' },
  { value: '90', label: 'Last 90 days' },
  { value: 'all', label: 'All time' },
]

export function getLocalDateKey(value = new Date()) {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function shiftDateKey(dateKey, offset) {
  const date = new Date(`${dateKey}T12:00:00`)
  date.setDate(date.getDate() + offset)
  return getLocalDateKey(date)
}

function normalizeSubject(value) {
  return String(value || '').trim().toLocaleLowerCase()
}

function inRange(dateKey, bounds) {
  return Boolean(dateKey && dateKey >= bounds.start && dateKey <= bounds.end)
}

function matchesSubject(value, selectedSubject) {
  return !selectedSubject || normalizeSubject(value) === normalizeSubject(selectedSubject)
}

function getDailyAttempt(entry) {
  return entry?.attempt || entry?.question?.attempt || null
}

export function getProgressSourceStatus(error, hasData) {
  if (!error) return 'available'
  return hasData ? 'local' : 'unavailable'
}

export function calculateCurrentStreak(activityDates, today = getLocalDateKey()) {
  const dates = new Set(activityDates.filter(date => /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= today))
  let cursor = dates.has(today) ? today : dates.has(shiftDateKey(today, -1)) ? shiftDateKey(today, -1) : ''
  let streak = 0
  while (cursor && dates.has(cursor)) {
    streak += 1
    cursor = shiftDateKey(cursor, -1)
  }
  return streak
}

function getBounds(range, now) {
  const end = getLocalDateKey(now)
  const days = Number(range)
  return {
    start: range === 'all' ? '0000-01-01' : shiftDateKey(end, -(days - 1)),
    end,
  }
}

function getActivityRecords(data, selectedSubject) {
  const focusSessions = (data.focusRoom?.data?.sessions || []).filter(session => (
    session.sessionType === 'focus'
    && Number(session.actualSeconds) > 0
    && matchesSubject(session.subject, selectedSubject)
  ))
  const spinSessions = (data.spin?.sessions || []).filter(session => (
    Number(session.questions_attempted) > 0
    && !['error', 'unavailable'].includes(session.status)
    && matchesSubject(session.subject, selectedSubject)
  ))
  const questionEntries = (data.questions?.history || []).filter(entry => (
    getDailyAttempt(entry) && matchesSubject(entry.question?.subject, selectedSubject)
  ))
  return { focusSessions, spinSessions, questionEntries }
}

export function getProgressSubjects(data) {
  const values = [
    ...(data.focusRoom?.data?.sessions || []).map(item => item.subject),
    ...(data.planner?.data?.tasks || []).map(item => item.subject),
    ...(data.spin?.sessions || []).map(item => item.subject),
    ...(data.questions?.history || []).map(item => item.question?.subject),
    ...(data.mistakes?.data?.items || []).map(item => item.subject),
  ]
  return [...new Set(values.map(value => String(value || '').trim()).filter(Boolean))]
    .sort((left, right) => left.localeCompare(right))
}

export function calculateProgressSnapshot(data, range = '30', selectedSubject = '', now = new Date()) {
  const bounds = getBounds(range, now)
  const { focusSessions, spinSessions, questionEntries } = getActivityRecords(data, selectedSubject)
  const focus = focusSessions.filter(session => inRange(getLocalDateKey(session.startedAt), bounds))
  const spin = spinSessions.filter(session => inRange(getLocalDateKey(session.created_at), bounds))
  const questions = questionEntries.filter(entry => inRange(
    getLocalDateKey(entry.question?.date || getDailyAttempt(entry)?.submittedAt),
    bounds,
  ))
  const tasks = (data.planner?.data?.tasks || []).filter(task => (
    inRange(getLocalDateKey(task.scheduledDate), bounds)
    && matchesSubject(task.subject, selectedSubject)
  ))
  const mistakes = (data.mistakes?.data?.items || []).filter(item => (
    inRange(getLocalDateKey(item.firstRecordedAt || item.createdAt), bounds)
    && matchesSubject(item.subject, selectedSubject)
  ))

  const questionStats = data.questions?.stats
  const useAllTimeQuestionTotals = range === 'all'
    && !selectedSubject
    && data.questions?.synced
    && Number.isFinite(Number(questionStats?.totalAttempted))
  const questionAttempts = useAllTimeQuestionTotals
    ? Number(questionStats.totalAttempted)
    : questions.length
  const questionCorrect = useAllTimeQuestionTotals
    ? Number(questionStats.totalCorrect || 0)
    : questions.filter(entry => Boolean(getDailyAttempt(entry)?.isCorrect)).length

  const spinAttempts = spin.reduce((total, session) => total + Number(session.questions_attempted || 0), 0)
  const spinCorrect = spin.reduce((total, session) => total + Number(session.correct_answers || 0), 0)
  const attemptedAnswers = spinAttempts + questionAttempts
  const correctAnswers = spinCorrect + questionCorrect
  const completedTasks = tasks.filter(task => task.status === 'completed').length
  const completedFocusSessions = focus.filter(session => session.completionStatus === 'completed').length
  const focusSeconds = focus.reduce((total, session) => total + Math.max(0, Number(session.actualSeconds) || 0), 0)

  const status = {
    focus: getProgressSourceStatus(data.focusRoom?.error, focusSessions.length > 0),
    planner: getProgressSourceStatus(data.planner?.error, (data.planner?.data?.tasks || []).length > 0),
    spin: getProgressSourceStatus(data.spin?.error, (data.spin?.sessions || []).length > 0),
    questions: getProgressSourceStatus(data.questions?.error, (data.questions?.history || []).length > 0),
    mistakes: getProgressSourceStatus(data.mistakes?.error, (data.mistakes?.data?.items || []).length > 0),
  }

  const activityDates = []
  if (status.focus !== 'unavailable') {
    activityDates.push(...focusSessions.map(session => getLocalDateKey(session.startedAt)))
  }
  if (status.spin !== 'unavailable') {
    activityDates.push(...spinSessions.map(session => getLocalDateKey(session.created_at)))
  }
  if (status.questions !== 'unavailable') {
    if (!selectedSubject && data.questions?.synced && Array.isArray(questionStats?.completionDates)) {
      activityDates.push(...questionStats.completionDates)
    } else {
      activityDates.push(...questionEntries.map(entry => getLocalDateKey(entry.question?.date)))
    }
  }

  const activityBySubject = new Map()
  for (const session of focus) {
    const subject = String(session.subject || '').trim() || 'Unassigned'
    const entry = activityBySubject.get(subject) || { subject, focusSeconds: 0, answered: 0 }
    entry.focusSeconds += Math.max(0, Number(session.actualSeconds) || 0)
    activityBySubject.set(subject, entry)
  }
  for (const session of spin) {
    const subject = String(session.subject || '').trim() || 'Unassigned'
    const entry = activityBySubject.get(subject) || { subject, focusSeconds: 0, answered: 0 }
    entry.answered += Number(session.questions_attempted || 0)
    activityBySubject.set(subject, entry)
  }

  const qotdLimitReached = Boolean(
    data.questions?.synced
    && Number(questionStats?.totalAttempted || 0) > (data.questions?.history || []).filter(entry => getDailyAttempt(entry)).length,
  )

  return {
    range,
    bounds,
    status,
    focusSeconds,
    focusSessions: focus.length,
    completedFocusSessions,
    streak: calculateCurrentStreak(activityDates, getLocalDateKey(now)),
    plannedTasks: tasks.length,
    completedTasks,
    planCompletion: tasks.length ? Math.round((completedTasks / tasks.length) * 100) : null,
    spinAttempts,
    spinCorrect,
    questionAttempts,
    questionCorrect,
    attemptedAnswers,
    correctAnswers,
    accuracy: attemptedAnswers ? Math.round((correctAnswers / attemptedAnswers) * 100) : null,
    qotdLimitReached,
    mistakes: mistakes.length,
    masteredMistakes: mistakes.filter(item => item.reviewStatus === 'mastered').length,
    reviewMistakes: mistakes.filter(item => item.reviewStatus !== 'mastered').length,
    subjects: [...activityBySubject.values()]
      .sort((left, right) => right.focusSeconds - left.focusSeconds || right.answered - left.answered)
      .slice(0, 6),
  }
}

function makeBuckets(range, now) {
  const endDate = new Date(`${getLocalDateKey(now)}T12:00:00`)
  const end = getLocalDateKey(endDate)
  const dayCount = Number(range)
  if (range === '7' || range === '30') {
    const start = shiftDateKey(end, -(dayCount - 1))
    return Array.from({ length: dayCount }, (_, index) => {
      const date = shiftDateKey(start, index)
      return { key: date, start: date, end: date, label: date.slice(8, 10), showLabel: range === '7' || index % 5 === 0 }
    })
  }
  if (range === '90') {
    const start = shiftDateKey(end, -89)
    return Array.from({ length: 13 }, (_, index) => {
      const bucketStart = shiftDateKey(start, index * 7)
      const bucketEnd = bucketStart > end ? end : shiftDateKey(bucketStart, 6) > end ? end : shiftDateKey(bucketStart, 6)
      return { key: bucketStart, start: bucketStart, end: bucketEnd, label: `${index + 1}`, showLabel: index % 2 === 0 }
    })
  }
  const firstMonth = new Date(endDate.getFullYear(), endDate.getMonth() - 11, 1, 12)
  return Array.from({ length: 12 }, (_, index) => {
    const startDate = new Date(firstMonth.getFullYear(), firstMonth.getMonth() + index, 1, 12)
    const nextMonth = new Date(startDate.getFullYear(), startDate.getMonth() + 1, 0, 12)
    const start = getLocalDateKey(startDate)
    const bucketEnd = getLocalDateKey(nextMonth) > end ? end : getLocalDateKey(nextMonth)
    return {
      key: start,
      start,
      end: bucketEnd,
      label: new Intl.DateTimeFormat(undefined, { month: 'short' }).format(startDate),
      showLabel: index % 2 === 0 || index === 11,
    }
  })
}

export function buildProgressActivitySeries(data, range = '30', selectedSubject = '', now = new Date()) {
  const buckets = makeBuckets(range, now).map(bucket => ({ ...bucket, focusMinutes: 0, questions: 0 }))
  const records = getActivityRecords(data, selectedSubject)
  const addToBucket = (date, property, amount) => {
    const bucket = buckets.find(item => date >= item.start && date <= item.end)
    if (bucket) bucket[property] += amount
  }

  for (const session of records.focusSessions) {
    addToBucket(getLocalDateKey(session.startedAt), 'focusMinutes', Math.max(0, Number(session.actualSeconds) || 0) / 60)
  }
  for (const session of records.spinSessions) {
    addToBucket(getLocalDateKey(session.created_at), 'questions', Number(session.questions_attempted || 0))
  }

  const focusMax = Math.max(0, ...buckets.map(bucket => bucket.focusMinutes))
  const questionMax = Math.max(0, ...buckets.map(bucket => bucket.questions))
  return buckets.map(bucket => ({
    ...bucket,
    focusHeight: focusMax ? Math.max(4, Math.round((bucket.focusMinutes / focusMax) * 100)) : 0,
    questionHeight: questionMax ? Math.max(4, Math.round((bucket.questions / questionMax) * 100)) : 0,
  }))
}

export function formatFocusHours(seconds) {
  const hours = Math.max(0, Number(seconds) || 0) / 3600
  if (hours === 0) return '0h'
  if (hours < 0.1) return '<0.1h'
  return `${hours < 10 ? hours.toFixed(1) : Math.round(hours)}h`
}

export function formatFocusDuration(seconds) {
  const totalMinutes = Math.floor(Math.max(0, Number(seconds) || 0) / 60)
  if (totalMinutes < 60) return `${totalMinutes}m`
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  return minutes ? `${hours}h ${minutes}m` : `${hours}h`
}

export function hasProgressActivity(snapshot) {
  return snapshot.focusSessions > 0
    || snapshot.plannedTasks > 0
    || snapshot.spinAttempts > 0
    || snapshot.questionAttempts > 0
    || snapshot.mistakes > 0
}

export function getProgressDayLabel(bucket, range) {
  if (range === '7') {
    return new Intl.DateTimeFormat(undefined, { weekday: 'short' }).format(new Date(`${bucket.key}T12:00:00`))
  }
  return bucket.label
}
