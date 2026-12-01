import { isSupabaseConfigured, supabase } from '../auth/supabase'
import { loadFocusRoomData } from './focusRoom'
import { loadMistakeBookData } from './mistakeBook'
import { getLocalQuestionProgress } from './questionOfDay'
import { loadStudyPlannerData } from './studyPlanner'
import { readLocalSpinHistory } from './spinStudy'

const spinHistoryColumns = [
  'id', 'user_id', 'category', 'subject', 'grade', 'difficulty', 'question_count',
  'questions_attempted', 'correct_answers', 'duration_seconds', 'status', 'created_at',
  'completed_at',
].join(',')

function toError(error, fallback) {
  if (error instanceof Error) return error
  if (typeof error?.message === 'string' && error.message) return new Error(error.message)
  return new Error(fallback)
}

async function loadSpinHistory(userId) {
  const local = readLocalSpinHistory(userId)
  if (!supabase || !isSupabaseConfigured) {
    return {
      sessions: local.sessions,
      synced: false,
      error: new Error('Supabase is not configured; Spin & Study history is available only in this browser.'),
    }
  }

  const sessions = []
  const pageSize = 500
  try {
    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await supabase
        .from('spin_study_sessions')
        .select(spinHistoryColumns)
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .range(offset, offset + pageSize - 1)
      if (error) {
        return {
          sessions: local.sessions,
          synced: false,
          error: toError(error, 'Spin & Study history could not be loaded.'),
        }
      }
      sessions.push(...(data || []))
      if (!data || data.length < pageSize) break
    }
  } catch (error) {
    return {
      sessions: local.sessions,
      synced: false,
      error: toError(error, 'Spin & Study history could not be loaded.'),
    }
  }

  const merged = new Map((local.sessions || []).map(session => [session.id, session]))
  for (const session of sessions) merged.set(session.id, session)
  return {
    sessions: [...merged.values()].sort((left, right) => String(right.created_at || '').localeCompare(String(left.created_at || ''))),
    synced: true,
    error: local.error,
  }
}

async function loadQuestionHistory(userId) {
  let local = { history: [], stats: null, error: null }
  try {
    local = getLocalQuestionProgress(userId)
  } catch (error) {
    local.error = toError(error, 'Saved Question of the Day history could not be read.')
  }

  if (!supabase || !isSupabaseConfigured) {
    return {
      ...local,
      synced: false,
      error: new Error('Supabase is not configured; Question of the Day history is available only in this browser.'),
    }
  }

  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  let response
  try {
    response = await supabase.functions.invoke('ai-chat', {
      body: { action: 'get-daily-question-history', question: { timeZone } },
    })
  } catch (error) {
    return {
      ...local,
      synced: false,
      error: toError(error, 'Question of the Day history could not be loaded from the secure service.'),
    }
  }
  const { data, error } = response
  if (error || data?.error) {
    return {
      ...local,
      synced: false,
      error: toError(data?.error || error, 'Question of the Day history could not be loaded from the secure service.'),
    }
  }
  if (!Array.isArray(data?.history)) {
    return {
      ...local,
      synced: false,
      error: new Error('The secure Question of the Day service returned an invalid history response.'),
    }
  }

  const byId = new Map()
  for (const entry of local.history || []) {
    if (entry?.question?.id) byId.set(entry.question.id, entry)
  }
  for (const entry of data.history) {
    if (entry?.question?.id) byId.set(entry.question.id, entry)
  }
  const history = [...byId.values()]
    .sort((left, right) => String(right.attempt?.submittedAt || right.question?.date || '')
      .localeCompare(String(left.attempt?.submittedAt || left.question?.date || '')))
    .slice(0, 60)

  return {
    history,
    stats: data.stats || local.stats,
    synced: true,
    error: local.error,
  }
}

async function captureSource(load, fallback, label) {
  try {
    return await load()
  } catch (error) {
    return { ...fallback, error: toError(error, `${label} could not be loaded.`) }
  }
}

export async function loadProgressData(userId) {
  if (!userId) throw new Error('Sign in before loading your progress.')

  const [focusRoom, planner, mistakes, spin, questions] = await Promise.all([
    captureSource(
      () => loadFocusRoomData(userId),
      { data: { sessions: [], tasks: [] }, synced: false },
      'Focus Room data',
    ),
    captureSource(
      () => loadStudyPlannerData(userId, { includeFocusSessions: false }),
      { data: { tasks: [], plans: [] }, sessions: [], synced: false },
      'Study Planner data',
    ),
    captureSource(
      () => loadMistakeBookData(userId),
      { data: { items: [], attempts: [] } },
      'Mistake Book data',
    ),
    captureSource(
      () => loadSpinHistory(userId),
      { sessions: [], synced: false },
      'Spin & Study history',
    ),
    captureSource(
      () => loadQuestionHistory(userId),
      { history: [], stats: null, synced: false },
      'Question of the Day history',
    ),
  ])

  return { focusRoom, planner, mistakes, spin, questions }
}

export async function requestProgressInsight(snapshot) {
  if (!supabase || !isSupabaseConfigured) {
    throw new Error('The secure AI service is not configured for this account.')
  }

  const prompt = [
    'Give the student one concise, encouraging progress insight based only on the verified StudyMate metrics below.',
    'Do not infer missing activity, invent comparisons, or claim improvement without historical comparison data.',
    'Mention one specific observed strength and one practical next step when the metrics support them.',
    'If a metric is null, treat it as unavailable rather than zero.',
    `Date range: ${snapshot.bounds.start} to ${snapshot.bounds.end}`,
    `Focus seconds: ${snapshot.status.focus === 'unavailable' ? 'unavailable' : snapshot.focusSeconds}`,
    `Completed focus sessions: ${snapshot.status.focus === 'unavailable' ? 'unavailable' : snapshot.completedFocusSessions}`,
    `Current activity streak in days: ${snapshot.status.focus === 'unavailable' || snapshot.status.spin === 'unavailable' || snapshot.status.questions === 'unavailable' ? 'unavailable' : snapshot.streak}`,
    `Completed planner tasks: ${snapshot.status.planner === 'unavailable' ? 'unavailable' : `${snapshot.completedTasks} of ${snapshot.plannedTasks}`}`,
    `Correct practice answers: ${snapshot.status.spin === 'unavailable' && snapshot.status.questions === 'unavailable' ? 'unavailable' : `${snapshot.correctAnswers} of ${snapshot.attemptedAnswers} from available sources`}`,
    `Practice accuracy percent: ${snapshot.status.spin === 'unavailable' && snapshot.status.questions === 'unavailable' ? 'unavailable' : snapshot.accuracy ?? 'unavailable'}`,
    `Mistakes added: ${snapshot.status.mistakes === 'unavailable' ? 'unavailable' : snapshot.mistakes}`,
    `Mistakes mastered: ${snapshot.status.mistakes === 'unavailable' ? 'unavailable' : snapshot.masteredMistakes}`,
  ].join('\n')

  let response
  try {
    response = await supabase.functions.invoke('ai-chat', {
      body: {
        messages: [{ role: 'user', content: prompt }],
        context: { subject: 'Study progress', studyMode: 'Progress insight' },
      },
    })
  } catch (error) {
    throw toError(error, 'The secure AI service could not be reached.')
  }

  const { data, error } = response
  if (error || data?.error) {
    if (typeof data?.error === 'string') throw new Error(data.error)
    if (error?.context && typeof error.context.clone === 'function') {
      let body
      try {
        body = await error.context.clone().json()
      } catch (parseError) {
        if (!(parseError instanceof SyntaxError)) throw parseError
      }
      if (typeof body?.error === 'string') throw new Error(body.error)
    }
    throw toError(error, 'The secure AI service could not generate a progress insight.')
  }
  if (typeof data?.text !== 'string' || !data.text.trim()) {
    throw new Error('The AI service returned an empty progress insight.')
  }
  return data.text.trim()
}
