import { isSupabaseConfigured, supabase } from '../auth/supabase'

export const DEFAULT_FOCUS_PREFERENCES = {
  focusMinutes: 25,
  shortBreakMinutes: 5,
  longBreakMinutes: 15,
  sessionsBeforeLongBreak: 4,
  autoStartBreaks: false,
  autoStartFocus: false,
  timerSound: 'gentle-bell',
  soundEnabled: true,
  countdownSound: false,
  completionSound: true,
  notificationsEnabled: false,
  favoriteAmbient: 'rain',
  ambientVolume: 30,
  dailyGoalMinutes: 120,
  weeklyGoalHours: 12,
  targetSessions: 4,
}

export const TIMER_PRESETS = [
  { label: '15 min', minutes: 15 },
  { label: '25 min Pomodoro', minutes: 25 },
  { label: '45 min deep focus', minutes: 45 },
  { label: '50 min study', minutes: 50 },
  { label: '90 min deep work', minutes: 90 },
]

export const TIMER_SOUNDS = [
  { id: 'gentle-bell', label: 'Gentle bell' },
  { id: 'soft-chime', label: 'Soft chime' },
  { id: 'digital', label: 'Digital notification' },
  { id: 'classic-alarm', label: 'Classic alarm' },
  { id: 'none', label: 'No sound' },
]

export const AMBIENT_SOUNDS = [
  { id: 'rain', label: 'Gentle rain', icon: 'rain' },
  { id: 'forest', label: 'Forest ambience', icon: 'forest' },
  { id: 'ocean', label: 'Ocean waves', icon: 'ocean' },
  { id: 'white-noise', label: 'White noise', icon: 'noise' },
  { id: 'brown-noise', label: 'Brown noise', icon: 'noise' },
  { id: 'fireplace', label: 'Fireplace', icon: 'fire' },
  { id: 'wind', label: 'Soft wind', icon: 'wind' },
  { id: 'library', label: 'Quiet library', icon: 'book' },
  { id: 'soft-instrumental', label: 'Original soft tones', icon: 'music' },
]

const LOCAL_VERSION = 1
const LOCAL_LIMIT = 5000

export function getFocusLocalDateKey(date = new Date()) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function createEmptyFocusData() {
  return {
    tasks: [],
    sessions: [],
    preferences: { ...DEFAULT_FOCUS_PREFERENCES },
    timer: null,
    activeTaskId: '',
    pendingTaskDeletes: [],
  }
}

function localStorageKey(userId) {
  return `studymate-focus-room-v${LOCAL_VERSION}:${userId}`
}

export function readFocusRoomLocalData(userId) {
  if (!userId) throw new Error('Sign in before loading your Focus Room data.')
  const raw = window.localStorage.getItem(localStorageKey(userId))
  if (!raw) return createEmptyFocusData()

  let stored
  try {
    stored = JSON.parse(raw)
  } catch {
    throw new Error('Saved Focus Room data is unreadable in this browser.')
  }
  if (stored?.version !== LOCAL_VERSION || !stored.data || typeof stored.data !== 'object') {
    throw new Error('Saved Focus Room data has an unsupported or invalid format.')
  }

  return {
    ...createEmptyFocusData(),
    ...stored.data,
    tasks: Array.isArray(stored.data.tasks) ? stored.data.tasks : [],
    sessions: Array.isArray(stored.data.sessions) ? stored.data.sessions : [],
    preferences: { ...DEFAULT_FOCUS_PREFERENCES, ...stored.data.preferences },
    pendingTaskDeletes: Array.isArray(stored.data.pendingTaskDeletes) ? stored.data.pendingTaskDeletes : [],
  }
}

export function saveFocusRoomLocalData(userId, data) {
  if (!userId) throw new Error('Sign in before saving your Focus Room data.')
  const sessions = [...(data.sessions || [])]
    .sort((left, right) => String(right.startedAt || '').localeCompare(String(left.startedAt || '')))
    .slice(0, LOCAL_LIMIT)
  window.localStorage.setItem(localStorageKey(userId), JSON.stringify({
    version: LOCAL_VERSION,
    data: { ...data, sessions },
  }))
}

function isMissingFocusSchema(error) {
  return ['42P01', 'PGRST205', 'PGRST204'].includes(error?.code)
    || /focus_room_(tasks|sessions|preferences).*(does not exist|not found)|schema cache/i.test(error?.message || '')
}

function toTask(row) {
  return {
    id: row.id,
    title: row.title,
    subject: row.subject || '',
    topic: row.topic || '',
    targetDurationMinutes: row.target_duration_minutes,
    targetSessions: row.target_sessions,
    completed: Boolean(row.completed),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function toSession(row) {
  return {
    id: row.id,
    taskId: row.task_id || '',
    plannerTaskId: row.planner_task_id || '',
    sessionType: row.session_type,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    plannedSeconds: row.planned_duration_seconds,
    actualSeconds: row.actual_duration_seconds,
    completionStatus: row.completion_status,
    subject: row.subject || '',
    topic: row.topic || '',
  }
}

function toPreferences(row) {
  return {
    focusMinutes: row.focus_minutes,
    shortBreakMinutes: row.short_break_minutes,
    longBreakMinutes: row.long_break_minutes,
    sessionsBeforeLongBreak: row.sessions_before_long_break,
    autoStartBreaks: Boolean(row.auto_start_breaks),
    autoStartFocus: Boolean(row.auto_start_focus),
    timerSound: row.timer_sound,
    soundEnabled: Boolean(row.sound_enabled),
    countdownSound: Boolean(row.countdown_sound),
    completionSound: Boolean(row.completion_sound),
    notificationsEnabled: Boolean(row.notifications_enabled),
    favoriteAmbient: row.favorite_ambient || '',
    ambientVolume: row.ambient_volume,
    dailyGoalMinutes: row.daily_goal_minutes,
    weeklyGoalHours: row.weekly_goal_hours,
    targetSessions: row.target_sessions,
    updatedAt: row.updated_at,
  }
}

function taskRow(userId, task) {
  return {
    id: task.id,
    user_id: userId,
    title: task.title,
    subject: task.subject || '',
    topic: task.topic || '',
    target_duration_minutes: task.targetDurationMinutes,
    target_sessions: task.targetSessions,
    completed: Boolean(task.completed),
    created_at: task.createdAt,
    updated_at: task.updatedAt,
  }
}

function sessionRow(userId, session) {
  return {
    id: session.id,
    user_id: userId,
    task_id: session.taskId || null,
    planner_task_id: session.plannerTaskId || null,
    session_type: session.sessionType,
    started_at: session.startedAt,
    ended_at: session.endedAt,
    planned_duration_seconds: session.plannedSeconds,
    actual_duration_seconds: session.actualSeconds,
    completion_status: session.completionStatus,
    subject: session.subject || '',
    topic: session.topic || '',
  }
}

function preferenceRow(userId, preferences) {
  return {
    user_id: userId,
    focus_minutes: preferences.focusMinutes,
    short_break_minutes: preferences.shortBreakMinutes,
    long_break_minutes: preferences.longBreakMinutes,
    sessions_before_long_break: preferences.sessionsBeforeLongBreak,
    auto_start_breaks: preferences.autoStartBreaks,
    auto_start_focus: preferences.autoStartFocus,
    timer_sound: preferences.timerSound,
    sound_enabled: preferences.soundEnabled,
    countdown_sound: preferences.countdownSound,
    completion_sound: preferences.completionSound,
    notifications_enabled: preferences.notificationsEnabled,
    favorite_ambient: preferences.favoriteAmbient || '',
    ambient_volume: preferences.ambientVolume,
    daily_goal_minutes: preferences.dailyGoalMinutes,
    weekly_goal_hours: preferences.weeklyGoalHours,
    target_sessions: preferences.targetSessions,
    updated_at: preferences.updatedAt || new Date().toISOString(),
  }
}

async function fetchAllOwnedRows(table, userId, orderColumn) {
  const pageSize = 500
  const allRows = []
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase
      .from(table)
      .select('*')
      .eq('user_id', userId)
      .order(orderColumn, { ascending: false })
      .range(offset, offset + pageSize - 1)
    if (error) return { data: null, error }
    allRows.push(...(data || []))
    if (!data || data.length < pageSize) return { data: allRows, error: null }
  }
}

function newerThan(left, right) {
  return Date.parse(left?.updatedAt || left?.createdAt || '') > Date.parse(right?.updatedAt || right?.createdAt || '')
}

async function syncLocalChanges(userId, local, remoteTasks, remoteSessions, remotePreferences, merged) {
  const remoteTaskMap = new Map(remoteTasks.map(task => [task.id, task]))
  const remoteSessionIds = new Set(remoteSessions.map(session => session.id))
  const pendingOps = []

  for (const task of merged.tasks) {
    const remote = remoteTaskMap.get(task.id)
    if (!remote || newerThan(task, remote)) {
      pendingOps.push(supabase.from('focus_room_tasks').upsert(taskRow(userId, task), { onConflict: 'id' }))
    }
  }
  for (const taskId of local.pendingTaskDeletes || []) {
    pendingOps.push(supabase.from('focus_room_tasks').delete().eq('user_id', userId).eq('id', taskId))
  }
  for (const session of merged.sessions) {
    if (!remoteSessionIds.has(session.id)) {
      pendingOps.push(supabase.from('focus_room_sessions').upsert(sessionRow(userId, session), { onConflict: 'id', ignoreDuplicates: true }))
    }
  }
  if (newerThan(local.preferences, remotePreferences)) {
    pendingOps.push(supabase.from('focus_room_preferences').upsert(preferenceRow(userId, local.preferences), { onConflict: 'user_id' }))
  }

  if (!pendingOps.length) return { error: null }
  const results = await Promise.all(pendingOps)
  const failed = results.find(result => result.error)
  return { error: failed?.error || null }
}

export async function loadFocusRoomData(userId) {
  const local = readFocusRoomLocalData(userId)
  if (!isSupabaseConfigured || !supabase) {
    return { data: local, synced: false, error: new Error('Supabase is not configured; Focus Room data is stored in this browser only.') }
  }

  const [tasksResult, sessionsResult, preferencesResult] = await Promise.all([
    fetchAllOwnedRows('focus_room_tasks', userId, 'updated_at'),
    fetchAllOwnedRows('focus_room_sessions', userId, 'started_at'),
    supabase.from('focus_room_preferences').select('*').eq('user_id', userId).maybeSingle(),
  ])
  const failure = tasksResult.error || sessionsResult.error || preferencesResult.error
  if (failure) {
    const reason = isMissingFocusSchema(failure)
      ? 'Focus Room tables are not installed yet. Apply supabase/migrations/20261201135500_focus_room.sql to enable account sync.'
      : `Focus Room could not sync with Supabase: ${failure.message}`
    return { data: local, synced: false, error: new Error(reason) }
  }

  const remoteTasks = (tasksResult.data || []).map(toTask)
  const remoteSessions = (sessionsResult.data || []).map(toSession)
  const remotePreferences = preferencesResult.data ? toPreferences(preferencesResult.data) : { ...DEFAULT_FOCUS_PREFERENCES }
  const deleted = new Set(local.pendingTaskDeletes || [])
  const taskMap = new Map(remoteTasks.filter(task => !deleted.has(task.id)).map(task => [task.id, task]))
  for (const task of local.tasks) {
    if (deleted.has(task.id)) continue
    const remote = taskMap.get(task.id)
    if (!remote || newerThan(task, remote)) taskMap.set(task.id, task)
  }
  const sessionMap = new Map(remoteSessions.map(session => [session.id, session]))
  for (const session of local.sessions) {
    if (!sessionMap.has(session.id)) sessionMap.set(session.id, session)
  }
  const preferences = newerThan(local.preferences, remotePreferences) ? local.preferences : remotePreferences
  const merged = {
    ...local,
    tasks: [...taskMap.values()].sort((left, right) => String(right.updatedAt).localeCompare(String(left.updatedAt))),
    sessions: [...sessionMap.values()].sort((left, right) => String(right.startedAt).localeCompare(String(left.startedAt))),
    preferences: { ...DEFAULT_FOCUS_PREFERENCES, ...preferences },
  }
  const syncResult = await syncLocalChanges(userId, local, remoteTasks, remoteSessions, remotePreferences, merged)
  if (!syncResult.error) merged.pendingTaskDeletes = []
  return {
    data: merged,
    synced: !syncResult.error,
    error: syncResult.error ? new Error(`Local Focus Room data is available, but sync failed: ${syncResult.error.message}`) : null,
  }
}

export async function saveFocusRoomTask(userId, task) {
  if (!supabase) throw new Error('Supabase is not configured; this task remains saved in this browser.')
  const { error } = await supabase.from('focus_room_tasks').upsert(taskRow(userId, task), { onConflict: 'id' })
  if (error) throw new Error(error.message)
}

export async function deleteFocusRoomTask(userId, taskId) {
  if (!supabase) throw new Error('Supabase is not configured; this task was removed from this browser only.')
  const { error } = await supabase.from('focus_room_tasks').delete().eq('user_id', userId).eq('id', taskId)
  if (error) throw new Error(error.message)
}

export async function saveFocusRoomPreferences(userId, preferences) {
  if (!supabase) throw new Error('Supabase is not configured; these preferences are saved in this browser only.')
  const { error } = await supabase.from('focus_room_preferences').upsert(preferenceRow(userId, preferences), { onConflict: 'user_id' })
  if (error) throw new Error(error.message)
}

export async function saveFocusRoomSession(userId, session) {
  if (!supabase) throw new Error('Supabase is not configured; this session is saved in this browser only.')
  const { error } = await supabase.from('focus_room_sessions').upsert(sessionRow(userId, session), { onConflict: 'id', ignoreDuplicates: true })
  if (error) throw new Error(error.message)
}

export async function startVerifiedAchievementFocus(sessionId, plannedSeconds) {
  if (!supabase || plannedSeconds < 900) return false
  const { data, error } = await supabase.rpc('start_achievement_focus_session', {
    p_session_id: sessionId,
    p_planned_seconds: plannedSeconds,
  })
  if (error) throw new Error(error.message)
  return data === true
}

export async function closeVerifiedAchievementFocus(sessionId, completed) {
  if (!supabase) return false
  const { data, error } = await supabase.rpc('close_achievement_focus_session', {
    p_session_id: sessionId,
    p_completed: completed,
  })
  if (error) throw new Error(error.message)
  return data === true
}

function localDateKey(value) {
  return getFocusLocalDateKey(new Date(value))
}

function startOfWeekKey(date) {
  const monday = new Date(date)
  monday.setHours(0, 0, 0, 0)
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7))
  return getFocusLocalDateKey(monday)
}

function shiftDateKey(dateKey, offset) {
  const date = new Date(`${dateKey}T12:00:00`)
  date.setDate(date.getDate() + offset)
  return getFocusLocalDateKey(date)
}

export function calculateFocusStatistics(sessions, preferences, now = new Date()) {
  const completedFocus = sessions.filter(session => session.sessionType === 'focus' && session.completionStatus === 'completed')
  const focusSessions = sessions.filter(session => session.sessionType === 'focus' && session.actualSeconds > 0)
  const todayKey = getFocusLocalDateKey(now)
  const weekStart = startOfWeekKey(now)
  const todaySessions = focusSessions.filter(session => localDateKey(session.startedAt) === todayKey)
  const weekSessions = focusSessions.filter(session => localDateKey(session.startedAt) >= weekStart && localDateKey(session.startedAt) <= todayKey)
  const todaySeconds = todaySessions.reduce((total, session) => total + session.actualSeconds, 0)
  const weekSeconds = weekSessions.reduce((total, session) => total + session.actualSeconds, 0)
  const completedSeconds = completedFocus.reduce((total, session) => total + session.actualSeconds, 0)
  const focusDays = new Set(focusSessions.map(session => localDateKey(session.startedAt)))
  let currentStreak = 0
  let cursor = focusDays.has(todayKey) ? todayKey : (focusDays.has(shiftDateKey(todayKey, -1)) ? shiftDateKey(todayKey, -1) : '')
  while (cursor && focusDays.has(cursor)) {
    currentStreak += 1
    cursor = shiftDateKey(cursor, -1)
  }

  const week = Array.from({ length: 7 }, (_, index) => {
    const date = shiftDateKey(weekStart, index)
    const seconds = sessions
      .filter(session => session.sessionType === 'focus' && localDateKey(session.startedAt) === date)
      .reduce((total, session) => total + session.actualSeconds, 0)
    return { date, seconds, isToday: date === todayKey }
  })
  const subjectTotals = new Map()
  for (const session of focusSessions) {
    const subject = session.subject?.trim() || 'Unassigned'
    subjectTotals.set(subject, (subjectTotals.get(subject) || 0) + session.actualSeconds)
  }
  const subjects = [...subjectTotals.entries()]
    .map(([subject, seconds]) => ({ subject, seconds }))
    .sort((left, right) => right.seconds - left.seconds)
    .slice(0, 5)

  return {
    todaySeconds,
    weekSeconds,
    completedSessions: completedFocus.length,
    averageSeconds: completedFocus.length ? Math.round(completedSeconds / completedFocus.length) : 0,
    longestSeconds: focusSessions.reduce((max, session) => Math.max(max, session.actualSeconds), 0),
    currentStreak,
    dailyGoalSeconds: preferences.dailyGoalMinutes * 60,
    weeklyGoalSeconds: preferences.weeklyGoalHours * 3600,
    targetSessions: preferences.targetSessions,
    todayPercent: Math.min(100, Math.round(todaySeconds / (preferences.dailyGoalMinutes * 60) * 100)),
    weekPercent: Math.min(100, Math.round(weekSeconds / (preferences.weeklyGoalHours * 3600) * 100)),
    week,
    subjects,
    todayKey,
    weekStart,
  }
}

export function formatFocusDuration(seconds) {
  const totalMinutes = Math.floor(Math.max(0, seconds) / 60)
  if (seconds > 0 && totalMinutes === 0) return '<1m'
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  if (hours && minutes) return `${hours}h ${minutes}m`
  if (hours) return `${hours}h`
  return `${minutes}m`
}

export function createFocusId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  return `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`
}
