import { isSupabaseConfigured, supabase } from '../auth/supabase'
import { calculateStreaks } from './achievementMath'

export const ACHIEVEMENT_CATEGORIES = [
  { id: 'streaks', label: 'Streaks' },
  { id: 'focus', label: 'Focus' },
  { id: 'practice', label: 'Practice' },
  { id: 'flashcards', label: 'Flashcards' },
  { id: 'mistakes', label: 'Mistake Book' },
  { id: 'exam', label: 'Exam Preparation' },
  { id: 'consistency', label: 'Consistency' },
]

function localDateKey(value, timeZone) {
  const date = new Date(value)
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date)
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]))
  return `${values.year}-${values.month}-${values.day}`
}

function dateKeyForNow(timeZone) {
  return localDateKey(new Date(), timeZone)
}

function weekStartKey(dateKey) {
  const date = new Date(`${dateKey}T12:00:00Z`)
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7))
  return date.toISOString().slice(0, 10)
}

function shiftDateKey(dateKey, days) {
  const date = new Date(`${dateKey}T12:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

function errorWithMigration(error) {
  if (error?.code === 'PGRST202' || error?.code === 'PGRST205' || error?.code === '42P01') {
    return new Error('Achievements need their database migration. Apply supabase/migrations/20261201142700_achievements.sql, then reload this page.')
  }
  return new Error(error?.message || 'Achievements could not be loaded.')
}

async function loadRows(userId) {
  const results = await Promise.all([
    supabase.from('achievement_profiles').select('*').eq('user_id', userId).maybeSingle(),
    supabase.from('achievement_levels').select('*').order('level'),
    supabase.from('achievement_definitions').select('*').eq('active', true).order('category').order('name'),
    supabase.from('student_achievements').select('*').eq('user_id', userId),
    supabase.from('achievement_challenges').select('*').eq('user_id', userId).order('period_start', { ascending: false }),
    supabase.from('achievement_xp_transactions').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(100),
  ])
  const failed = results.find(result => result.error)
  if (failed) throw errorWithMigration(failed.error)
  return results.map(result => result.data)
}

async function loadAllOwnedRows(table, userId, columns, orderColumn) {
  const pageSize = 1000
  const allRows = []
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase.from(table)
      .select(columns)
      .eq('user_id', userId)
      .order(orderColumn, { ascending: false })
      .order('id', { ascending: false })
      .range(offset, offset + pageSize - 1)
    if (error) throw errorWithMigration(error)
    allRows.push(...(data || []))
    if (!data || data.length < pageSize) return allRows
  }
}

export async function loadAchievements(userId) {
  if (!userId) throw new Error('Sign in to view your achievements.')
  if (!isSupabaseConfigured || !supabase) {
    throw new Error('Supabase authentication is not configured. Achievement XP and badges require your account database.')
  }

  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  const { error: refreshError } = await supabase.rpc('refresh_my_achievement_progress', { p_time_zone: timeZone })
  if (refreshError) throw errorWithMigration(refreshError)

  const [baseRows, activityEvents, focusSessions] = await Promise.all([
    loadRows(userId),
    loadAllOwnedRows(
      'achievement_activity_events',
      userId,
      'id,event_type,activity,source_key,title,xp_earned,occurred_at',
      'occurred_at',
    ),
    loadAllOwnedRows(
      'achievement_focus_sessions',
      userId,
      'id,planned_seconds,started_at,ended_at,status',
      'started_at',
    ),
  ])
  const [profile, levels, definitions, studentAchievements, challenges, transactions] = baseRows

  const nowKey = dateKeyForNow(timeZone)
  const verifiedEvents = activityEvents.filter(event => event.event_type === 'activity')
  const completedFocusSessions = focusSessions.filter(session => session.status === 'completed')
  const activityDates = verifiedEvents.map(event => localDateKey(event.occurred_at, timeZone))
  const streaks = calculateStreaks(activityDates, nowKey)
  const focusSeconds = completedFocusSessions.reduce((total, session) => total + Number(session.planned_seconds || 0), 0)
  const weeklyTaskCounts = new Map()
  for (const event of verifiedEvents.filter(item => item.activity === 'planner_task')) {
    const week = weekStartKey(localDateKey(event.occurred_at, timeZone))
    weeklyTaskCounts.set(week, (weeklyTaskCounts.get(week) || 0) + 1)
  }

  const today = nowKey
  const currentWeek = weekStartKey(nowKey)
  const previousWeek = shiftDateKey(currentWeek, -7)
  const currentChallenges = challenges.filter(challenge => (
    challenge.period_type === 'daily'
      ? challenge.period_start === today
      : challenge.period_start === currentWeek
  ))
  const awardMap = new Map(studentAchievements.map(award => [award.achievement_id, award]))
  const availableLevels = levels.map(level => ({
    level: level.level,
    title: level.title,
    xp: level.required_xp,
  }))
  const currentLevel = profile?.current_level || 1
  const nextLevel = availableLevels.find(level => level.level > currentLevel) || null
  const currentLevelInfo = availableLevels.find(level => level.level === currentLevel) || availableLevels[0]
  const currentXp = Number(profile?.total_xp || 0)
  const focusThisWeek = completedFocusSessions.filter(session => {
    const date = localDateKey(session.started_at, timeZone)
    return date >= currentWeek && date <= nowKey
  }).length
  const focusLastWeek = completedFocusSessions.filter(session => {
    const date = localDateKey(session.started_at, timeZone)
    return date >= previousWeek && date < currentWeek
  }).length
  const tasksThisWeek = verifiedEvents.filter(event => {
    if (event.activity !== 'planner_task') return false
    const date = localDateKey(event.occurred_at, timeZone)
    return date >= currentWeek && date <= nowKey
  }).length
  const tasksLastWeek = verifiedEvents.filter(event => {
    if (event.activity !== 'planner_task') return false
    const date = localDateKey(event.occurred_at, timeZone)
    return date >= previousWeek && date < currentWeek
  }).length

  return {
    profile: {
      totalXp: currentXp,
      level: currentLevel,
      levelTitle: currentLevelInfo.title,
      lastSeenLevel: profile?.last_seen_level || 1,
      xpForCurrentLevel: currentLevelInfo.xp,
      xpForNextLevel: nextLevel?.xp ?? null,
      nextLevelTitle: nextLevel?.title ?? null,
      levelProgress: nextLevel
        ? Math.min(100, Math.round(((currentXp - currentLevelInfo.xp) / (nextLevel.xp - currentLevelInfo.xp)) * 100))
        : 100,
    },
    definitions: definitions.map(definition => ({
      ...definition,
      award: awardMap.get(definition.id) || null,
    })),
    challenges: currentChallenges,
    events: activityEvents.slice(0, 100),
    transactions,
    stats: {
      focusSessions: completedFocusSessions.length,
      focus45Minutes: completedFocusSessions.filter(session => Number(session.planned_seconds) >= 2700).length,
      focusHours: focusSeconds / 3600,
      totalFocusSeconds: focusSeconds,
      longestFocusSeconds: completedFocusSessions.reduce((longest, session) => Math.max(longest, Number(session.planned_seconds)), 0),
      plannerTasks: verifiedEvents.filter(event => event.activity === 'planner_task').length,
      activeDays: new Set(activityDates).size,
      currentStreak: streaks.current,
      longestStreak: streaks.longest,
      mostTasksInWeek: Math.max(0, ...weeklyTaskCounts.values()),
      focusThisWeek,
      focusLastWeek,
      tasksThisWeek,
      tasksLastWeek,
    },
    timeZone,
  }
}

export async function acknowledgeAchievementNotice({ achievementId = null, level = null }) {
  if (!supabase) throw new Error('Supabase is not configured.')
  const { error } = await supabase.rpc('acknowledge_achievement_notice', {
    p_achievement_id: achievementId,
    p_level: level,
  })
  if (error) throw errorWithMigration(error)
}

