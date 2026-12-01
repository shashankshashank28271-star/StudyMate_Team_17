import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity, AlarmClock, ArrowRight, Bell, BookOpen, Check, CheckCircle2,
  ChevronDown, Circle, Clock3, Coffee, Expand, Flame, Headphones, Leaf,
  ListChecks, Maximize, Music2, Pause, Pencil, Play, Plus, RotateCcw,
  Save, Settings2, SkipForward, Sparkles, Target, Trash2, Volume2,
  VolumeX, Waves, Wind, X,
} from 'lucide-react'
import StudyBuddyMascot from './StudyBuddyMascot'
import { FocusRoomAudio } from '../services/focusRoomAudio'
import { getPlannerTask } from '../services/studyPlanner'
import {
  AMBIENT_SOUNDS,
  createEmptyFocusData,
  createFocusId,
  calculateFocusStatistics,
  closeVerifiedAchievementFocus,
  DEFAULT_FOCUS_PREFERENCES,
  deleteFocusRoomTask,
  formatFocusDuration,
  loadFocusRoomData,
  readFocusRoomLocalData,
  startVerifiedAchievementFocus,
  saveFocusRoomLocalData,
  saveFocusRoomPreferences,
  saveFocusRoomSession,
  saveFocusRoomTask,
  TIMER_PRESETS,
  TIMER_SOUNDS,
} from '../services/focusRoom'

const SESSION_LABELS = {
  focus: 'Focus session',
  short_break: 'Short break',
  long_break: 'Long break',
}

const BREAK_IDEAS = {
  short_break: ['Stretch for a few minutes', 'Drink some water', 'Rest your eyes', 'Take a few deep breaths'],
  long_break: ['Take a short walk', 'Have a healthy snack', 'Relax away from the screen', 'Get ready for your next study block'],
}

function getGreeting(hour = new Date().getHours()) {
  if (hour < 12) return 'Good morning'
  if (hour < 18) return 'Good afternoon'
  return 'Good evening'
}

function getDurationSeconds(preferences, mode) {
  if (mode === 'short_break') return preferences.shortBreakMinutes * 60
  if (mode === 'long_break') return preferences.longBreakMinutes * 60
  return preferences.focusMinutes * 60
}

function createIdleTimer(mode, preferences) {
  const duration = getDurationSeconds(preferences, mode)
  return {
    mode,
    status: 'idle',
    remainingSeconds: duration,
    plannedSeconds: duration,
    activeSeconds: 0,
    deadline: null,
    sessionId: null,
    startedAt: null,
    nextMode: null,
  }
}

function remainingAt(timer, now = Date.now()) {
  if (timer.status !== 'running' || !timer.deadline) return timer.remainingSeconds
  return Math.max(0, Math.ceil((timer.deadline - now) / 1000))
}

function formatClock(seconds) {
  const safe = Math.max(0, Math.floor(seconds))
  const hours = Math.floor(safe / 3600)
  const minutes = Math.floor((safe % 3600) / 60)
  const remainder = safe % 60
  if (hours) return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`
  return `${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`
}

function makeSessionId() {
  return createFocusId()
}

function formatDate(date) {
  return date.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })
}

function getTaskSessionCount(sessions, taskId) {
  if (!taskId) return 0
  return sessions.filter(session => (
    session.taskId === taskId
    && session.sessionType === 'focus'
    && session.completionStatus === 'completed'
  )).length
}

function getWeekday(dateKey) {
  return new Date(`${dateKey}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short' })
}

function getAmbientIcon(id) {
  if (id === 'rain') return Waves
  if (id === 'forest') return Leaf
  if (id === 'ocean') return Waves
  if (id === 'fireplace') return Flame
  if (id === 'wind') return Wind
  if (id === 'library') return BookOpen
  if (id === 'soft-instrumental') return Music2
  return Activity
}

function FocusProgressRing({ timer, progress }) {
  const radius = 108
  const circumference = 2 * Math.PI * radius
  return (
    <svg className="focus-timer-ring" viewBox="0 0 250 250" aria-hidden="true">
      <circle className="focus-ring-track" cx="125" cy="125" r={radius} />
      <circle
        className="focus-ring-progress"
        cx="125"
        cy="125"
        r={radius}
        strokeDasharray={circumference}
        strokeDashoffset={circumference * (1 - progress)}
      />
      <circle className={`focus-ring-center ${timer.mode !== 'focus' ? 'is-break' : ''}`} cx="125" cy="125" r="94" />
    </svg>
  )
}

export default function FocusRoomPage({ user }) {
  const userId = user?.id || ''
  const [linkedPlannerTaskId] = useState(() => new URLSearchParams(window.location.search).get('plannerTask') || '')
  const [initialData] = useState(() => {
    if (!userId) return { data: createEmptyFocusData(), error: 'Sign in to save Focus Room data to your account.' }
    try {
      return { data: readFocusRoomLocalData(userId), error: '' }
    } catch (error) {
      return {
        data: createEmptyFocusData(),
        error: error instanceof Error ? error.message : 'Saved Focus Room data could not be loaded.',
      }
    }
  })
  const [data, setData] = useState(initialData.data)
  const [timer, setTimer] = useState(() => initialData.data.timer || createIdleTimer('focus', initialData.data.preferences))
  const [loading, setLoading] = useState(Boolean(userId))
  const [readyUserId, setReadyUserId] = useState(userId)
  const [syncMessage, setSyncMessage] = useState(initialData.error)
  const [audioMessage, setAudioMessage] = useState('')
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [deepFocus, setDeepFocus] = useState(() => Boolean(
    initialData.data.preferences.deepFocusDefault
      || user?.user_metadata?.studymate_settings?.focus?.deepFocusDefault,
  ))
  const [activeTaskId, setActiveTaskId] = useState(initialData.data.activeTaskId || '')
  const [linkedPlannerTask, setLinkedPlannerTask] = useState(null)
  const [linkedPlannerTaskLoading, setLinkedPlannerTaskLoading] = useState(Boolean(linkedPlannerTaskId))
  const [activeAmbients, setActiveAmbients] = useState([])
  const [taskFormOpen, setTaskFormOpen] = useState(false)
  const [editingTaskId, setEditingTaskId] = useState('')
  const [taskError, setTaskError] = useState('')
  const [taskDraft, setTaskDraft] = useState({
    title: '',
    subject: '',
    topic: '',
    targetDurationMinutes: 25,
    targetSessions: 1,
  })
  const [settingsDraft, setSettingsDraft] = useState(DEFAULT_FOCUS_PREFERENCES)
  const [settingsError, setSettingsError] = useState('')
  const [notice, setNotice] = useState('')
  const [todayDate, setTodayDate] = useState(() => new Date())
  const timerRef = useRef(timer)
  const dataRef = useRef(data)
  const completedSessionIdsRef = useRef(new Set())
  const countdownSecondRef = useRef(null)
  const autoStartTimerRef = useRef(null)
  const preferenceSyncTimerRef = useRef(null)
  const [audio] = useState(() => new FocusRoomAudio())

  const localKey = `studymate-focus-room-v1:${userId}`
  const preferences = data.preferences || DEFAULT_FOCUS_PREFERENCES
  const selectedTask = data.tasks.find(task => task.id === activeTaskId) || null
  const stats = useMemo(
    () => calculateFocusStatistics(data.sessions, preferences),
    [data.sessions, preferences],
  )
  const todayLabel = formatDate(todayDate)
  const timerRemaining = remainingAt(timer)
  const timerProgress = timer.status === 'complete'
    ? 1
    : timer.plannedSeconds
      ? Math.min(1, Math.max(0, 1 - timerRemaining / timer.plannedSeconds))
      : 0
  const completedToday = data.sessions.filter(session => (
    session.sessionType === 'focus'
    && session.completionStatus === 'completed'
    && new Date(session.startedAt).toDateString() === todayDate.toDateString()
  )).length
  const mascotMood = timer.status === 'complete'
    ? 'celebrate'
    : timer.mode === 'focus' && timer.status === 'running'
      ? 'encouraging'
      : timer.mode !== 'focus'
        ? 'happy'
        : 'welcome'

  useEffect(() => {
    timerRef.current = timer
  }, [timer])

  useEffect(() => {
    dataRef.current = data
  }, [data])

  useEffect(() => {
    const interval = window.setInterval(() => setTodayDate(new Date()), 60_000)
    return () => window.clearInterval(interval)
  }, [])

  useEffect(() => {
    let active = true
    if (!userId) return () => { active = false }

    loadFocusRoomData(userId)
      .then(result => {
        if (!active) return
        setData(result.data)
        setActiveTaskId(result.data.activeTaskId || '')
        setTimer(result.data.timer || createIdleTimer('focus', result.data.preferences))
        setReadyUserId(userId)
        setSyncMessage(result.error?.message || 'Focus Room data is synced to your account.')
      })
      .catch(error => {
        if (!active) return
        setSyncMessage(error instanceof Error ? error.message : 'Focus Room data could not be loaded.')
        setReadyUserId(userId)
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => { active = false }
  }, [userId])

  useEffect(() => {
    let active = true
    if (!userId || !linkedPlannerTaskId) return () => { active = false }
    getPlannerTask(userId, linkedPlannerTaskId)
      .then(task => {
        if (!active) return
        setLinkedPlannerTask(task)
        setLinkedPlannerTaskLoading(false)
        if (!task) setSyncMessage('The linked Study Planner task no longer exists or is not available to this account.')
      })
      .catch(error => {
        if (!active) return
        setLinkedPlannerTaskLoading(false)
        setSyncMessage(`The linked Study Planner task could not be loaded: ${error.message}`)
      })
    return () => { active = false }
  }, [linkedPlannerTaskId, userId])

  useEffect(() => {
    if (!userId || readyUserId !== userId) return
    try {
      saveFocusRoomLocalData(userId, { ...data, activeTaskId, timer })
    } catch (error) {
      const message = error instanceof Error
        ? `Browser storage could not save your Focus Room data: ${error.message}`
        : 'Browser storage could not save your Focus Room data.'
      window.dispatchEvent(new CustomEvent('focus-room-storage-error', { detail: message }))
    }
  }, [userId, readyUserId, data, activeTaskId, timer])

  useEffect(() => {
    const handleStorageError = event => setSyncMessage(event.detail)
    window.addEventListener('focus-room-storage-error', handleStorageError)
    return () => window.removeEventListener('focus-room-storage-error', handleStorageError)
  }, [])

  useEffect(() => {
    if (!userId) return undefined
    const handleStorage = event => {
      if (event.key !== localKey || !event.newValue) return
      try {
        const update = JSON.parse(event.newValue)
        if (update?.version !== 1 || !update.data) return
        setData({ ...createEmptyFocusData(), ...update.data, preferences: { ...DEFAULT_FOCUS_PREFERENCES, ...update.data.preferences } })
        setActiveTaskId(update.data.activeTaskId || '')
        if (update.data.timer) setTimer(update.data.timer)
      } catch {
        setSyncMessage('Another Focus Room tab saved unreadable data. Reload the page to recover.')
      }
    }
    window.addEventListener('storage', handleStorage)
    return () => window.removeEventListener('storage', handleStorage)
  }, [localKey, userId])

  useEffect(() => () => {
    window.clearTimeout(autoStartTimerRef.current)
    window.clearTimeout(preferenceSyncTimerRef.current)
    audio.close()
  }, [audio])

  const updateTimer = useCallback(nextOrUpdate => {
    const current = timerRef.current
    const next = typeof nextOrUpdate === 'function' ? nextOrUpdate(current) : nextOrUpdate
    timerRef.current = next
    setTimer(next)
  }, [])

  const updateData = useCallback(nextOrUpdate => {
    const current = dataRef.current
    const next = typeof nextOrUpdate === 'function' ? nextOrUpdate(current) : nextOrUpdate
    dataRef.current = next
    setData(next)
  }, [])

  const persistSession = useCallback(session => {
    if (!session || session.actualSeconds < 1 || completedSessionIdsRef.current.has(session.id)) return
    completedSessionIdsRef.current.add(session.id)
    updateData(current => ({
      ...current,
      sessions: current.sessions.some(item => item.id === session.id)
        ? current.sessions
        : [session, ...current.sessions].slice(0, 5000),
    }))
    saveFocusRoomSession(userId, session)
      .then(() => setSyncMessage('Session saved to your StudyMate account.'))
      .catch(error => setSyncMessage(`Session is saved in this browser, but could not sync: ${error.message}`))
  }, [updateData, userId])

  const beginTimer = useCallback(async requestedMode => {
    const current = timerRef.current
    if (current.status === 'running') return
    const mode = requestedMode || (current.status === 'complete' ? current.nextMode : current.mode)
    if (!mode) return

    try {
      const persisted = readFocusRoomLocalData(userId).timer
      if (
        persisted?.status === 'running'
        && persisted.sessionId !== current.sessionId
        && remainingAt(persisted) > 0
      ) {
        updateTimer(persisted)
        setNotice('A Focus Room timer is already running in another tab. This tab has joined that timer.')
        return
      }
    } catch (error) {
      setSyncMessage(error instanceof Error ? error.message : 'The existing timer state could not be checked.')
    }

    if (preferences.soundEnabled) {
      try {
        await audio.prepare()
      } catch (error) {
        setAudioMessage(error instanceof Error ? error.message : 'Timer audio is unavailable in this browser.')
      }
    }
    const now = Date.now()
    const plannedSeconds = getDurationSeconds(preferences, mode)
    const sessionId = makeSessionId()
    if (mode === 'focus') {
      try {
        await startVerifiedAchievementFocus(sessionId, plannedSeconds)
      } catch (error) {
        setSyncMessage(`Focus timer started, but achievement tracking could not sync: ${error.message}`)
      }
    }
    const next = {
      mode,
      status: 'running',
      remainingSeconds: plannedSeconds,
      plannedSeconds,
      activeSeconds: 0,
      deadline: now + plannedSeconds * 1000,
      sessionId,
      startedAt: new Date(now).toISOString(),
      nextMode: null,
    }
    countdownSecondRef.current = null
    updateTimer(next)
    setNotice(`${SESSION_LABELS[mode]} started. You can pause any time.`)
  }, [audio, preferences, updateTimer, userId])

  const recordSession = useCallback((snapshot, completionStatus, actualSeconds) => {
    const selected = linkedPlannerTask ? null : dataRef.current.tasks.find(task => task.id === activeTaskId)
    persistSession({
      id: snapshot.sessionId,
      taskId: selected?.id || '',
      plannerTaskId: linkedPlannerTask?.id || '',
      sessionType: snapshot.mode,
      startedAt: snapshot.startedAt,
      endedAt: new Date().toISOString(),
      plannedSeconds: snapshot.plannedSeconds,
      actualSeconds: Math.min(snapshot.plannedSeconds, Math.max(0, actualSeconds)),
      completionStatus,
      subject: selected?.subject || linkedPlannerTask?.subject || '',
      topic: selected?.topic || linkedPlannerTask?.topic || '',
    })
  }, [activeTaskId, linkedPlannerTask, persistSession])

  const completeTimer = useCallback(snapshot => {
    if (!snapshot?.sessionId || completedSessionIdsRef.current.has(snapshot.sessionId)) return
    const settings = dataRef.current.preferences
    const completedFocus = dataRef.current.sessions.filter(session => (
      session.sessionType === 'focus' && session.completionStatus === 'completed'
    )).length
    let nextMode = 'focus'
    if (snapshot.mode === 'focus') {
      nextMode = (completedFocus + 1) % settings.sessionsBeforeLongBreak === 0 ? 'long_break' : 'short_break'
    }

    recordSession(snapshot, 'completed', snapshot.plannedSeconds)
    if (snapshot.mode === 'focus') {
      closeVerifiedAchievementFocus(snapshot.sessionId, true)
        .then(tracked => {
          if (tracked) setSyncMessage('Focus session verified. XP and achievement progress were updated.')
        })
        .catch(error => setSyncMessage(`Focus session saved, but achievement tracking could not sync: ${error.message}`))
    }
    const next = {
      ...snapshot,
      status: 'complete',
      remainingSeconds: 0,
      activeSeconds: snapshot.plannedSeconds,
      deadline: null,
      nextMode,
    }
    updateTimer(next)
    setNotice(snapshot.mode === 'focus' ? 'Focus session complete. Take a moment to reset.' : 'Break complete. You are ready for another focused block.')

    if (settings.soundEnabled && settings.completionSound && settings.timerSound !== 'none') {
      audio.playAlert(settings.timerSound).catch(error => setAudioMessage(error.message))
    }
    if (
      settings.notificationsEnabled
      && 'Notification' in window
      && Notification.permission === 'granted'
    ) {
      new Notification(`${SESSION_LABELS[snapshot.mode]} complete`, {
        body: snapshot.mode === 'focus' ? 'Your focus session is saved. Take a short break.' : 'Your break is over when you are ready.',
      })
    }

    const autoStart = snapshot.mode === 'focus' ? settings.autoStartBreaks : settings.autoStartFocus
    if (autoStart) {
      window.clearTimeout(autoStartTimerRef.current)
      autoStartTimerRef.current = window.setTimeout(() => beginTimer(nextMode), 900)
    }
  }, [audio, beginTimer, recordSession, updateTimer])

  useEffect(() => {
    if (timer.status !== 'running') return undefined
    const updateClock = () => {
      const current = timerRef.current
      if (current.status !== 'running') return
      const remainingSeconds = remainingAt(current)
      if (remainingSeconds <= 0) {
        completeTimer(current)
        return
      }
      if (
        preferences.soundEnabled
        && preferences.countdownSound
        && remainingSeconds <= 5
        && remainingSeconds > 0
        && countdownSecondRef.current !== remainingSeconds
      ) {
        countdownSecondRef.current = remainingSeconds
        audio.playCountdown().catch(error => setAudioMessage(error.message))
      }
      updateTimer({
        ...current,
        remainingSeconds,
        activeSeconds: Math.min(current.plannedSeconds, current.plannedSeconds - remainingSeconds),
      })
    }
    const interval = window.setInterval(updateClock, 1000)
    document.addEventListener('visibilitychange', updateClock)
    updateClock()
    return () => {
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', updateClock)
    }
  }, [timer.status, timer.sessionId, preferences.countdownSound, preferences.soundEnabled, completeTimer, audio, updateTimer])

  const pauseTimer = () => {
    const current = timerRef.current
    if (current.status !== 'running') return
    const remainingSeconds = remainingAt(current)
    updateTimer({
      ...current,
      status: 'paused',
      remainingSeconds,
      activeSeconds: Math.min(current.plannedSeconds, current.plannedSeconds - remainingSeconds),
      deadline: null,
    })
    setNotice('Timer paused. Your focus time is safely preserved.')
  }

  const resumeTimer = () => {
    const current = timerRef.current
    if (current.status !== 'paused') return
    const now = Date.now()
    updateTimer({
      ...current,
      status: 'running',
      deadline: now + current.remainingSeconds * 1000,
    })
    setNotice('Timer resumed.')
  }

  const resetTimer = () => {
    const current = timerRef.current
    if (current.status === 'running' || current.status === 'paused') {
      const remainingSeconds = remainingAt(current)
      recordSession(current, 'reset', current.plannedSeconds - remainingSeconds)
      if (current.mode === 'focus') {
        closeVerifiedAchievementFocus(current.sessionId, false)
          .catch(error => setSyncMessage(`Timer reset, but achievement tracking could not sync: ${error.message}`))
      }
    }
    window.clearTimeout(autoStartTimerRef.current)
    updateTimer(createIdleTimer(current.mode, dataRef.current.preferences))
    setNotice('Timer reset. Your saved focus time is retained.')
  }

  const skipTimer = () => {
    const current = timerRef.current
    if (current.status === 'complete') {
      beginTimer(current.nextMode)
      return
    }
    if (current.status === 'running' || current.status === 'paused') {
      const remainingSeconds = remainingAt(current)
      recordSession(current, 'skipped', current.plannedSeconds - remainingSeconds)
      if (current.mode === 'focus') {
        closeVerifiedAchievementFocus(current.sessionId, false)
          .catch(error => setSyncMessage(`Timer skipped, but achievement tracking could not sync: ${error.message}`))
      }
    }
    const nextMode = current.mode === 'focus' ? 'short_break' : 'focus'
    updateTimer(createIdleTimer(nextMode, dataRef.current.preferences))
    setNotice(`Skipped. ${SESSION_LABELS[nextMode]} is ready when you are.`)
  }

  const chooseMode = mode => {
    if (timerRef.current.status === 'running' || timerRef.current.status === 'paused') return
    updateTimer(createIdleTimer(mode, preferences))
  }

  const saveTask = async event => {
    event.preventDefault()
    const title = taskDraft.title.trim()
    if (!title) {
      setTaskError('Add a task title before saving.')
      return
    }
    if (title.length > 120 || taskDraft.subject.trim().length > 80 || taskDraft.topic.trim().length > 120) {
      setTaskError('Keep the title under 120 characters, subject under 80, and topic under 120.')
      return
    }
    const targetDurationMinutes = Number(taskDraft.targetDurationMinutes)
    const targetSessions = Number(taskDraft.targetSessions)
    if (!Number.isInteger(targetDurationMinutes) || targetDurationMinutes < 1 || targetDurationMinutes > 1440) {
      setTaskError('Target duration must be from 1 to 1440 minutes.')
      return
    }
    if (!Number.isInteger(targetSessions) || targetSessions < 1 || targetSessions > 50) {
      setTaskError('Target Pomodoro sessions must be from 1 to 50.')
      return
    }

    const existing = dataRef.current.tasks.find(task => task.id === editingTaskId)
    const now = new Date().toISOString()
    const task = {
      id: existing?.id || createFocusId(),
      title,
      subject: taskDraft.subject.trim(),
      topic: taskDraft.topic.trim(),
      targetDurationMinutes,
      targetSessions,
      completed: existing?.completed || false,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    }
    updateData(current => ({
      ...current,
      tasks: [task, ...current.tasks.filter(item => item.id !== task.id)],
      activeTaskId: task.id,
    }))
    setActiveTaskId(task.id)
    setTaskFormOpen(false)
    setEditingTaskId('')
    setTaskError('')
    setTaskDraft({ title: '', subject: '', topic: '', targetDurationMinutes: 25, targetSessions: 1 })
    try {
      await saveFocusRoomTask(userId, task)
      setSyncMessage('Task saved to your StudyMate account.')
    } catch (error) {
      setSyncMessage(`Task is saved in this browser, but could not sync: ${error.message}`)
    }
  }

  const editTask = task => {
    setEditingTaskId(task.id)
    setTaskDraft({
      title: task.title,
      subject: task.subject,
      topic: task.topic,
      targetDurationMinutes: task.targetDurationMinutes,
      targetSessions: task.targetSessions,
    })
    setTaskError('')
    setTaskFormOpen(true)
  }

  const removeTask = async task => {
    updateData(current => ({
      ...current,
      tasks: current.tasks.filter(item => item.id !== task.id),
      activeTaskId: current.activeTaskId === task.id ? '' : current.activeTaskId,
      pendingTaskDeletes: [...new Set([...(current.pendingTaskDeletes || []), task.id])],
    }))
    if (activeTaskId === task.id) setActiveTaskId('')
    try {
      await deleteFocusRoomTask(userId, task.id)
      updateData(current => ({ ...current, pendingTaskDeletes: current.pendingTaskDeletes.filter(id => id !== task.id) }))
      setSyncMessage('Task deleted from your StudyMate account.')
    } catch (error) {
      setSyncMessage(`Task was removed from this browser, but could not sync: ${error.message}`)
    }
  }

  const toggleTaskComplete = async task => {
    const updated = { ...task, completed: !task.completed, updatedAt: new Date().toISOString() }
    updateData(current => ({ ...current, tasks: current.tasks.map(item => item.id === task.id ? updated : item) }))
    try {
      await saveFocusRoomTask(userId, updated)
      setNotice(updated.completed ? 'Task complete. Nice work.' : 'Task marked as active again.')
    } catch (error) {
      setSyncMessage(`Task update is saved in this browser, but could not sync: ${error.message}`)
    }
  }

  const schedulePreferenceSync = nextPreferences => {
    updateData(current => ({ ...current, preferences: nextPreferences }))
    window.clearTimeout(preferenceSyncTimerRef.current)
    preferenceSyncTimerRef.current = window.setTimeout(() => {
      saveFocusRoomPreferences(userId, nextPreferences)
        .then(() => setSyncMessage('Focus Room preferences saved to your account.'))
        .catch(error => setSyncMessage(`Preferences are saved in this browser, but could not sync: ${error.message}`))
    }, 450)
  }

  const updateLivePreference = (key, value) => {
    const next = { ...preferences, [key]: value, updatedAt: new Date().toISOString() }
    schedulePreferenceSync(next)
    if (key === 'ambientVolume') audio.setAmbientVolume(value)
    if (key === 'soundEnabled') audio.setMuted(!value)
  }

  const saveSettings = async event => {
    event.preventDefault()
    const numericRules = [
      ['focusMinutes', 'Focus duration', 1, 180],
      ['shortBreakMinutes', 'Short break', 1, 60],
      ['longBreakMinutes', 'Long break', 1, 120],
      ['sessionsBeforeLongBreak', 'Sessions before long break', 1, 12],
      ['dailyGoalMinutes', 'Daily focus goal', 1, 1440],
      ['weeklyGoalHours', 'Weekly focus goal', 1, 168],
      ['targetSessions', 'Pomodoro goal', 1, 50],
    ]
    for (const [key, label, min, max] of numericRules) {
      const value = Number(settingsDraft[key])
      if (!Number.isInteger(value) || value < min || value > max) {
        setSettingsError(`${label} must be a whole number between ${min} and ${max}.`)
        return
      }
    }
    if (!TIMER_SOUNDS.some(sound => sound.id === settingsDraft.timerSound)) {
      setSettingsError('Choose a supported timer alert.')
      return
    }

    const nextPreferences = {
      ...settingsDraft,
      focusMinutes: Number(settingsDraft.focusMinutes),
      shortBreakMinutes: Number(settingsDraft.shortBreakMinutes),
      longBreakMinutes: Number(settingsDraft.longBreakMinutes),
      sessionsBeforeLongBreak: Number(settingsDraft.sessionsBeforeLongBreak),
      dailyGoalMinutes: Number(settingsDraft.dailyGoalMinutes),
      weeklyGoalHours: Number(settingsDraft.weeklyGoalHours),
      targetSessions: Number(settingsDraft.targetSessions),
      updatedAt: new Date().toISOString(),
    }
    updateData(current => ({ ...current, preferences: nextPreferences }))
    if (timerRef.current.status !== 'running' && timerRef.current.status !== 'paused') {
      updateTimer(createIdleTimer(timerRef.current.mode, nextPreferences))
    }
    setSettingsError('')
    setSettingsOpen(false)
    try {
      await saveFocusRoomPreferences(userId, nextPreferences)
      setSyncMessage('Focus Room preferences saved to your StudyMate account.')
    } catch (error) {
      setSyncMessage(`Preferences are saved in this browser, but could not sync: ${error.message}`)
    }
  }

  const selectPreset = minutes => {
    setSettingsDraft(current => ({ ...current, focusMinutes: minutes }))
    setSettingsError('')
  }

  const previewAlert = async sound => {
    if (!preferences.soundEnabled) {
      setAudioMessage('Unmute Focus Sounds to preview the alert.')
      return
    }
    try {
      await audio.playAlert(sound)
      setAudioMessage(`${TIMER_SOUNDS.find(item => item.id === sound)?.label || 'Timer sound'} preview playing.`)
    } catch (error) {
      setAudioMessage(error instanceof Error ? error.message : 'The timer sound could not be played.')
    }
  }

  const toggleAmbient = async soundId => {
    if (activeAmbients.includes(soundId)) {
      audio.stopAmbient(soundId)
      setActiveAmbients(current => current.filter(id => id !== soundId))
      return
    }
    if (!preferences.soundEnabled) {
      setAudioMessage('Unmute Focus Sounds before starting an ambient sound.')
      return
    }
    try {
      await audio.startAmbient(soundId, preferences.ambientVolume)
      setActiveAmbients(current => [...current, soundId])
      updateLivePreference('favoriteAmbient', soundId)
      setAudioMessage(`${AMBIENT_SOUNDS.find(item => item.id === soundId)?.label || 'Ambient sound'} is playing. Use Stop to turn it off.`)
    } catch (error) {
      setAudioMessage(error instanceof Error ? error.message : 'This ambient sound could not be started.')
    }
  }

  const stopAllAmbient = () => {
    activeAmbients.forEach(soundId => audio.stopAmbient(soundId))
    setActiveAmbients([])
    setAudioMessage('All ambient sounds stopped.')
  }

  const toggleNotifications = async () => {
    if (!('Notification' in window)) {
      setNotice('Browser notifications are not supported here. The timer will still complete normally.')
      return
    }
    if (preferences.notificationsEnabled) {
      updateLivePreference('notificationsEnabled', false)
      setNotice('Focus Room notifications turned off.')
      return
    }
    try {
      const permission = Notification.permission === 'default'
        ? await Notification.requestPermission()
        : Notification.permission
      if (permission !== 'granted') {
        updateLivePreference('notificationsEnabled', false)
        setNotice(permission === 'denied' ? 'Notifications are blocked in browser settings.' : 'Notification permission was not granted.')
        return
      }
      updateLivePreference('notificationsEnabled', true)
      setNotice('Browser notifications enabled for completed sessions.')
    } catch (error) {
      setNotice(error instanceof Error ? `Notification permission failed: ${error.message}` : 'Notification permission could not be requested.')
    }
  }

  const requestFullscreen = async () => {
    if (!document.documentElement.requestFullscreen) {
      setNotice('Browser fullscreen is not supported on this device.')
      return
    }
    try {
      await document.documentElement.requestFullscreen()
    } catch (error) {
      setNotice(error instanceof Error ? `Fullscreen could not be entered: ${error.message}` : 'Fullscreen could not be entered.')
    }
  }

  const exitDeepFocus = async () => {
    setDeepFocus(false)
    if (document.fullscreenElement && document.exitFullscreen) {
      try {
        await document.exitFullscreen()
      } catch (error) {
        setNotice(error instanceof Error ? `Fullscreen could not be closed: ${error.message}` : 'Fullscreen could not be closed.')
      }
    }
  }

  const todayFocusLabel = formatFocusDuration(stats.todaySeconds)
  const focusCompleteCount = data.sessions.filter(session => (
    session.sessionType === 'focus' && session.completionStatus === 'completed'
  )).length
  const sessionPosition = focusCompleteCount % preferences.sessionsBeforeLongBreak || preferences.sessionsBeforeLongBreak
  const dayProgressTitle = stats.todayPercent >= 100
    ? 'Daily focus goal reached. Take a moment to be proud of your work.'
    : stats.todaySeconds
      ? 'Every focused minute adds up. Continue whenever you are ready.'
      : 'Your first focused minute counts. Start whenever you feel ready.'
  const breakIdeas = BREAK_IDEAS[timer.mode] || []

  const timerPanel = (
    <section className={`focus-timer-panel ${deepFocus ? 'is-expanded' : ''}`} aria-label="Pomodoro timer">
      <div className="focus-timer-heading">
        <div>
          <span className="focus-eyebrow"><AlarmClock size={14} /> FOCUS TIMER</span>
          <h2>{SESSION_LABELS[timer.mode]}</h2>
        </div>
        {!deepFocus && (
          <button type="button" className="focus-icon-button" onClick={() => setDeepFocus(true)} aria-label="Enter deep focus mode" title="Deep focus mode">
            <Expand size={18} />
          </button>
        )}
      </div>

      <div className="focus-mode-tabs" role="group" aria-label="Choose session type">
        {Object.entries(SESSION_LABELS).map(([mode, label]) => (
          <button
            type="button"
            className={timer.mode === mode ? 'is-active' : ''}
            key={mode}
            onClick={() => chooseMode(mode)}
            disabled={timer.status === 'running' || timer.status === 'paused'}
          >
            {label}
          </button>
        ))}
      </div>

      <div className={`focus-countdown ${timer.status === 'running' ? 'is-running' : ''} ${timer.status === 'complete' ? 'is-complete' : ''}`}>
        <FocusProgressRing timer={timer} progress={timerProgress} />
        <div className="focus-countdown-copy">
          <span className="focus-cycle-label">{timer.mode === 'focus' ? `FOCUS ${sessionPosition} OF ${preferences.sessionsBeforeLongBreak}` : 'REST AND RESET'}</span>
          <strong aria-live="off">{formatClock(timerRemaining)}</strong>
          <span className="focus-timer-status">
            {timer.status === 'running' ? 'Staying in the moment' : timer.status === 'paused' ? 'Paused' : timer.status === 'complete' ? 'Session complete' : 'Ready when you are'}
          </span>
        </div>
      </div>

      <div className="focus-timer-controls">
        {timer.status === 'running' ? (
          <button type="button" className="focus-primary-button" onClick={pauseTimer}><Pause size={17} /> Pause</button>
        ) : timer.status === 'paused' ? (
          <button type="button" className="focus-primary-button" onClick={resumeTimer}><Play size={17} /> Resume</button>
        ) : (
          <button type="button" className="focus-primary-button" onClick={() => beginTimer()} disabled={linkedPlannerTaskLoading || Boolean(linkedPlannerTaskId && !linkedPlannerTask)}>
            <Play size={17} /> {timer.status === 'complete' ? `Start ${SESSION_LABELS[timer.nextMode]?.toLowerCase() || 'next session'}` : `Start ${timer.mode === 'focus' ? 'focus' : 'break'}`}
          </button>
        )}
        <button type="button" className="focus-secondary-button" onClick={resetTimer} disabled={timer.status === 'idle'}><RotateCcw size={16} /> Reset</button>
        <button type="button" className="focus-secondary-button" onClick={skipTimer}><SkipForward size={16} /> Skip</button>
      </div>

      <div className="focus-session-cycle" aria-label={`${focusCompleteCount} completed focus sessions`}>
        {Array.from({ length: preferences.sessionsBeforeLongBreak }, (_, index) => (
          <span className={index < (focusCompleteCount % preferences.sessionsBeforeLongBreak) ? 'is-complete' : ''} key={index} aria-hidden="true"><Circle size={12} fill="currentColor" /></span>
        ))}
        <small>{focusCompleteCount} focus sessions completed</small>
      </div>

      {linkedPlannerTask ? (
        <div className="focus-task-select focus-planner-task-link">
          <span><Target size={14} /> Linked Study Planner task</span>
          <strong>{linkedPlannerTask.title}</strong>
          <small>{[linkedPlannerTask.subject, linkedPlannerTask.topic].filter(Boolean).join(' · ')}</small>
        </div>
      ) : linkedPlannerTaskId ? (
        <p className="focus-task-select focus-planner-task-link" role="status">
          {linkedPlannerTaskLoading ? 'Loading linked Study Planner task…' : 'The linked Study Planner task is unavailable.'}
        </p>
      ) : (
        <label className="focus-task-select">
          <span><Target size={14} /> What are you focusing on?</span>
          <select
            value={activeTaskId}
            onChange={event => {
              setActiveTaskId(event.target.value)
              updateData(current => ({ ...current, activeTaskId: event.target.value }))
            }}
            disabled={timer.status === 'running'}
          >
            <option value="">Choose a task (optional)</option>
            {data.tasks.filter(task => !task.completed).map(task => (
              <option value={task.id} key={task.id}>{task.title}{task.subject ? ` · ${task.subject}` : ''}</option>
            ))}
          </select>
        </label>
      )}

      {timer.mode !== 'focus' && breakIdeas.length > 0 && (
        <div className="focus-break-ideas">
          <span><Coffee size={15} /> A gentle break idea</span>
          <p>{breakIdeas[stats.completedSessions % breakIdeas.length]}</p>
        </div>
      )}
    </section>
  )

  if (loading) {
    return (
      <div className="focus-room-loading" role="status">
        <span className="focus-loading-mark"><Headphones size={22} /></span>
        <span>Preparing your Focus Room...</span>
      </div>
    )
  }

  return deepFocus ? (
    <main className="focus-room-deep">
      <header className="focus-deep-header">
        <div className="focus-brand-mark"><Headphones size={19} /></div>
        <div><strong>Deep Focus</strong><small>{selectedTask?.title || 'One thing at a time'}</small></div>
        <div className="focus-deep-actions">
          <button type="button" className="focus-icon-button" onClick={requestFullscreen} aria-label="Enter browser fullscreen" title="Enter browser fullscreen"><Maximize size={17} /></button>
          <button type="button" className="focus-secondary-button" onClick={exitDeepFocus}><X size={16} /> Exit focus mode</button>
        </div>
      </header>
      {notice && <p className="focus-room-notice" role="status">{notice}</p>}
      {timerPanel}
      <div className="focus-deep-soundbar">
        <button type="button" className="focus-sound-toggle" onClick={() => updateLivePreference('soundEnabled', !preferences.soundEnabled)}>
          {preferences.soundEnabled ? <Volume2 size={17} /> : <VolumeX size={17} />}
          {preferences.soundEnabled ? 'Mute sounds' : 'Unmute sounds'}
        </button>
        <label><span>Ambient volume</span><input type="range" min="0" max="100" value={preferences.ambientVolume} onChange={event => updateLivePreference('ambientVolume', Number(event.target.value))} /></label>
        <button type="button" className="focus-secondary-button" onClick={stopAllAmbient}>Stop ambience</button>
      </div>
    </main>
  ) : (
    <main className="focus-room-page">
      <header className="focus-room-page-heading">
        <div>
          <span className="focus-eyebrow"><Sparkles size={14} /> YOUR CALM STUDY SPACE</span>
          <h1>Focus Room</h1>
          <p>Your space. Your goals. Your focus.</p>
        </div>
        <div className="focus-heading-actions">
          <span className="focus-today-date"><Clock3 size={15} /> {todayLabel}</span>
          <button type="button" className="focus-secondary-button" onClick={() => { setSettingsDraft({ ...preferences }); setSettingsError(''); setSettingsOpen(open => !open) }}>
            <Settings2 size={16} /> {settingsOpen ? 'Close settings' : 'Timer settings'} <ChevronDown size={14} />
          </button>
        </div>
      </header>

      <section className="focus-welcome-panel">
        <div className="focus-welcome-copy">
          <span className="focus-welcome-label"><Sparkles size={14} /> {getGreeting(todayDate.getHours())}</span>
          <h2>Make room for what matters.</h2>
          <p>{dayProgressTitle}</p>
          <div className="focus-welcome-metrics">
            <span><strong>{todayFocusLabel}</strong><small>focused today</small></span>
            <span><strong>{completedToday}</strong><small>sessions completed</small></span>
            <span><strong>{stats.currentStreak} days</strong><small>current focus streak</small></span>
          </div>
        </div>
        <div className="focus-welcome-decoration" aria-hidden="true"><span /><i /><b /></div>
        <StudyBuddyMascot mood={mascotMood} />
      </section>

      {syncMessage && (
        <div className={`focus-room-sync ${syncMessage.includes('could not') || syncMessage.includes('not installed') || syncMessage.includes('not configured') ? 'is-warning' : ''}`} role="status">
          <span>{syncMessage}</span>
        </div>
      )}
      {notice && <p className="focus-room-notice" role="status">{notice}</p>}

      {settingsOpen && (
        <section className="focus-settings-panel" aria-labelledby="focus-settings-title">
          <header className="focus-section-heading">
            <div><span className="focus-eyebrow">PERSONALISE YOUR ROUTINE</span><h2 id="focus-settings-title">Timer settings</h2></div>
            <button type="button" className="focus-icon-button" onClick={() => setSettingsOpen(false)} aria-label="Close timer settings"><X size={17} /></button>
          </header>
          <form onSubmit={saveSettings}>
            <div className="focus-presets">
              <span>Focus presets</span>
              <div>{TIMER_PRESETS.map(preset => (
                <button type="button" key={preset.minutes} className={Number(settingsDraft.focusMinutes) === preset.minutes ? 'is-selected' : ''} onClick={() => selectPreset(preset.minutes)}>
                  {preset.label}
                </button>
              ))}</div>
            </div>
            <div className="focus-settings-grid">
              <label>Focus duration (minutes)<input type="number" min="1" max="180" value={settingsDraft.focusMinutes} onChange={event => setSettingsDraft(current => ({ ...current, focusMinutes: event.target.value }))} /></label>
              <label>Short break (minutes)<input type="number" min="1" max="60" value={settingsDraft.shortBreakMinutes} onChange={event => setSettingsDraft(current => ({ ...current, shortBreakMinutes: event.target.value }))} /></label>
              <label>Long break (minutes)<input type="number" min="1" max="120" value={settingsDraft.longBreakMinutes} onChange={event => setSettingsDraft(current => ({ ...current, longBreakMinutes: event.target.value }))} /></label>
              <label>Focus sessions before long break<input type="number" min="1" max="12" value={settingsDraft.sessionsBeforeLongBreak} onChange={event => setSettingsDraft(current => ({ ...current, sessionsBeforeLongBreak: event.target.value }))} /></label>
              <label>Daily focus goal (minutes)<input type="number" min="1" max="1440" value={settingsDraft.dailyGoalMinutes} onChange={event => setSettingsDraft(current => ({ ...current, dailyGoalMinutes: event.target.value }))} /></label>
              <label>Weekly focus goal (hours)<input type="number" min="1" max="168" value={settingsDraft.weeklyGoalHours} onChange={event => setSettingsDraft(current => ({ ...current, weeklyGoalHours: event.target.value }))} /></label>
              <label>Daily Pomodoro target<input type="number" min="1" max="50" value={settingsDraft.targetSessions} onChange={event => setSettingsDraft(current => ({ ...current, targetSessions: event.target.value }))} /></label>
              <label>Timer alert
                <select value={settingsDraft.timerSound} onChange={event => setSettingsDraft(current => ({ ...current, timerSound: event.target.value }))}>
                  {TIMER_SOUNDS.map(sound => <option value={sound.id} key={sound.id}>{sound.label}</option>)}
                </select>
              </label>
            </div>
            <div className="focus-settings-toggles">
              <label><input type="checkbox" checked={settingsDraft.autoStartBreaks} onChange={event => setSettingsDraft(current => ({ ...current, autoStartBreaks: event.target.checked }))} /><span>Auto-start breaks after focus</span></label>
              <label><input type="checkbox" checked={settingsDraft.autoStartFocus} onChange={event => setSettingsDraft(current => ({ ...current, autoStartFocus: event.target.checked }))} /><span>Auto-start focus after breaks</span></label>
              <label><input type="checkbox" checked={settingsDraft.countdownSound} onChange={event => setSettingsDraft(current => ({ ...current, countdownSound: event.target.checked }))} /><span>Gentle final 5-second countdown</span></label>
              <label><input type="checkbox" checked={settingsDraft.completionSound} onChange={event => setSettingsDraft(current => ({ ...current, completionSound: event.target.checked }))} /><span>Play a sound when a session ends</span></label>
            </div>
            <div className="focus-alert-previews">
              <span>Preview alert sounds</span>
              <div>{TIMER_SOUNDS.map(sound => (
                <button type="button" key={sound.id} onClick={() => previewAlert(sound.id)} disabled={sound.id === 'none'}>
                  <Play size={12} /> {sound.label}
                </button>
              ))}</div>
            </div>
            <div className="focus-notification-row">
              <span><Bell size={15} /> Browser completion notifications</span>
              <button type="button" className={preferences.notificationsEnabled ? 'is-enabled' : ''} onClick={toggleNotifications}>
                {preferences.notificationsEnabled ? 'Enabled' : 'Enable'}
              </button>
            </div>
            {settingsError && <p className="focus-form-error" role="alert">{settingsError}</p>}
            <div className="focus-settings-actions">
              <button type="button" className="focus-secondary-button" onClick={() => setSettingsOpen(false)}>Cancel</button>
              <button type="submit" className="focus-primary-button"><Save size={15} /> Save settings</button>
            </div>
          </form>
        </section>
      )}

      <section className="focus-summary-grid" aria-label="Focus summary">
        <article className="focus-summary-card">
          <span className="focus-summary-icon"><Clock3 size={17} /></span>
          <div><small>Today&apos;s focus</small><strong>{formatFocusDuration(stats.todaySeconds)}</strong><span>of {formatFocusDuration(stats.dailyGoalSeconds)} daily goal</span></div>
          <div className="focus-summary-progress" role="progressbar" aria-label="Daily focus goal" aria-valuenow={stats.todayPercent} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${stats.todayPercent}%` }} /></div>
        </article>
        <article className="focus-summary-card">
          <span className="focus-summary-icon"><CheckCircle2 size={17} /></span>
          <div><small>Completed sessions</small><strong>{stats.completedSessions}</strong><span>{stats.targetSessions} Pomodoros is your daily target</span></div>
        </article>
        <article className="focus-summary-card">
          <span className="focus-summary-icon"><Flame size={17} /></span>
          <div><small>Focus streak</small><strong>{stats.currentStreak} {stats.currentStreak === 1 ? 'day' : 'days'}</strong><span>Consecutive days with focus time</span></div>
        </article>
        <article className="focus-summary-card">
          <span className="focus-summary-icon"><Target size={17} /></span>
          <div><small>This week</small><strong>{formatFocusDuration(stats.weekSeconds)}</strong><span>of {formatFocusDuration(stats.weeklyGoalSeconds)} weekly goal</span></div>
          <div className="focus-summary-progress" role="progressbar" aria-label="Weekly focus goal" aria-valuenow={stats.weekPercent} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${stats.weekPercent}%` }} /></div>
        </article>
      </section>

      <div className="focus-room-main-grid">
        <div className="focus-room-primary-column">
          {timerPanel}
          <section className="focus-sounds-panel">
            <header className="focus-section-heading">
              <div><span className="focus-eyebrow"><Headphones size={13} /> SETTLE INTO YOUR SPACE</span><h2>Focus Sounds</h2></div>
              <button type="button" className={`focus-sound-toggle ${preferences.soundEnabled ? '' : 'is-muted'}`} onClick={() => updateLivePreference('soundEnabled', !preferences.soundEnabled)}>
                {preferences.soundEnabled ? <Volume2 size={16} /> : <VolumeX size={16} />}
                {preferences.soundEnabled ? 'Mute all' : 'Unmute'}
              </button>
            </header>
            <p className="focus-panel-description">Soft, original sounds generated in your browser. Nothing starts until you choose it.</p>
            <div className="focus-ambient-grid">
              {AMBIENT_SOUNDS.map(sound => {
                const Icon = getAmbientIcon(sound.id)
                const active = activeAmbients.includes(sound.id)
                return (
                  <button type="button" key={sound.id} className={`focus-ambient-option ${active ? 'is-playing' : ''} ${preferences.favoriteAmbient === sound.id ? 'is-favorite' : ''}`} onClick={() => toggleAmbient(sound.id)} aria-pressed={active}>
                    <span><Icon size={17} /></span><strong>{sound.label}</strong><small>{active ? 'Playing · Stop' : preferences.favoriteAmbient === sound.id ? 'Favourite · Play' : 'Play ambience'}</small>
                  </button>
                )
              })}
            </div>
            <div className="focus-volume-row">
              <Volume2 size={16} />
              <label htmlFor="focus-ambient-volume">Ambient volume</label>
              <input id="focus-ambient-volume" type="range" min="0" max="100" value={preferences.ambientVolume} onChange={event => updateLivePreference('ambientVolume', Number(event.target.value))} />
              <output htmlFor="focus-ambient-volume">{preferences.ambientVolume}%</output>
              {activeAmbients.length > 0 && <button type="button" className="focus-text-button" onClick={stopAllAmbient}>Stop all</button>}
            </div>
            {audioMessage && <p className="focus-audio-message" role="status">{audioMessage}</p>}
          </section>
        </div>

        <div className="focus-room-secondary-column">
          <section className="focus-tasks-panel">
            <header className="focus-section-heading">
              <div><span className="focus-eyebrow"><ListChecks size={13} /> YOUR NEXT STEPS</span><h2>What are you focusing on?</h2></div>
              <button type="button" className="focus-icon-button" onClick={() => { setTaskFormOpen(open => !open); setEditingTaskId(''); setTaskDraft({ title: '', subject: '', topic: '', targetDurationMinutes: 25, targetSessions: 1 }); setTaskError('') }} aria-label={taskFormOpen ? 'Close new task form' : 'Add a focus task'}>
                {taskFormOpen ? <X size={17} /> : <Plus size={17} />}
              </button>
            </header>
            <p className="focus-panel-description">Choose any subject or topic. Your task can be linked to the timer.</p>
            {taskFormOpen && (
              <form className="focus-task-form" onSubmit={saveTask}>
                <label>Task title<input autoFocus maxLength="120" value={taskDraft.title} onChange={event => setTaskDraft(current => ({ ...current, title: event.target.value }))} placeholder="e.g. Review quadratic equations" /></label>
                <div className="focus-task-form-row">
                  <label>Subject (optional)<input maxLength="80" value={taskDraft.subject} onChange={event => setTaskDraft(current => ({ ...current, subject: event.target.value }))} placeholder="Mathematics" /></label>
                  <label>Topic (optional)<input maxLength="120" value={taskDraft.topic} onChange={event => setTaskDraft(current => ({ ...current, topic: event.target.value }))} placeholder="Quadratic equations" /></label>
                </div>
                <div className="focus-task-form-row">
                  <label>Target minutes<input type="number" min="1" max="1440" value={taskDraft.targetDurationMinutes} onChange={event => setTaskDraft(current => ({ ...current, targetDurationMinutes: event.target.value }))} /></label>
                  <label>Pomodoros<input type="number" min="1" max="50" value={taskDraft.targetSessions} onChange={event => setTaskDraft(current => ({ ...current, targetSessions: event.target.value }))} /></label>
                </div>
                {taskError && <p className="focus-form-error" role="alert">{taskError}</p>}
                <div className="focus-task-form-actions">
                  <button type="button" className="focus-secondary-button" onClick={() => { setTaskFormOpen(false); setEditingTaskId('') }}>Cancel</button>
                  <button type="submit" className="focus-primary-button"><Save size={14} /> {editingTaskId ? 'Save changes' : 'Add task'}</button>
                </div>
              </form>
            )}
            {data.tasks.length ? (
              <div className="focus-task-list">
                {data.tasks.map(task => {
                  const doneSessions = getTaskSessionCount(data.sessions, task.id)
                  return (
                    <article className={`focus-task-card ${task.completed ? 'is-complete' : ''} ${activeTaskId === task.id ? 'is-active' : ''}`} key={task.id}>
                      <button type="button" className="focus-task-check" aria-label={`${task.completed ? 'Reopen' : 'Complete'} task ${task.title}`} aria-pressed={task.completed} onClick={() => toggleTaskComplete(task)}>
                        {task.completed ? <Check size={14} /> : <Circle size={15} />}
                      </button>
                      <button type="button" className="focus-task-main" onClick={() => setActiveTaskId(task.id)} aria-label={`Set ${task.title} as active focus task`}>
                        <strong>{task.title}</strong>
                        <span>{[task.subject, task.topic].filter(Boolean).join(' · ') || 'Personal study task'}</span>
                        <small>{doneSessions} / {task.targetSessions} focus sessions · {task.targetDurationMinutes} min target</small>
                      </button>
                      <div className="focus-task-actions">
                        <button type="button" aria-label={`Edit task ${task.title}`} onClick={() => editTask(task)}><Pencil size={14} /></button>
                        <button type="button" aria-label={`Delete task ${task.title}`} onClick={() => removeTask(task)}><Trash2 size={14} /></button>
                      </div>
                    </article>
                  )
                })}
              </div>
            ) : !taskFormOpen ? (
              <div className="focus-empty-state"><span><ListChecks size={18} /></span><strong>No tasks planned yet</strong><p>Add a study task to keep your next session pointed at something meaningful.</p><button type="button" className="focus-text-button" onClick={() => setTaskFormOpen(true)}>Add your first task <ArrowRight size={14} /></button></div>
            ) : null}
          </section>

          <section className="focus-goal-panel">
            <header className="focus-section-heading">
              <div><span className="focus-eyebrow">A GENTLE DAILY TARGET</span><h2>Your focus goal</h2></div>
              <Target size={18} className="focus-heading-icon" />
            </header>
            <div className="focus-goal-line"><strong>{formatFocusDuration(stats.todaySeconds)}</strong><span>of {formatFocusDuration(stats.dailyGoalSeconds)}</span></div>
            <div className="focus-goal-track" role="progressbar" aria-label="Today's focus goal progress" aria-valuenow={stats.todayPercent} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${stats.todayPercent}%` }} /></div>
            <p>{dayProgressTitle}</p>
            <button type="button" className="focus-text-button" onClick={() => { setSettingsDraft({ ...preferences }); setSettingsOpen(true); window.scrollTo({ top: 0, behavior: 'smooth' }) }}>Adjust your goal <ArrowRight size={14} /></button>
          </section>
        </div>
      </div>

      <section className="focus-analytics-panel">
        <header className="focus-section-heading">
          <div><span className="focus-eyebrow"><Activity size={13} /> REAL STUDY ACTIVITY</span><h2>My Focus Statistics</h2></div>
          <span className="focus-week-label">Week of {new Date(`${stats.weekStart}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>
        </header>
        {data.sessions.some(session => session.sessionType === 'focus' && session.actualSeconds > 0) ? (
          <div className="focus-analytics-grid">
            <div className="focus-week-chart">
              <h3>Daily focus time</h3>
              <div className="focus-week-bars" role="img" aria-label="Daily focus time for the current week">
                {stats.week.map(day => {
                  const maximum = Math.max(1, ...stats.week.map(item => item.seconds))
                  const height = day.seconds ? Math.max(5, (day.seconds / maximum) * 100) : 0
                  return (
                    <div className={`focus-week-day ${day.isToday ? 'is-today' : ''}`} key={day.date}>
                      <span className="focus-week-value">{day.seconds ? formatFocusDuration(day.seconds) : ''}</span>
                      <div className="focus-week-column"><i style={{ height: `${height}%` }} /></div>
                      <small>{getWeekday(day.date)}</small>
                    </div>
                  )
                })}
              </div>
              <p>This week: {formatFocusDuration(stats.weekSeconds)} of {formatFocusDuration(stats.weeklyGoalSeconds)} goal</p>
            </div>
            <div className="focus-analytics-facts">
              <h3>Session details</h3>
              <div><span>Completed focus sessions</span><strong>{stats.completedSessions}</strong></div>
              <div><span>Average completed session</span><strong>{stats.averageSeconds ? formatFocusDuration(stats.averageSeconds) : '—'}</strong></div>
              <div><span>Longest focus block</span><strong>{stats.longestSeconds ? formatFocusDuration(stats.longestSeconds) : '—'}</strong></div>
              <div><span>Focus streak</span><strong>{stats.currentStreak} {stats.currentStreak === 1 ? 'day' : 'days'}</strong></div>
            </div>
            <div className="focus-subject-chart">
              <h3>Focus by subject</h3>
              {stats.subjects.length ? stats.subjects.map(item => {
                const max = Math.max(...stats.subjects.map(subject => subject.seconds))
                return (
                  <div className="focus-subject-row" key={item.subject}>
                    <div><span>{item.subject}</span><small>{formatFocusDuration(item.seconds)}</small></div>
                    <div className="focus-subject-track"><i style={{ width: `${max ? (item.seconds / max) * 100 : 0}%` }} /></div>
                  </div>
                )
              }) : <p className="focus-empty-copy">Add a subject to a task to see its focus breakdown.</p>}
            </div>
          </div>
        ) : (
          <div className="focus-analytics-empty">
            <span><Activity size={18} /></span>
            <strong>Your study activity will appear here</strong>
            <p>Once you complete or pause a focus block, your real study time and weekly patterns will be shown here.</p>
          </div>
        )}
      </section>
      <p className="focus-room-footer-note">Focus time is measured only while a focus timer is running. Breaks and paused time are never counted.</p>
      {audioMessage && <div className="focus-audio-toast" role="status">{audioMessage}</div>}
    </main>
  )
}
