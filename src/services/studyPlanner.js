import { isSupabaseConfigured, supabase } from '../auth/supabase'
import { readFocusRoomLocalData } from './focusRoom'

export const PLANNER_CATEGORIES = [
  { value: 'learn', label: 'Learn a new topic' },
  { value: 'revision', label: 'Revision' },
  { value: 'homework', label: 'Homework' },
  { value: 'practice', label: 'Practice questions' },
  { value: 'mock_test', label: 'Mock test' },
  { value: 'assignment', label: 'Assignment' },
  { value: 'exam_prep', label: 'Exam preparation' },
  { value: 'other', label: 'Other' },
]

export const PLANNER_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
export const DEFAULT_PLANNER_PREFERENCES = {
  availableDays: PLANNER_DAYS.slice(0, 5),
  dailyAvailableHours: 2,
  preferredStartTime: '16:00',
  preferredEndTime: '20:00',
  schoolHours: '',
  commitments: '',
  weakSubjects: [],
  strongSubjects: [],
  sessionDurationMinutes: 45,
  breakDurationMinutes: 10,
  dailyGoalMinutes: 120,
  weeklyGoalHours: 10,
  defaultPriority: 'medium',
  defaultReminderMinutes: 15,
  browserNotificationsEnabled: false,
}

const STORAGE_VERSION = 1
const LOCAL_LIMIT = 5000
const localKey = userId => `studymate-study-planner-v${STORAGE_VERSION}:${userId}`

export function createPlannerId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, token => {
    const random = Math.floor(Math.random() * 16)
    return (token === 'x' ? random : (random & 0x3) | 0x8).toString(16)
  })
}

export function createEmptyPlannerData() {
  return {
    tasks: [],
    plans: [],
    reminders: [],
    preferences: { ...DEFAULT_PLANNER_PREFERENCES },
    pendingTaskDeletes: [],
    pendingPlanDeletes: [],
  }
}

export function readPlannerLocalData(userId) {
  if (!userId) throw new Error('Sign in before loading your study plan.')
  const raw = window.localStorage.getItem(localKey(userId))
  if (!raw) return createEmptyPlannerData()
  let saved
  try {
    saved = JSON.parse(raw)
  } catch {
    throw new Error('Saved Study Planner data is unreadable in this browser.')
  }
  if (saved?.version !== STORAGE_VERSION || !saved.data || typeof saved.data !== 'object') {
    throw new Error('Saved Study Planner data has an unsupported format.')
  }
  return {
    ...createEmptyPlannerData(),
    ...saved.data,
    tasks: Array.isArray(saved.data.tasks) ? saved.data.tasks : [],
    plans: Array.isArray(saved.data.plans) ? saved.data.plans : [],
    reminders: Array.isArray(saved.data.reminders) ? saved.data.reminders : [],
    preferences: { ...DEFAULT_PLANNER_PREFERENCES, ...saved.data.preferences },
    pendingTaskDeletes: Array.isArray(saved.data.pendingTaskDeletes) ? saved.data.pendingTaskDeletes : [],
    pendingPlanDeletes: Array.isArray(saved.data.pendingPlanDeletes) ? saved.data.pendingPlanDeletes : [],
  }
}

export function savePlannerLocalData(userId, data) {
  if (!userId) throw new Error('Sign in before saving your study plan.')
  const tasks = [...(data.tasks || [])]
    .sort((left, right) => String(right.updatedAt || '').localeCompare(String(left.updatedAt || '')))
    .slice(0, LOCAL_LIMIT)
  window.localStorage.setItem(localKey(userId), JSON.stringify({
    version: STORAGE_VERSION,
    data: { ...data, tasks },
  }))
}

function taskFromRow(row) {
  return {
    id: row.id,
    planId: row.plan_id || '',
    title: row.title,
    subject: row.subject || '',
    topic: row.topic || '',
    description: row.description || '',
    category: row.category || 'other',
    scheduledDate: row.scheduled_date,
    startTime: String(row.start_time || '').slice(0, 5),
    durationMinutes: row.duration_minutes,
    priority: row.priority || 'medium',
    status: row.status || 'pending',
    deadline: row.deadline || '',
    reminderMinutes: row.reminder_minutes ?? null,
    notificationType: row.notification_type || 'in_app',
    notes: row.notes || '',
    generationSource: row.generation_source || 'manual',
    examinationId: row.examination_id || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function taskToRow(userId, task) {
  return {
    id: task.id,
    user_id: userId,
    plan_id: task.planId || null,
    title: task.title,
    subject: task.subject || '',
    topic: task.topic || '',
    description: task.description || '',
    category: task.category || 'other',
    scheduled_date: task.scheduledDate,
    start_time: task.startTime,
    duration_minutes: task.durationMinutes,
    priority: task.priority || 'medium',
    deadline: task.deadline || null,
    reminder_minutes: task.reminderMinutes ?? null,
    notification_type: task.notificationType || 'in_app',
    notes: task.notes || '',
    generation_source: task.generationSource || 'manual',
    examination_id: task.examinationId || null,
    created_at: task.createdAt,
    updated_at: task.updatedAt,
  }
}

async function syncPlannerTaskRecord(userId, task) {
  const row = taskToRow(userId, task)
  const lookup = await supabase.from('study_planner_tasks')
    .select('id')
    .eq('user_id', userId)
    .eq('id', task.id)
    .maybeSingle()
  if (lookup.error) return lookup.error

  if (lookup.data) {
    const updates = { ...row }
    delete updates.id
    delete updates.user_id
    delete updates.created_at
    const result = await supabase.from('study_planner_tasks')
      .update(updates)
      .eq('user_id', userId)
      .eq('id', task.id)
    if (result.error) return result.error
  } else {
    const result = await supabase.from('study_planner_tasks').insert(row)
    if (result.error) return result.error
  }

  const completion = await supabase.rpc('set_study_planner_task_completion', {
    p_task_id: task.id,
    p_completed: task.status === 'completed',
  })
  return completion.error
}

function planFromRow(row) {
  return {
    id: row.id,
    title: row.title,
    planType: row.plan_type,
    startDate: row.start_date,
    endDate: row.end_date,
    examDate: row.exam_date || '',
    examinationId: row.examination_id || '',
    generationSource: row.generation_source,
    approvalStatus: row.approval_status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function planToRow(userId, plan) {
  return {
    id: plan.id,
    user_id: userId,
    title: plan.title,
    plan_type: plan.planType,
    start_date: plan.startDate,
    end_date: plan.endDate,
    exam_date: plan.examDate || null,
    examination_id: plan.examinationId || null,
    generation_source: plan.generationSource,
    approval_status: 'approved',
    created_at: plan.createdAt,
    updated_at: plan.updatedAt,
  }
}

function preferencesFromRow(row) {
  return {
    availableDays: row.available_days,
    dailyAvailableHours: Number(row.daily_available_hours),
    preferredStartTime: String(row.preferred_start_time).slice(0, 5),
    preferredEndTime: String(row.preferred_end_time).slice(0, 5),
    schoolHours: row.school_hours || '',
    commitments: row.commitments || '',
    weakSubjects: row.weak_subjects || [],
    strongSubjects: row.strong_subjects || [],
    sessionDurationMinutes: row.session_duration_minutes,
    breakDurationMinutes: row.break_duration_minutes,
    dailyGoalMinutes: row.daily_goal_minutes,
    weeklyGoalHours: Number(row.weekly_goal_hours),
    defaultPriority: row.default_priority,
    defaultReminderMinutes: row.default_reminder_minutes,
    browserNotificationsEnabled: Boolean(row.browser_notifications_enabled),
    updatedAt: row.updated_at,
  }
}

function preferencesToRow(userId, preferences) {
  return {
    user_id: userId,
    available_days: preferences.availableDays,
    daily_available_hours: preferences.dailyAvailableHours,
    preferred_start_time: preferences.preferredStartTime,
    preferred_end_time: preferences.preferredEndTime,
    school_hours: preferences.schoolHours || '',
    commitments: preferences.commitments || '',
    weak_subjects: preferences.weakSubjects || [],
    strong_subjects: preferences.strongSubjects || [],
    session_duration_minutes: preferences.sessionDurationMinutes,
    break_duration_minutes: preferences.breakDurationMinutes,
    daily_goal_minutes: preferences.dailyGoalMinutes,
    weekly_goal_hours: preferences.weeklyGoalHours,
    default_priority: preferences.defaultPriority,
    default_reminder_minutes: preferences.defaultReminderMinutes,
    browser_notifications_enabled: Boolean(preferences.browserNotificationsEnabled),
    updated_at: preferences.updatedAt || new Date().toISOString(),
  }
}

function reminderFromRow(row) {
  return {
    id: row.id,
    taskId: row.task_id,
    reminderAt: row.reminder_at,
    minutesBefore: row.minutes_before,
    notificationType: row.notification_type,
    status: row.status,
    updatedAt: row.updated_at,
  }
}

function reminderToRow(userId, task, reminder) {
  return {
    id: reminder.id || createPlannerId(),
    user_id: userId,
    task_id: task.id,
    reminder_at: reminder.reminderAt,
    minutes_before: reminder.minutesBefore,
    notification_type: reminder.notificationType,
    status: reminder.status || 'pending',
    updated_at: reminder.updatedAt || new Date().toISOString(),
  }
}

function mergeById(localRows, remoteRows) {
  const merged = new Map(remoteRows.map(row => [row.id, row]))
  for (const local of localRows) {
    const remote = merged.get(local.id)
    if (!remote || Date.parse(local.updatedAt || '') >= Date.parse(remote.updatedAt || '')) merged.set(local.id, local)
  }
  return [...merged.values()]
}

function localFocusSessions(userId) {
  try {
    return { sessions: readFocusRoomLocalData(userId).sessions.filter(session => session.sessionType === 'focus'), error: null }
  } catch (error) {
    return {
      sessions: [],
      error: error instanceof Error ? error : new Error('Saved Focus Room sessions could not be loaded.'),
    }
  }
}

function normalizeFocusRow(row) {
  return {
    id: row.id,
    plannerTaskId: row.planner_task_id || '',
    startedAt: row.started_at,
    actualSeconds: Number(row.actual_duration_seconds || 0),
    sessionType: 'focus',
  }
}

export async function loadStudyPlannerData(userId, { includeFocusSessions = true } = {}) {
  const local = readPlannerLocalData(userId)
  const { sessions: localSessions, error: localFocusError } = includeFocusSessions
    ? localFocusSessions(userId)
    : { sessions: [], error: null }
  if (!isSupabaseConfigured || !supabase) {
    return {
      data: local,
      sessions: localSessions,
      synced: false,
      error: new Error('Supabase is not configured; Study Planner data is saved in this browser only.'),
      focusError: localFocusError,
    }
  }

  const [tasksResult, plansResult, preferencesResult, remindersResult, sessionsResult] = await Promise.all([
    supabase.from('study_planner_tasks').select('*').eq('user_id', userId).order('scheduled_date').limit(5000),
    supabase.from('study_planner_plans').select('*').eq('user_id', userId).order('start_date', { ascending: false }).limit(500),
    supabase.from('study_planner_preferences').select('*').eq('user_id', userId).maybeSingle(),
    supabase.from('study_planner_reminders').select('*').eq('user_id', userId).limit(1000),
    includeFocusSessions
      ? supabase.from('focus_room_sessions').select('id,planner_task_id,started_at,actual_duration_seconds,session_type').eq('user_id', userId).eq('session_type', 'focus').order('started_at', { ascending: false }).limit(5000)
      : Promise.resolve({ data: [], error: null }),
  ])
  const coreError = tasksResult.error || plansResult.error || preferencesResult.error || remindersResult.error
  if (coreError) {
    return {
      data: local,
      sessions: localSessions,
      synced: false,
      error: new Error(`Study Planner could not sync with Supabase: ${coreError.message}`),
      focusError: sessionsResult.error
        ? new Error(`Focus Room study time is unavailable: ${sessionsResult.error.message}`)
        : localFocusError,
    }
  }

  const remoteTasks = (tasksResult.data || []).map(taskFromRow)
  const remotePlans = (plansResult.data || []).map(planFromRow)
  const deletedTasks = new Set(local.pendingTaskDeletes || [])
  const deletedPlans = new Set(local.pendingPlanDeletes || [])
  const tasks = mergeById(local.tasks.filter(task => !deletedTasks.has(task.id)), remoteTasks)
  const plans = mergeById(local.plans.filter(plan => !deletedPlans.has(plan.id)), remotePlans)
  const remotePreferences = preferencesResult.data
    ? preferencesFromRow(preferencesResult.data)
    : { ...DEFAULT_PLANNER_PREFERENCES }
  const preferences = Date.parse(local.preferences.updatedAt || '') > Date.parse(remotePreferences.updatedAt || '')
    ? local.preferences
    : remotePreferences
  const remoteReminders = (remindersResult.data || []).map(reminderFromRow)
  const reminderByTask = new Map(remoteReminders.map(reminder => [reminder.taskId, reminder]))
  for (const reminder of local.reminders || []) {
    const remote = reminderByTask.get(reminder.taskId)
    if (!remote || Date.parse(reminder.updatedAt || '') >= Date.parse(remote.updatedAt || '')) {
      reminderByTask.set(reminder.taskId, reminder)
    }
  }
  const reminders = [...reminderByTask.values()]
  const merged = {
    ...local,
    tasks: tasks.sort((left, right) => `${left.scheduledDate}T${left.startTime}`.localeCompare(`${right.scheduledDate}T${right.startTime}`)),
    plans,
    reminders,
    preferences,
  }

  const syncResults = []
  for (const task of merged.tasks) {
    const remote = remoteTasks.find(item => item.id === task.id)
    const shouldSync = !remote
      || Date.parse(task.updatedAt || '') > Date.parse(remote.updatedAt || '')
      || task.status !== remote.status
    if (shouldSync) {
      syncResults.push({ error: await syncPlannerTaskRecord(userId, task) })
    }
  }
  for (const plan of merged.plans) {
    const remote = remotePlans.find(item => item.id === plan.id)
    if (!remote || Date.parse(plan.updatedAt || '') > Date.parse(remote.updatedAt || '')) {
      syncResults.push(await supabase.from('study_planner_plans').upsert(planToRow(userId, plan), { onConflict: 'id' }))
    }
  }
  for (const taskId of local.pendingTaskDeletes || []) {
    syncResults.push(await supabase.from('study_planner_tasks').delete().eq('user_id', userId).eq('id', taskId))
  }
  for (const planId of local.pendingPlanDeletes || []) {
    syncResults.push(await supabase.from('study_planner_plans').delete().eq('user_id', userId).eq('id', planId))
  }
  if (Date.parse(local.preferences.updatedAt || '') > Date.parse(remotePreferences.updatedAt || '')) {
    syncResults.push(await supabase.from('study_planner_preferences').upsert(preferencesToRow(userId, local.preferences), { onConflict: 'user_id' }))
  }
  for (const reminder of local.reminders || []) {
    const task = merged.tasks.find(item => item.id === reminder.taskId)
    const remote = remoteReminders.find(item => item.taskId === reminder.taskId)
    if (task && (!remote || Date.parse(reminder.updatedAt || '') > Date.parse(remote.updatedAt || ''))) {
      syncResults.push(await supabase.from('study_planner_reminders').upsert(reminderToRow(userId, task, reminder), { onConflict: 'task_id' }))
    }
  }

  const syncError = syncResults.find(result => result.error)?.error
  if (!syncError) {
    merged.pendingTaskDeletes = []
    merged.pendingPlanDeletes = []
  }
  savePlannerLocalData(userId, merged)
  const sessionById = new Map([...localSessions, ...(sessionsResult.data || []).map(normalizeFocusRow)].map(session => [session.id, session]))
  return {
    data: merged,
    sessions: [...sessionById.values()],
    synced: !syncError,
    error: syncError ? new Error(`Your local Study Planner is available, but sync failed: ${syncError.message}`) : null,
    focusError: sessionsResult.error
      ? new Error(`Focus Room study time is unavailable: ${sessionsResult.error.message}`)
      : localFocusError,
  }
}

export async function persistPlannerTask(userId, task, reminder) {
  if (!supabase) throw new Error('Supabase is not configured; this task remains saved in this browser.')
  const taskError = await syncPlannerTaskRecord(userId, task)
  if (taskError) throw new Error(taskError.message)
  if (reminder) {
    const reminderResult = await supabase
      .from('study_planner_reminders')
      .upsert(reminderToRow(userId, task, reminder), { onConflict: 'task_id' })
    if (reminderResult.error) throw new Error(reminderResult.error.message)
  } else {
    const reminderResult = await supabase.from('study_planner_reminders').delete().eq('user_id', userId).eq('task_id', task.id)
    if (reminderResult.error) throw new Error(reminderResult.error.message)
  }
}

export async function deletePlannerTaskRemote(userId, taskId) {
  if (!supabase) throw new Error('Supabase is not configured; this task was removed from this browser only.')
  const { error } = await supabase.from('study_planner_tasks').delete().eq('user_id', userId).eq('id', taskId)
  if (error) throw new Error(error.message)
}

export async function persistPlannerPreferences(userId, preferences) {
  if (!supabase) throw new Error('Supabase is not configured; preferences remain saved in this browser.')
  const { error } = await supabase.from('study_planner_preferences').upsert(preferencesToRow(userId, preferences), { onConflict: 'user_id' })
  if (error) throw new Error(error.message)
}

export async function claimPlannerReminder(userId, reminder) {
  const key = `studymate-planner-reminder-delivered:${userId}:${reminder.taskId}:${reminder.reminderAt}`
  const localClaim = () => {
    if (window.localStorage.getItem(key)) return false
    window.localStorage.setItem(key, new Date().toISOString())
    return true
  }
  const locallyClaimed = navigator.locks?.request
    ? await navigator.locks.request(key, localClaim)
    : localClaim()
  if (!locallyClaimed) return { claimed: false, error: null }
  if (!supabase) return { claimed: true, error: null }

  const { data, error } = await supabase
    .from('study_planner_reminders')
    .update({ status: 'delivered', updated_at: new Date().toISOString() })
    .eq('user_id', userId)
    .eq('task_id', reminder.taskId)
    .eq('status', 'pending')
    .select('id')
    .maybeSingle()
  if (error) return { claimed: true, error: new Error(error.message) }
  return { claimed: Boolean(data), error: null }
}

export async function persistApprovedPlan(userId, plan, tasks) {
  if (!supabase) throw new Error('Supabase is not configured; the approved plan remains saved in this browser.')
  const planResult = await supabase.from('study_planner_plans').upsert(planToRow(userId, plan), { onConflict: 'id' })
  if (planResult.error) throw new Error(planResult.error.message)
  if (!tasks.length) return
  const taskErrors = []
  for (const task of tasks) {
    const error = await syncPlannerTaskRecord(userId, task)
    if (error) taskErrors.push(error)
  }
  if (taskErrors.length) {
    const taskCleanup = await supabase.from('study_planner_tasks')
      .delete()
      .eq('user_id', userId)
      .in('id', tasks.map(task => task.id))
    const rollback = await supabase.from('study_planner_plans').delete().eq('user_id', userId).eq('id', plan.id)
    const cleanupErrors = [taskCleanup.error, rollback.error].filter(Boolean).map(error => error.message)
    throw new Error(cleanupErrors.length
      ? `Plan tasks could not be saved (${taskErrors[0].message}); cleanup also failed (${cleanupErrors.join('; ')}).`
      : `Plan tasks could not be saved; the incomplete plan and its partial tasks were removed. ${taskErrors[0].message}`)
  }
}

export async function deletePlannerPlanRemote(userId, planId) {
  if (!supabase) throw new Error('Supabase is not configured; the plan was removed from this browser only.')
  const { error } = await supabase.from('study_planner_plans').delete().eq('user_id', userId).eq('id', planId)
  if (error) throw new Error(error.message)
}

export async function getPlannerTask(userId, taskId) {
  const local = readPlannerLocalData(userId).tasks.find(task => task.id === taskId)
  if (local || !supabase) return local || null
  const { data, error } = await supabase.from('study_planner_tasks').select('*').eq('user_id', userId).eq('id', taskId).maybeSingle()
  if (error) throw new Error(error.message)
  return data ? taskFromRow(data) : null
}

export function getPlannerTaskReminder(task) {
  if (!task || !Number.isInteger(task.reminderMinutes) || task.reminderMinutes < 0) return null
  const start = new Date(`${task.scheduledDate}T${task.startTime}:00`)
  if (Number.isNaN(start.getTime())) return null
  const reminderAt = new Date(start.getTime() - task.reminderMinutes * 60_000)
  const status = task.status === 'completed'
    ? 'completed'
    : reminderAt.getTime() <= Date.now()
      ? 'delivered'
      : 'pending'
  return {
    id: task.id,
    taskId: task.id,
    reminderAt: reminderAt.toISOString(),
    minutesBefore: task.reminderMinutes,
    notificationType: task.notificationType || 'in_app',
    status,
    updatedAt: task.updatedAt,
  }
}

export function taskEndMinutes(task) {
  const [hours, minutes] = String(task.startTime).split(':').map(Number)
  return hours * 60 + minutes + Number(task.durationMinutes)
}

export function getPlannerTaskActualSeconds(taskId, sessions) {
  return sessions
    .filter(session => session.plannerTaskId === taskId && session.sessionType === 'focus')
    .reduce((total, session) => total + Math.max(0, Number(session.actualSeconds) || 0), 0)
}
