import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity, AlarmClock, ArrowLeft, ArrowRight, Bell, BookOpen, CalendarDays,
  Check, CheckCircle2, ChevronLeft, ChevronRight, Clock3, Copy,
  GraduationCap, ListChecks, LoaderCircle, Pencil, Plus, RefreshCw, Save,
  Settings2, Sparkles, Target, Trash2, TriangleAlert, X,
} from 'lucide-react'
import { supabase } from '../auth/supabase'
import { navigateTo } from '../routing'
import {
  createEmptyPlannerData,
  createPlannerId,
  claimPlannerReminder,
  deletePlannerPlanRemote,
  deletePlannerTaskRemote,
  getPlannerTaskActualSeconds,
  getPlannerTaskReminder,
  loadStudyPlannerData,
  persistApprovedPlan,
  persistPlannerPreferences,
  persistPlannerTask,
  PLANNER_CATEGORIES,
  PLANNER_DAYS,
  readPlannerLocalData,
  savePlannerLocalData,
  taskEndMinutes,
} from '../services/studyPlanner'
import { formatFocusDuration } from '../services/focusRoom'

const PLAN_TYPES = [
  { value: 'daily', label: 'Daily study plan' },
  { value: 'weekly', label: 'Weekly study plan' },
  { value: 'exam', label: 'Exam preparation plan' },
  { value: 'revision', label: 'Revision timetable' },
  { value: 'custom', label: 'Custom date range' },
]
const PRIORITIES = ['low', 'medium', 'high', 'urgent']
const REMINDER_OPTIONS = [
  { value: '', label: 'No reminder' },
  { value: '0', label: 'At start time' },
  { value: '5', label: '5 minutes before' },
  { value: '15', label: '15 minutes before' },
  { value: '30', label: '30 minutes before' },
  { value: '60', label: '60 minutes before' },
]

function localDateKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function validDateKey(key) {
  return /^\d{4}-\d{2}-\d{2}$/.test(key) && localDateKey(dateFromKey(key)) === key
}

function dateFromKey(key) {
  const [year, month, day] = key.split('-').map(Number)
  return new Date(year, month - 1, day, 12)
}

function shiftDate(key, amount) {
  const date = dateFromKey(key)
  date.setDate(date.getDate() + amount)
  return localDateKey(date)
}

function addMonths(key, amount) {
  const date = dateFromKey(key)
  const day = date.getDate()
  date.setDate(1)
  date.setMonth(date.getMonth() + amount)
  date.setDate(Math.min(day, new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()))
  return localDateKey(date)
}

function startOfWeek(key) {
  const date = dateFromKey(key)
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7))
  return localDateKey(date)
}

function weekdayName(key) {
  return dateFromKey(key).toLocaleDateString(undefined, { weekday: 'long' })
}

function formatDay(key, options = { weekday: 'long', month: 'long', day: 'numeric' }) {
  return dateFromKey(key).toLocaleDateString(undefined, options)
}

function minutesFromTime(value) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value || '')
  return match ? Number(match[1]) * 60 + Number(match[2]) : -1
}

function timeFromMinutes(value) {
  const safe = Math.max(0, Math.min(1439, value))
  return `${String(Math.floor(safe / 60)).padStart(2, '0')}:${String(safe % 60).padStart(2, '0')}`
}

function formatTime(value) {
  if (!value) return ''
  const [hour, minute] = value.split(':').map(Number)
  return new Date(2000, 0, 1, hour, minute).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
}

function formatHours(minutes) {
  if (!minutes) return '0m'
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  if (hours && rest) return `${hours}h ${rest}m`
  if (hours) return `${hours}h`
  return `${rest}m`
}

function defaultTaskDraft(date, preferences) {
  return {
    title: '',
    subject: '',
    topic: '',
    description: '',
    category: 'learn',
    scheduledDate: date,
    startTime: preferences.preferredStartTime || '16:00',
    durationMinutes: preferences.sessionDurationMinutes || 45,
    priority: preferences.defaultPriority || 'medium',
    deadline: '',
    reminderMinutes: preferences.defaultReminderMinutes ?? '',
    notificationType: preferences.browserNotificationsEnabled ? 'browser' : 'in_app',
    notes: '',
    repeatFrequency: 'none',
    repeatCount: 4,
  }
}

function dayTasks(tasks, date) {
  return tasks
    .filter(task => task.scheduledDate === date)
    .sort((left, right) => left.startTime.localeCompare(right.startTime))
}

function overlaps(left, right) {
  if (left.scheduledDate !== right.scheduledDate || left.status === 'completed' || right.status === 'completed') return false
  const leftStart = minutesFromTime(left.startTime)
  const rightStart = minutesFromTime(right.startTime)
  return leftStart < taskEndMinutes(right) && rightStart < taskEndMinutes(left)
}

function errorText(error, fallback) {
  return error instanceof Error && error.message ? error.message : fallback
}

function makePlannerTask(task, userId, planId = '') {
  const now = new Date().toISOString()
  return {
    ...task,
    id: task.id || createPlannerId(),
    planId,
    status: task.status || 'pending',
    createdAt: task.createdAt || now,
    updatedAt: now,
    generationSource: task.generationSource || 'manual',
  }
}

function toGeneratorSubjects(value) {
  return value.split('\n').map(line => {
    const [name, ...topics] = line.split(':')
    return {
      name: name.trim(),
      topics: topics.join(':').split(',').map(topic => topic.trim()).filter(Boolean),
    }
  }).filter(subject => subject.name)
}

function createGeneratorRequest(generator, preferences, existingTasks) {
  const subjects = toGeneratorSubjects(generator.subjectText)
  if (!subjects.length) throw new Error('Add at least one subject and topic.')
  if (subjects.some(subject => !subject.topics.length)) throw new Error('Add at least one topic after each subject, for example “Biology: Genetics, Cell structure”.')
  const dateRange = existingTasks
    .filter(task => task.status !== 'completed' && task.scheduledDate >= generator.startDate && task.scheduledDate <= generator.endDate)
    .map(task => `${task.scheduledDate} ${task.startTime}-${timeFromMinutes(taskEndMinutes(task))}`)
  const commitments = [generator.commitments.trim(), preferences.commitments.trim(), ...dateRange].filter(Boolean).join('\n')
  return {
    planType: generator.planType,
    startDate: generator.startDate,
    endDate: generator.endDate,
    examDate: generator.examDate,
    subjects,
    availableDays: preferences.availableDays,
    dailyAvailableHours: Number(preferences.dailyAvailableHours),
    preferredStartTime: preferences.preferredStartTime,
    preferredEndTime: preferences.preferredEndTime,
    schoolHours: generator.schoolHours.trim() || preferences.schoolHours,
    commitments,
    weakSubjects: generator.weakSubjects.trim()
      ? generator.weakSubjects.split(',').map(item => item.trim()).filter(Boolean)
      : preferences.weakSubjects,
    strongSubjects: generator.strongSubjects.trim()
      ? generator.strongSubjects.split(',').map(item => item.trim()).filter(Boolean)
      : preferences.strongSubjects,
    sessionDurationMinutes: Number(preferences.sessionDurationMinutes),
    breakDurationMinutes: Number(preferences.breakDurationMinutes),
    includeRevision: generator.includeRevision,
    includeMockTests: generator.includeMockTests,
  }
}

function TaskRow({ task, actualSeconds, onOpen, onToggle, onStart }) {
  const category = PLANNER_CATEGORIES.find(item => item.value === task.category)?.label || 'Study task'
  return (
    <article className={`sp-task-row ${task.status === 'completed' ? 'is-complete' : ''}`}>
      <button
        type="button"
        className="sp-task-check"
        onClick={() => onToggle(task)}
        aria-label={`${task.status === 'completed' ? 'Mark pending' : 'Mark complete'}: ${task.title}`}
      >
        {task.status === 'completed' && <Check size={15} />}
      </button>
      <button type="button" className="sp-task-content" onClick={() => onOpen(task)}>
        <span className="sp-task-time">{formatTime(task.startTime)} · {task.durationMinutes} min</span>
        <strong>{task.title}</strong>
        <span>{[task.subject, task.topic, category].filter(Boolean).join(' · ')}</span>
        {actualSeconds > 0 && <small><Activity size={12} /> {formatFocusDuration(actualSeconds)} focused</small>}
      </button>
      <span className={`sp-priority is-${task.priority}`}>{task.priority}</span>
      <button type="button" className="sp-icon-button" onClick={() => onStart(task)} aria-label={`Start studying ${task.title}`} title="Start studying">
        <ArrowRight size={17} />
      </button>
    </article>
  )
}

function CalendarCell({ date, selected, today, tasks, onSelect, onOpenTask }) {
  return (
    <button
      type="button"
      className={`sp-calendar-day ${selected ? 'is-selected' : ''} ${today ? 'is-today' : ''}`}
      onClick={() => onSelect(date)}
      aria-pressed={selected}
      aria-label={`${formatDay(date)}, ${tasks.length} scheduled tasks`}
    >
      <span className="sp-calendar-number">{dateFromKey(date).getDate()}</span>
      {tasks.length > 0 && (
        <span className="sp-calendar-events" aria-label={`${tasks.length} tasks`}>
          {tasks.slice(0, 2).map(task => (
            <span
              className={`sp-calendar-event is-${task.priority}`}
              key={task.id}
              onClick={event => {
                event.stopPropagation()
                onOpenTask(task)
              }}
            >
              {task.startTime} {task.title}
            </span>
          ))}
          {tasks.length > 2 && <small>+{tasks.length - 2} more</small>}
        </span>
      )}
    </button>
  )
}

export default function StudyPlannerPage({ user }) {
  const userId = user?.id || ''
  const [initialLoad] = useState(() => {
    try {
      return { data: readPlannerLocalData(userId), error: '' }
    } catch (error) {
      return { data: createEmptyPlannerData(), error: errorText(error, 'Saved planner data could not be loaded.') }
    }
  })
  const [data, setData] = useState(initialLoad.data)
  const [sessions, setSessions] = useState([])
  const [loading, setLoading] = useState(Boolean(userId))
  const [syncMessage, setSyncMessage] = useState(initialLoad.error)
  const [focusError, setFocusError] = useState('')
  const [viewType, setViewType] = useState('week')
  const [selectedDate, setSelectedDate] = useState(() => localDateKey())
  const [taskFormOpen, setTaskFormOpen] = useState(false)
  const [taskDraft, setTaskDraft] = useState(() => defaultTaskDraft(localDateKey(), initialLoad.data.preferences))
  const [editingTaskId, setEditingTaskId] = useState('')
  const [taskError, setTaskError] = useState('')
  const [overlapWarning, setOverlapWarning] = useState([])
  const [selectedTask, setSelectedTask] = useState(null)
  const [deleteCandidate, setDeleteCandidate] = useState(null)
  const [preferencesOpen, setPreferencesOpen] = useState(false)
  const [preferenceDraft, setPreferenceDraft] = useState(initialLoad.data.preferences)
  const [preferenceError, setPreferenceError] = useState('')
  const [generator, setGenerator] = useState(() => {
    const today = localDateKey()
    return {
      planType: 'weekly',
      startDate: today,
      endDate: shiftDate(today, 6),
      examDate: '',
      subjectText: '',
      schoolHours: '',
      commitments: '',
      weakSubjects: '',
      strongSubjects: '',
      includeRevision: true,
      includeMockTests: false,
    }
  })
  const [planPreview, setPlanPreview] = useState(null)
  const [planEditing, setPlanEditing] = useState(false)
  const [generatingPlan, setGeneratingPlan] = useState(false)
  const [savingPlan, setSavingPlan] = useState(false)
  const [planError, setPlanError] = useState('')
  const [notice, setNotice] = useState('')
  const [browserAlertsEnabled, setBrowserAlertsEnabled] = useState(Boolean(initialLoad.data.preferences.browserNotificationsEnabled))
  const [todayDate, setTodayDate] = useState(() => new Date())
  const dataRef = useRef(data)
  const reminderCheckRef = useRef(new Set())

  const updateData = useCallback(nextOrUpdate => {
    const next = typeof nextOrUpdate === 'function' ? nextOrUpdate(dataRef.current) : nextOrUpdate
    dataRef.current = next
    setData(next)
    try {
      savePlannerLocalData(userId, next)
    } catch (error) {
      setSyncMessage(`Your change is in memory but browser storage could not save it: ${errorText(error, 'Storage error')}`)
    }
  }, [userId])

  useEffect(() => {
    let active = true
    if (!userId) return () => { active = false }
    loadStudyPlannerData(userId)
      .then(result => {
        if (!active) return
        dataRef.current = result.data
        setData(result.data)
        setPreferenceDraft(result.data.preferences)
        setBrowserAlertsEnabled(Boolean(result.data.preferences.browserNotificationsEnabled))
        setSessions(result.sessions)
        setSyncMessage(result.error?.message || 'Study Planner is synced to your account.')
        setFocusError(result.focusError?.message || '')
      })
      .catch(error => {
        if (!active) return
        setSyncMessage(errorText(error, 'Study Planner data could not be loaded.'))
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [userId])

  useEffect(() => {
    const interval = window.setInterval(() => setTodayDate(new Date()), 60_000)
    return () => window.clearInterval(interval)
  }, [])

  useEffect(() => {
    if (!userId) return undefined
    const checkReminders = async () => {
      const now = Date.now()
      const due = (dataRef.current.reminders || []).filter(reminder => (
        reminder.status === 'pending'
        && Date.parse(reminder.reminderAt) <= now
        && !reminderCheckRef.current.has(reminder.id)
      ))
      for (const reminder of due) {
        let claim
        try {
          claim = await claimPlannerReminder(userId, reminder)
        } catch (error) {
          reminderCheckRef.current.add(reminder.id)
          setSyncMessage(`A reminder could not be claimed safely, so it was not shown: ${errorText(error, 'Reminder error')}`)
          continue
        }
        reminderCheckRef.current.add(reminder.id)
        if (!claim.claimed) continue
        const task = dataRef.current.tasks.find(item => item.id === reminder.taskId)
        if (!task || task.status === 'completed') continue
        const updated = { ...reminder, status: 'delivered', updatedAt: new Date().toISOString() }
        updateData(current => ({
          ...current,
          reminders: current.reminders.map(item => item.id === reminder.id ? updated : item),
        }))
        setNotice(`Reminder: ${task.title} is scheduled for ${formatTime(task.startTime)}.`)
        if (reminder.notificationType === 'browser' && 'Notification' in window && Notification.permission === 'granted') {
          new Notification('StudyMate study reminder', { body: `${task.title} starts at ${formatTime(task.startTime)}.` })
        }
        if (claim.error) setSyncMessage(`Reminder shown in this browser, but its delivery status could not sync: ${claim.error.message}`)
      }
    }
    const interval = window.setInterval(checkReminders, 20_000)
    checkReminders()
    return () => window.clearInterval(interval)
  }, [updateData, userId])

  const todayKey = localDateKey(todayDate)
  const tasks = data.tasks
  const currentWeekStart = startOfWeek(todayKey)
  const thisWeekTasks = tasks.filter(task => task.scheduledDate >= currentWeekStart && task.scheduledDate <= shiftDate(currentWeekStart, 6))
  const todayTasks = dayTasks(tasks, todayKey)
  const completedToday = todayTasks.filter(task => task.status === 'completed').length
  const pendingToday = todayTasks.length - completedToday
  const plannedTodayMinutes = todayTasks.reduce((sum, task) => sum + task.durationMinutes, 0)
  const actualTodaySeconds = sessions
    .filter(session => localDateKey(new Date(session.startedAt)) === todayKey)
    .reduce((sum, session) => sum + Number(session.actualSeconds || 0), 0)
  const completedWeek = thisWeekTasks.filter(task => task.status === 'completed').length
  const weeklyCompletion = thisWeekTasks.length ? Math.round((completedWeek / thisWeekTasks.length) * 100) : 0
  const upcomingDeadlines = tasks
    .filter(task => task.status !== 'completed' && task.deadline && task.deadline >= todayKey)
    .sort((left, right) => left.deadline.localeCompare(right.deadline))
    .slice(0, 4)
  const dateKeys = useMemo(() => {
    if (viewType === 'day') return [selectedDate]
    if (viewType === 'week') return Array.from({ length: 7 }, (_, index) => shiftDate(startOfWeek(selectedDate), index))
    const monthStart = new Date(dateFromKey(selectedDate).getFullYear(), dateFromKey(selectedDate).getMonth(), 1, 12)
    const first = new Date(monthStart)
    first.setDate(first.getDate() - ((first.getDay() + 6) % 7))
    return Array.from({ length: 42 }, (_, index) => {
      const date = new Date(first)
      date.setDate(first.getDate() + index)
      return localDateKey(date)
    })
  }, [selectedDate, viewType])
  const actualByTask = useMemo(() => new Map(tasks.map(task => [task.id, getPlannerTaskActualSeconds(task.id, sessions)])), [tasks, sessions])
  const actualBySubject = useMemo(() => {
    const totals = new Map()
    for (const session of sessions) {
      const subject = session.subject?.trim() || 'Unassigned'
      totals.set(subject, (totals.get(subject) || 0) + Number(session.actualSeconds || 0))
    }
    return [...totals.entries()].sort((left, right) => right[1] - left[1]).slice(0, 5)
  }, [sessions])
  const weekActivity = Array.from({ length: 7 }, (_, index) => {
    const date = shiftDate(currentWeekStart, index)
    const seconds = sessions
      .filter(session => localDateKey(new Date(session.startedAt)) === date)
      .reduce((sum, session) => sum + Number(session.actualSeconds || 0), 0)
    return { date, seconds, planned: thisWeekTasks.filter(task => task.scheduledDate === date).reduce((sum, task) => sum + task.durationMinutes * 60, 0) }
  })

  function navigateCalendar(direction) {
    if (viewType === 'day') setSelectedDate(date => shiftDate(date, direction))
    else if (viewType === 'week') setSelectedDate(date => shiftDate(date, direction * 7))
    else {
      const date = dateFromKey(selectedDate)
      const dayOfMonth = date.getDate()
      date.setDate(1)
      date.setMonth(date.getMonth() + direction)
      date.setDate(Math.min(dayOfMonth, new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()))
      setSelectedDate(localDateKey(date))
    }
  }

  function openTaskForm(task = null, date = selectedDate) {
    setEditingTaskId(task?.id || '')
    setTaskDraft(task
      ? { ...defaultTaskDraft(date, data.preferences), ...task, reminderMinutes: task.reminderMinutes ?? '' }
      : defaultTaskDraft(date, data.preferences))
    setTaskError('')
    setOverlapWarning([])
    setTaskFormOpen(true)
    setSelectedTask(null)
  }

  async function saveTask(event, allowOverlap = false) {
    event?.preventDefault()
    const title = taskDraft.title.trim()
    const duration = Number(taskDraft.durationMinutes)
    const startMinutes = minutesFromTime(taskDraft.startTime)
    if (!title) return setTaskError('Add a title for this study task.')
    if (!validDateKey(taskDraft.scheduledDate)) return setTaskError('Choose a valid study date.')
    if (!Number.isInteger(duration) || duration < 1 || duration > 720 || startMinutes < 0 || startMinutes + duration >= 1440) {
      return setTaskError('Choose a valid start time and duration that fits within the selected day.')
    }
    if (taskDraft.deadline && (!validDateKey(taskDraft.deadline) || taskDraft.deadline < taskDraft.scheduledDate)) {
      return setTaskError('The deadline must be a valid date on or after the scheduled study date.')
    }
    if (title.length > 120 || taskDraft.subject.trim().length > 80 || taskDraft.topic.trim().length > 160) {
      return setTaskError('Keep the title under 120 characters, subject under 80, and topic under 160.')
    }
    const now = new Date().toISOString()
    const { repeatFrequency, repeatCount, ...taskFields } = taskDraft
    const task = makePlannerTask({
      ...taskFields,
      title,
      subject: taskDraft.subject.trim(),
      topic: taskDraft.topic.trim(),
      description: taskDraft.description.trim(),
      durationMinutes: duration,
      reminderMinutes: taskDraft.reminderMinutes === '' ? null : Number(taskDraft.reminderMinutes),
      status: dataRef.current.tasks.find(item => item.id === editingTaskId)?.status || 'pending',
      updatedAt: now,
    }, userId)
    const repetitionCount = !editingTaskId && task.category === 'revision' && repeatFrequency !== 'none'
      ? Number(repeatCount)
      : 1
    if (!Number.isInteger(repetitionCount) || repetitionCount < 1 || repetitionCount > 12) {
      return setTaskError('Revision repeat count must be between 1 and 12.')
    }
    const repeatedTasks = Array.from({ length: repetitionCount }, (_, index) => {
      let scheduledDate = task.scheduledDate
      if (repeatFrequency === 'every-3-days') scheduledDate = shiftDate(task.scheduledDate, index * 3)
      if (repeatFrequency === 'weekly') scheduledDate = shiftDate(task.scheduledDate, index * 7)
      if (repeatFrequency === 'monthly') scheduledDate = addMonths(task.scheduledDate, index)
      return index === 0
        ? task
        : makePlannerTask({ ...task, id: '', scheduledDate, createdAt: now, updatedAt: now, planId: '' }, userId)
    })
    const conflicts = repeatedTasks.flatMap(repeated => (
      dataRef.current.tasks.filter(existing => existing.id !== editingTaskId && overlaps(repeated, existing))
    ))
    if (conflicts.length && !allowOverlap) {
      setOverlapWarning(conflicts)
      return
    }
    updateData(current => ({
      ...current,
      tasks: [...repeatedTasks, ...current.tasks.filter(item => !repeatedTasks.some(repeated => repeated.id === item.id))].sort((left, right) => `${left.scheduledDate}T${left.startTime}`.localeCompare(`${right.scheduledDate}T${right.startTime}`)),
      reminders: [
        ...current.reminders.filter(reminder => !repeatedTasks.some(repeated => repeated.id === reminder.taskId)),
        ...repeatedTasks.map(getPlannerTaskReminder).filter(Boolean),
      ],
    }))
    setTaskFormOpen(false)
    setOverlapWarning([])
    setSelectedDate(task.scheduledDate)
    setNotice(editingTaskId
      ? 'Study task updated.'
      : repeatedTasks.length > 1
        ? `${repeatedTasks.length} revision sessions scheduled.`
        : 'Study task saved.')
    try {
      await Promise.all(repeatedTasks.map(repeated => persistPlannerTask(userId, repeated, getPlannerTaskReminder(repeated))))
      setSyncMessage('Study task synced to your account.')
    } catch (error) {
      setSyncMessage(`Study task is saved in this browser, but could not sync: ${errorText(error, 'Sync failed')}`)
    }
  }

  async function toggleTask(task) {
    const updated = { ...task, status: task.status === 'completed' ? 'pending' : 'completed', updatedAt: new Date().toISOString() }
    if (selectedTask?.id === task.id) setSelectedTask(updated)
    updateData(current => ({
      ...current,
      tasks: current.tasks.map(item => item.id === task.id ? updated : item),
      reminders: current.reminders.map(item => item.taskId === task.id
        ? { ...item, status: updated.status === 'completed' ? 'completed' : 'pending', updatedAt: updated.updatedAt }
        : item),
    }))
    setNotice(updated.status === 'completed' ? 'Task marked complete. Nice work!' : 'Task moved back to pending.')
    try {
      await persistPlannerTask(userId, updated, getPlannerTaskReminder(updated))
    } catch (error) {
      setSyncMessage(`Task status is saved in this browser, but could not sync: ${errorText(error, 'Sync failed')}`)
    }
  }

  async function deleteTask(task) {
    const snapshot = dataRef.current
    updateData(current => ({
      ...current,
      tasks: current.tasks.filter(item => item.id !== task.id),
      reminders: current.reminders.filter(item => item.taskId !== task.id),
      pendingTaskDeletes: [...new Set([...(current.pendingTaskDeletes || []), task.id])],
    }))
    setDeleteCandidate(null)
    setSelectedTask(null)
    try {
      await deletePlannerTaskRemote(userId, task.id)
      updateData(current => ({ ...current, pendingTaskDeletes: current.pendingTaskDeletes.filter(id => id !== task.id) }))
      setSyncMessage('Study task deleted from your account.')
    } catch (error) {
      setSyncMessage(`Task was deleted in this browser but could not sync: ${errorText(error, 'Sync failed')}`)
      if (!snapshot.pendingTaskDeletes.includes(task.id)) setNotice('The deletion will sync when your planner reconnects.')
    }
  }

  function duplicateTask(task) {
    const nextDate = shiftDate(task.scheduledDate, 1)
    openTaskForm({
      ...task,
      id: '',
      planId: '',
      scheduledDate: nextDate,
      status: 'pending',
      createdAt: '',
      updatedAt: '',
      generationSource: 'manual',
    }, nextDate)
  }

  async function savePreferences(event) {
    event.preventDefault()
    if (!preferenceDraft.availableDays.length) return setPreferenceError('Choose at least one available study day.')
    if (minutesFromTime(preferenceDraft.preferredStartTime) < 0 || minutesFromTime(preferenceDraft.preferredEndTime) <= minutesFromTime(preferenceDraft.preferredStartTime)) {
      return setPreferenceError('Set a daily study window that ends after it starts.')
    }
    const updated = { ...preferenceDraft, updatedAt: new Date().toISOString() }
    updateData(current => ({ ...current, preferences: updated }))
    setPreferenceDraft(updated)
    setPreferencesOpen(false)
    setPreferenceError('')
    setNotice('Your study preferences have been saved.')
    try {
      await persistPlannerPreferences(userId, updated)
      setSyncMessage('Study preferences synced to your account.')
    } catch (error) {
      setSyncMessage(`Preferences are saved in this browser, but could not sync: ${errorText(error, 'Sync failed')}`)
    }
  }

  async function enableBrowserAlerts() {
    if (!('Notification' in window)) {
      setSyncMessage('Browser notifications are not supported here. In-app reminders will still work while the planner is open.')
      return
    }
    const permission = await Notification.requestPermission()
    if (permission !== 'granted') {
      setSyncMessage('Browser notification permission was not granted; reminders will stay in-app.')
      return
    }
    const updated = { ...dataRef.current.preferences, browserNotificationsEnabled: true, updatedAt: new Date().toISOString() }
    setBrowserAlertsEnabled(true)
    setPreferenceDraft(updated)
    updateData(current => ({ ...current, preferences: updated }))
    try {
      await persistPlannerPreferences(userId, updated)
      setNotice('Browser notifications enabled. Reminders require StudyMate to remain open.')
    } catch (error) {
      setSyncMessage(`Browser alerts are enabled for this browser, but the preference could not sync: ${error.message}`)
    }
  }

  function changePlanType(planType) {
    setGenerator(current => {
      if (planType === 'daily') return { ...current, planType, endDate: current.startDate }
      if (planType === 'weekly') return { ...current, planType, endDate: shiftDate(current.startDate, 6) }
      return { ...current, planType }
    })
  }

  function openGenerator(planType) {
    if (planType) changePlanType(planType)
    const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
    document.getElementById('sp-ai-heading')?.scrollIntoView({ behavior, block: 'center' })
  }

  async function getAIRequestError(error) {
    const context = error?.context
    if (context && typeof context.clone === 'function') {
      try {
        const body = await context.clone().json()
        if (typeof body?.error === 'string') return body.error
        if (typeof body?.message === 'string') return body.message
      } catch {
        // Keep the original transport error when the response is not JSON.
      }
      return `Study Planner AI request failed with HTTP ${context.status}: ${error.message}`
    }
    return error?.message || 'The secure Study Planner AI service could not be reached.'
  }

  async function requestPlan(request, selectedDay = '') {
    if (!supabase) throw new Error('The secure Study Planner AI service is unavailable because Supabase is not configured.')
    const { data: response, error } = await supabase.functions.invoke('ai-chat', {
      body: { action: 'generate-study-plan', plan: request },
    })
    if (error) {
      const message = typeof response?.error === 'string' ? response.error : await getAIRequestError(error)
      throw new Error(message)
    }
    if (typeof response?.error === 'string') throw new Error(response.error)
    if (!response || typeof response.title !== 'string' || !Array.isArray(response.sessions)) {
      throw new Error('The secure study planner returned an invalid response.')
    }
    const now = new Date().toISOString()
    const parsedSessions = response.sessions.map(session => {
      if (
        !session || typeof session.title !== 'string' || typeof session.subject !== 'string'
        || typeof session.topic !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(session.scheduledDate)
        || minutesFromTime(session.startTime) < 0 || !Number.isInteger(session.durationMinutes)
      ) throw new Error('The AI response contained a malformed study session.')
      return makePlannerTask({
        ...session,
        status: 'pending',
        reminderMinutes: null,
        notificationType: 'in_app',
        generationSource: 'ai',
        updatedAt: now,
      }, userId)
    })
    setPlanPreview(current => {
      if (!selectedDay || !current) {
        return {
          id: createPlannerId(),
          title: response.title,
          planType: request.planType,
          startDate: request.startDate,
          endDate: request.endDate,
          examDate: request.examDate || '',
          generationSource: 'ai',
          createdAt: now,
          updatedAt: now,
          sessions: parsedSessions,
          request,
        }
      }
      return {
        ...current,
        updatedAt: now,
        sessions: [...current.sessions.filter(item => item.scheduledDate !== selectedDay), ...parsedSessions],
      }
    })
    setPlanEditing(false)
    setPlanError('')
  }

  async function generatePlan(event) {
    event.preventDefault()
    setGeneratingPlan(true)
    setPlanError('')
    try {
      const request = createGeneratorRequest(generator, data.preferences, data.tasks)
      await requestPlan(request)
      setNotice('Your plan is ready to review. It has not been saved yet.')
    } catch (error) {
      setPlanError(errorText(error, 'Study plan generation failed.'))
    } finally {
      setGeneratingPlan(false)
    }
  }

  async function regeneratePlan() {
    if (!planPreview?.request) return
    setGeneratingPlan(true)
    setPlanError('')
    try {
      await requestPlan(planPreview.request)
      setNotice('A fresh plan preview is ready. It has not been saved yet.')
    } catch (error) {
      setPlanError(errorText(error, 'Study plan regeneration failed.'))
    } finally {
      setGeneratingPlan(false)
    }
  }

  async function regenerateDay(date) {
    if (!planPreview?.request) return
    const request = { ...planPreview.request, planType: 'daily', startDate: date, endDate: date }
    setGeneratingPlan(true)
    setPlanError('')
    try {
      await requestPlan(request, date)
      setNotice(`${formatDay(date)} has a new study plan preview.`)
    } catch (error) {
      setPlanError(errorText(error, 'This day could not be regenerated.'))
    } finally {
      setGeneratingPlan(false)
    }
  }

  async function savePlan() {
    if (!planPreview?.sessions.length) return setPlanError('Add at least one session before saving this plan.')
    const invalidSession = planPreview.sessions.find(session => (
      !session.title.trim() || !session.subject.trim() || !session.topic.trim()
      || !validDateKey(session.scheduledDate)
      || session.scheduledDate < planPreview.startDate || session.scheduledDate > planPreview.endDate
      || minutesFromTime(session.startTime) < minutesFromTime(data.preferences.preferredStartTime)
      || minutesFromTime(session.startTime) + Number(session.durationMinutes) > minutesFromTime(data.preferences.preferredEndTime)
      || Number(session.durationMinutes) < 5
      || Number(session.durationMinutes) > data.preferences.sessionDurationMinutes
    ))
    if (invalidSession) return setPlanError(`Review the title, subject, topic, date, and available time for “${invalidSession.title}”.`)
    const conflicts = planPreview.sessions.flatMap(session => (
      dataRef.current.tasks
        .filter(task => task.status !== 'completed' && overlaps(session, task))
        .map(task => `${session.title} overlaps ${task.title} on ${formatDay(session.scheduledDate)}.`)
    ))
    for (let index = 0; index < planPreview.sessions.length; index += 1) {
      for (let other = index + 1; other < planPreview.sessions.length; other += 1) {
        if (overlaps(planPreview.sessions[index], planPreview.sessions[other])) {
          conflicts.push(`${planPreview.sessions[index].title} overlaps ${planPreview.sessions[other].title}.`)
        }
      }
    }
    if (conflicts.length) return setPlanError(`Resolve schedule conflicts before saving: ${conflicts.slice(0, 3).join(' ')}`)
    setSavingPlan(true)
    setPlanError('')
    const now = new Date().toISOString()
    const plan = {
      id: planPreview.id,
      title: planPreview.title,
      planType: planPreview.planType,
      startDate: planPreview.startDate,
      endDate: planPreview.endDate,
      examDate: planPreview.examDate || '',
      generationSource: 'ai',
      createdAt: planPreview.createdAt,
      updatedAt: now,
      approvalStatus: 'approved',
    }
    const approvedTasks = planPreview.sessions.map(session => ({
      ...session,
      planId: plan.id,
      updatedAt: now,
      generationSource: 'ai',
    }))
    updateData(current => ({
      ...current,
      plans: [plan, ...current.plans.filter(item => item.id !== plan.id)],
      tasks: [...approvedTasks, ...current.tasks].sort((left, right) => `${left.scheduledDate}T${left.startTime}`.localeCompare(`${right.scheduledDate}T${right.startTime}`)),
    }))
    try {
      await persistApprovedPlan(userId, plan, approvedTasks)
      setSyncMessage('Your approved study plan is saved to your account.')
    } catch (error) {
      setSyncMessage(`Plan is saved in this browser, but could not sync: ${errorText(error, 'Sync failed')}`)
    } finally {
      setSavingPlan(false)
    }
    setSelectedDate(plan.startDate)
    setPlanPreview(null)
    setNotice('Your approved study plan has been added to the calendar.')
  }

  function updatePreviewSession(sessionId, field, value) {
    setPlanPreview(current => current ? ({
      ...current,
      sessions: current.sessions.map(session => session.id === sessionId
        ? { ...session, [field]: field === 'durationMinutes' ? Number(value) : value, updatedAt: new Date().toISOString() }
        : session),
    }) : current)
  }

  function addPreviewSession() {
    if (!planPreview) return
    const session = makePlannerTask({
      title: 'New study session',
      subject: toGeneratorSubjects(generator.subjectText)[0]?.name || '',
      topic: 'Topic to review',
      description: '',
      category: 'learn',
      scheduledDate: selectedDate >= planPreview.startDate && selectedDate <= planPreview.endDate ? selectedDate : planPreview.startDate,
      startTime: data.preferences.preferredStartTime,
      durationMinutes: Math.min(30, data.preferences.sessionDurationMinutes),
      priority: 'medium',
      deadline: '',
      notes: '',
      generationSource: 'manual',
    }, userId)
    setPlanPreview(current => current ? { ...current, sessions: [...current.sessions, session] } : current)
  }

  async function deletePlan(plan) {
    updateData(current => ({
      ...current,
      plans: current.plans.filter(item => item.id !== plan.id),
      tasks: current.tasks.map(task => task.planId === plan.id ? { ...task, planId: '' } : task),
      pendingPlanDeletes: [...new Set([...(current.pendingPlanDeletes || []), plan.id])],
    }))
    try {
      await deletePlannerPlanRemote(userId, plan.id)
      updateData(current => ({ ...current, pendingPlanDeletes: current.pendingPlanDeletes.filter(id => id !== plan.id) }))
      setNotice('Saved plan removed. Its study tasks remain on your calendar.')
    } catch (error) {
      setSyncMessage(`The plan was removed locally but could not sync: ${errorText(error, 'Sync failed')}`)
    }
  }

  function startTask(task) {
    navigateTo(`/focus-room?plannerTask=${encodeURIComponent(task.id)}`)
  }

  const selectedDateTasks = dayTasks(tasks, selectedDate)
  const chartMax = Math.max(1, ...weekActivity.map(day => day.seconds), ...weekActivity.map(day => day.planned))
  const examPlans = data.plans.filter(plan => plan.planType === 'exam' && plan.examDate && plan.examDate >= todayKey)
  const nextExam = examPlans.sort((left, right) => left.examDate.localeCompare(right.examDate))[0]

  return (
    <div className="study-planner-page">
      <header className="sp-page-heading">
        <div>
          <span className="sp-eyebrow"><CalendarDays size={14} /> YOUR PERSONAL STUDY PLAN</span>
          <h1>Study Planner</h1>
          <p>Plan your learning. Stay consistent. Achieve more.</p>
        </div>
        <div className="sp-heading-actions">
          <button type="button" className="sp-button sp-button-secondary" onClick={() => setPreferencesOpen(true)}><Settings2 size={16} /> Preferences</button>
          <button type="button" className="sp-button sp-button-primary" onClick={() => { setPlanError(''); openGenerator() }}><Sparkles size={16} /> Create Study Plan</button>
        </div>
      </header>

      <section className="sp-welcome" aria-label="Study Planner welcome">
        <div>
          <span><Sparkles size={14} /> A LITTLE PROGRESS, EVERY DAY</span>
          <h2>Small steps every day lead to big achievements.</h2>
          <p>{formatDay(todayKey)} · {pendingToday ? `${pendingToday} task${pendingToday === 1 ? '' : 's'} still to do today` : 'Your study journey starts here.'}</p>
        </div>
        <div className="sp-welcome-art" aria-hidden="true"><BookOpen size={42} /><span /><i /></div>
      </section>

      {(syncMessage || focusError) && (
        <div className={`sp-status ${syncMessage?.toLowerCase().includes('could not') || focusError ? 'is-warning' : ''}`} role="status">
          <TriangleAlert size={16} /><span>{[syncMessage, focusError].filter(Boolean).join(' ')}</span>
        </div>
      )}
      {notice && <div className="sp-notice" role="status"><CheckCircle2 size={16} />{notice}<button type="button" onClick={() => setNotice('')} aria-label="Dismiss message"><X size={14} /></button></div>}

      <section className="sp-overview" aria-label="Study overview">
        <article className="sp-overview-card pastel-blue"><span><ListChecks size={18} /></span><div><small>Today's tasks</small><strong>{todayTasks.length}</strong><em>{pendingToday} pending</em></div></article>
        <article className="sp-overview-card pastel-sage"><span><CheckCircle2 size={18} /></span><div><small>Completed today</small><strong>{completedToday}</strong><em>of {todayTasks.length || 0} planned</em></div></article>
        <article className="sp-overview-card pastel-lavender"><span><Clock3 size={18} /></span><div><small>Planned study time</small><strong>{formatHours(plannedTodayMinutes)}</strong><em>{formatFocusDuration(actualTodaySeconds)} focused</em></div></article>
        <article className="sp-overview-card pastel-peach"><span><Target size={18} /></span><div><small>Weekly completion</small><strong>{thisWeekTasks.length ? `${weeklyCompletion}%` : '—'}</strong><em>{thisWeekTasks.length ? `${completedWeek} of ${thisWeekTasks.length} tasks` : 'No tasks planned yet'}</em></div></article>
      </section>

      <section className="sp-calendar-panel" aria-label="Study calendar">
        <div className="sp-section-heading">
          <div><span className="sp-section-kicker">PLAN YOUR TIME</span><h2>Study calendar</h2></div>
          <div className="sp-calendar-actions">
            <div className="sp-view-switch" role="group" aria-label="Calendar view">
              {[['day', 'Day'], ['week', 'Week'], ['month', 'Month']].map(([value, label]) => (
                <button type="button" key={value} className={viewType === value ? 'is-active' : ''} onClick={() => setViewType(value)} aria-pressed={viewType === value}>{label}</button>
              ))}
            </div>
            <button type="button" className="sp-icon-button" onClick={() => navigateCalendar(-1)} aria-label="Previous period"><ChevronLeft size={18} /></button>
            <button type="button" className="sp-button sp-button-secondary sp-today-button" onClick={() => setSelectedDate(todayKey)}>Today</button>
            <button type="button" className="sp-icon-button" onClick={() => navigateCalendar(1)} aria-label="Next period"><ChevronRight size={18} /></button>
          </div>
        </div>
        <div className="sp-calendar-title">
          <h3>{viewType === 'month'
            ? dateFromKey(selectedDate).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
            : viewType === 'week'
              ? `${formatDay(dateKeys[0], { month: 'short', day: 'numeric' })} – ${formatDay(dateKeys[6], { month: 'short', day: 'numeric', year: 'numeric' })}`
              : formatDay(selectedDate)}</h3>
          <button type="button" className="sp-text-button" onClick={() => openTaskForm(null, selectedDate)}><Plus size={15} /> Add task</button>
        </div>
        <div className={`sp-calendar-grid ${viewType === 'day' ? 'is-day' : ''} ${viewType === 'month' ? 'is-month' : ''}`}>
          {(viewType === 'day' ? [weekdayName(selectedDate)] : PLANNER_DAYS).map(day => <div className="sp-calendar-weekday" key={day}>{day.slice(0, 3)}</div>)}
          {dateKeys.map(date => (
            <CalendarCell
              key={date}
              date={date}
              selected={date === selectedDate}
              today={date === todayKey}
              tasks={dayTasks(tasks, date)}
              onSelect={setSelectedDate}
              onOpenTask={setSelectedTask}
            />
          ))}
        </div>
        <div className="sp-calendar-legend"><span><i className="is-high" /> Priority task</span><span><i className="is-complete" /> Completed</span><span>{selectedDateTasks.length} tasks on {formatDay(selectedDate, { month: 'short', day: 'numeric' })}</span></div>
      </section>

      <div className="sp-main-grid">
        <section className="sp-panel sp-today-panel" aria-labelledby="sp-today-heading">
          <header className="sp-section-heading">
            <div><span className="sp-section-kicker">YOUR DAILY ROUTINE</span><h2 id="sp-today-heading">Today's Study Plan</h2></div>
            <button type="button" className="sp-text-button" onClick={() => { setSelectedDate(todayKey); setViewType('day') }}>View today <ArrowRight size={15} /></button>
          </header>
          {loading ? <div className="sp-empty"><LoaderCircle className="sp-spin" size={20} />Loading your schedule…</div> : todayTasks.length ? (
            <div className="sp-task-list">
              {todayTasks.map(task => <TaskRow key={task.id} task={task} actualSeconds={actualByTask.get(task.id) || 0} onOpen={setSelectedTask} onToggle={toggleTask} onStart={startTask} />)}
            </div>
          ) : (
            <div className="sp-empty-state">
              <span><CalendarDays size={23} /></span>
              <strong>Your study journey starts here.</strong>
              <p>Create your first study task to build a routine for today.</p>
              <button type="button" className="sp-button sp-button-primary" onClick={() => openTaskForm(null, todayKey)}><Plus size={16} /> Create a study task</button>
            </div>
          )}
        </section>

        <section className="sp-panel sp-deadlines-panel" aria-labelledby="sp-deadlines-heading">
          <header className="sp-section-heading"><div><span className="sp-section-kicker">STAY ON TRACK</span><h2 id="sp-deadlines-heading">Upcoming deadlines</h2></div><AlarmClock size={19} /></header>
          {upcomingDeadlines.length ? (
            <div className="sp-deadline-list">
              {upcomingDeadlines.map(task => (
                <button type="button" key={task.id} className="sp-deadline" onClick={() => setSelectedTask(task)}>
                  <span>{task.deadline === todayKey ? 'Today' : formatDay(task.deadline, { month: 'short', day: 'numeric' })}</span>
                  <strong>{task.title}</strong><small>{task.subject || 'Study task'} · {Math.max(0, Math.ceil((dateFromKey(task.deadline) - dateFromKey(todayKey)) / 86400000))} days</small>
                </button>
              ))}
            </div>
          ) : <p className="sp-quiet-empty">No upcoming deadlines. Add a task deadline to keep it in view.</p>}
          {nextExam ? (
            <div className="sp-exam-callout"><GraduationCap size={17} /><span><strong>{nextExam.title}</strong><small>Exam in {Math.max(0, Math.ceil((dateFromKey(nextExam.examDate) - dateFromKey(todayKey)) / 86400000))} days</small></span></div>
          ) : (
            <button type="button" className="sp-link-card" onClick={() => openGenerator('exam')}>
              <GraduationCap size={17} /><span>Prepare for an exam<small>Create an exam-focused study plan</small></span><ChevronRight size={16} />
            </button>
          )}
        </section>
      </div>

      <section className="sp-panel sp-plan-panel" aria-labelledby="sp-ai-heading">
        <header className="sp-section-heading">
          <div><span className="sp-section-kicker">PERSONALISED WITH AI</span><h2 id="sp-ai-heading">Generate My Study Plan</h2></div>
          <span className="sp-ai-badge"><Sparkles size={14} /> Secure Gemini service</span>
        </header>
        <p className="sp-panel-intro">Tell StudyMate what you need to study. Let AI organise a schedule around your real availability.</p>
        <form className="sp-generator-form" onSubmit={generatePlan}>
          <label><span>Plan type</span><select value={generator.planType} onChange={event => changePlanType(event.target.value)}>{PLAN_TYPES.map(option => <option value={option.value} key={option.value}>{option.label}</option>)}</select></label>
          <label><span>Starts</span><input type="date" value={generator.startDate} onChange={event => setGenerator(current => ({ ...current, startDate: event.target.value, endDate: current.planType === 'daily' ? event.target.value : current.endDate }))} required /></label>
          <label><span>Ends</span><input type="date" value={generator.endDate} min={generator.startDate} onChange={event => setGenerator(current => ({ ...current, endDate: event.target.value }))} required /></label>
          {generator.planType === 'exam' && <label><span>Exam date</span><input type="date" value={generator.examDate} min={generator.startDate} onChange={event => setGenerator(current => ({ ...current, examDate: event.target.value }))} required /></label>}
          <label className="sp-span-all"><span>Subjects and topics <small>One per line: Subject: topic, chapter</small></span><textarea value={generator.subjectText} onChange={event => setGenerator(current => ({ ...current, subjectText: event.target.value }))} placeholder={'Mathematics: Trigonometry, Functions\nBiology: Cell structure, Genetics'} rows={3} required /></label>
          <label><span>School / college hours <small>One weekday/date per line, 24-hour time</small></span><textarea value={generator.schoolHours} onChange={event => setGenerator(current => ({ ...current, schoolHours: event.target.value }))} placeholder={'Monday 09:00-15:00\nTuesday 09:00-15:00'} rows={2} /></label>
          <label><span>Other commitments <small>Use weekday/date and 24-hour time ranges</small></span><textarea value={generator.commitments} onChange={event => setGenerator(current => ({ ...current, commitments: event.target.value }))} placeholder={'Tuesday 17:00-18:00\n2026-12-05 10:00-12:00'} rows={2} /></label>
          <label><span>Weak subjects <small>Only used if you identify them</small></span><input value={generator.weakSubjects} onChange={event => setGenerator(current => ({ ...current, weakSubjects: event.target.value }))} placeholder="Comma-separated, optional" /></label>
          <label><span>Stronger subjects</span><input value={generator.strongSubjects} onChange={event => setGenerator(current => ({ ...current, strongSubjects: event.target.value }))} placeholder="Comma-separated, optional" /></label>
          <div className="sp-checkbox-options">
            <label><input type="checkbox" checked={generator.includeRevision} onChange={event => setGenerator(current => ({ ...current, includeRevision: event.target.checked }))} /> Add revision sessions</label>
            <label><input type="checkbox" checked={generator.includeMockTests} onChange={event => setGenerator(current => ({ ...current, includeMockTests: event.target.checked }))} /> Include mock tests</label>
          </div>
          <div className="sp-generator-summary"><Clock3 size={16} /><span>Available {data.preferences.availableDays.join(', ') || 'no days selected'} · {data.preferences.dailyAvailableHours} hours/day · {formatTime(data.preferences.preferredStartTime)}–{formatTime(data.preferences.preferredEndTime)} · {data.preferences.sessionDurationMinutes} min sessions</span><button type="button" className="sp-text-button" onClick={() => setPreferencesOpen(true)}>Adjust availability</button></div>
          {planError && <p className="sp-form-error sp-span-all" role="alert">{planError}</p>}
          <button className="sp-button sp-button-primary sp-generate-button" type="submit" disabled={generatingPlan}>
            {generatingPlan ? <><LoaderCircle className="sp-spin" size={17} /> Building a realistic schedule…</> : <><Sparkles size={17} /> Generate My Study Plan with AI</>}
          </button>
        </form>

        {planPreview && (
          <section className="sp-plan-preview" aria-label="Generated plan preview">
            <header className="sp-preview-heading">
              <div><span className="sp-section-kicker">REVIEW BEFORE SAVING</span><h3>{planPreview.title}</h3><p>{formatDay(planPreview.startDate, { month: 'short', day: 'numeric' })} – {formatDay(planPreview.endDate, { month: 'short', day: 'numeric', year: 'numeric' })} · {planPreview.sessions.length} sessions · Not saved yet</p></div>
              <button type="button" className="sp-icon-button" onClick={() => setPlanPreview(null)} aria-label="Discard plan preview"><X size={17} /></button>
            </header>
            <div className="sp-preview-actions">
              <button type="button" className="sp-button sp-button-secondary" onClick={() => setPlanEditing(value => !value)}><Pencil size={15} /> {planEditing ? 'Done editing' : 'Edit plan'}</button>
              <button type="button" className="sp-button sp-button-secondary" onClick={regeneratePlan} disabled={generatingPlan}><RefreshCw size={15} /> Regenerate</button>
              <button type="button" className="sp-button sp-button-secondary" onClick={addPreviewSession}><Plus size={15} /> Add session</button>
              <button type="button" className="sp-button sp-button-primary" onClick={savePlan} disabled={savingPlan || generatingPlan}>{savingPlan ? <LoaderCircle className="sp-spin" size={15} /> : <Save size={15} />} Save My Study Plan</button>
            </div>
            <div className="sp-preview-sessions">
              {planPreview.sessions.map(session => (
                <article className="sp-preview-session" key={session.id}>
                  {planEditing ? (
                    <div className="sp-preview-edit-fields">
                      <label><span>Title</span><input value={session.title} onChange={event => updatePreviewSession(session.id, 'title', event.target.value)} /></label>
                      <label><span>Subject</span><input value={session.subject} onChange={event => updatePreviewSession(session.id, 'subject', event.target.value)} /></label>
                      <label><span>Topic</span><input value={session.topic} onChange={event => updatePreviewSession(session.id, 'topic', event.target.value)} /></label>
                      <label><span>Date</span><input type="date" value={session.scheduledDate} onChange={event => updatePreviewSession(session.id, 'scheduledDate', event.target.value)} /></label>
                      <label><span>Start</span><input type="time" value={session.startTime} onChange={event => updatePreviewSession(session.id, 'startTime', event.target.value)} /></label>
                      <label><span>Minutes</span><input type="number" min="5" max="180" value={session.durationMinutes} onChange={event => updatePreviewSession(session.id, 'durationMinutes', event.target.value)} /></label>
                      <label><span>Category</span><select value={session.category} onChange={event => updatePreviewSession(session.id, 'category', event.target.value)}>{PLANNER_CATEGORIES.map(category => <option key={category.value} value={category.value}>{category.label}</option>)}</select></label>
                      <label><span>Priority</span><select value={session.priority} onChange={event => updatePreviewSession(session.id, 'priority', event.target.value)}>{PRIORITIES.map(priority => <option key={priority} value={priority}>{priority}</option>)}</select></label>
                      <label className="sp-span-all"><span>Details</span><textarea value={session.description} onChange={event => updatePreviewSession(session.id, 'description', event.target.value)} rows={2} /></label>
                    </div>
                  ) : (
                    <div className="sp-preview-session-main">
                      <span className="sp-preview-date">{formatDay(session.scheduledDate, { weekday: 'short', month: 'short', day: 'numeric' })} · {formatTime(session.startTime)} – {formatTime(timeFromMinutes(minutesFromTime(session.startTime) + Number(session.durationMinutes)))}</span>
                      <strong>{session.title}</strong><span>{session.subject} · {session.topic}</span>
                      <small>{session.durationMinutes} min · {PLANNER_CATEGORIES.find(category => category.value === session.category)?.label || 'Study'} · {session.description}</small>
                    </div>
                  )}
                  <button type="button" className="sp-icon-button sp-remove-session" onClick={() => setPlanPreview(current => ({ ...current, sessions: current.sessions.filter(item => item.id !== session.id) }))} aria-label={`Remove ${session.title}`}><Trash2 size={15} /></button>
                </article>
              ))}
            </div>
            {Array.from(new Set(planPreview.sessions.map(session => session.scheduledDate))).sort().map(date => (
              <button type="button" key={date} className="sp-text-button sp-regenerate-day" onClick={() => regenerateDay(date)} disabled={generatingPlan}><RefreshCw size={14} /> Regenerate {weekdayName(date)}</button>
            ))}
            {planError && <p className="sp-form-error" role="alert">{planError}</p>}
          </section>
        )}
      </section>

      <div className="sp-main-grid sp-bottom-grid">
        <section className="sp-panel sp-analytics-panel" aria-labelledby="sp-progress-heading">
          <header className="sp-section-heading"><div><span className="sp-section-kicker">REAL STUDY ACTIVITY</span><h2 id="sp-progress-heading">My Study Progress</h2></div><Activity size={18} /></header>
          <div className="sp-analytics-stats">
            <div><small>Planned this week</small><strong>{formatHours(thisWeekTasks.reduce((sum, task) => sum + task.durationMinutes, 0))}</strong></div>
            <div><small>Actual focus time</small><strong>{formatFocusDuration(sessions.filter(session => localDateKey(new Date(session.startedAt)) >= currentWeekStart && localDateKey(new Date(session.startedAt)) <= shiftDate(currentWeekStart, 6)).reduce((sum, session) => sum + Number(session.actualSeconds || 0), 0))}</strong></div>
            <div><small>Tasks done</small><strong>{completedWeek}/{thisWeekTasks.length}</strong></div>
            <div><small>Consistency</small><strong>{thisWeekTasks.length ? `${weeklyCompletion}%` : '—'}</strong></div>
          </div>
          <div className="sp-week-chart" role="img" aria-label="Weekly planned and actual study time">
            {weekActivity.map(day => (
              <div className="sp-chart-day" key={day.date} aria-label={`${formatDay(day.date)}: ${formatFocusDuration(day.seconds)} actual, ${formatFocusDuration(day.planned)} planned`}>
                <div className="sp-chart-bars">
                  <span className="sp-bar-planned" style={{ height: `${(day.planned / chartMax) * 100}%` }} />
                  <span className="sp-bar-actual" style={{ height: `${(day.seconds / chartMax) * 100}%` }} />
                </div>
                <small>{formatDay(day.date, { weekday: 'short' })}</small>
              </div>
            ))}
          </div>
          <div className="sp-chart-legend"><span><i className="sp-bar-planned" /> Planned</span><span><i className="sp-bar-actual" /> Focus time</span></div>
          {actualBySubject.length ? (
            <div className="sp-subject-time">
              <h3>Focus time by subject</h3>
              {actualBySubject.map(([subject, seconds]) => (
                <div className="sp-subject-progress" key={subject}><span>{subject}</span><div><i style={{ width: `${Math.max(2, seconds / actualBySubject[0][1] * 100)}%` }} /></div><small>{formatFocusDuration(seconds)}</small></div>
              ))}
            </div>
          ) : <p className="sp-quiet-empty">{focusError || 'Complete a linked Focus Room session to see actual study time here.'}</p>}
        </section>

        <section className="sp-panel sp-revision-panel" aria-labelledby="sp-revision-heading">
          <header className="sp-section-heading"><div><span className="sp-section-kicker">REVISIT WHAT MATTERS</span><h2 id="sp-revision-heading">Smart Revision</h2></div><BookOpen size={18} /></header>
          <p className="sp-panel-intro">Schedule repeat revision for any subject or topic. Priorities come from the subjects you identify, not assumptions about your results.</p>
          <button type="button" className="sp-link-card" onClick={() => { openTaskForm(null, selectedDate); setTaskDraft(current => ({ ...current, category: 'revision', title: 'Revision session' })) }}><RefreshCw size={17} /><span>Schedule a revision<small>Choose a subject, topic and repeat date</small></span><ChevronRight size={16} /></button>
          <div className="sp-shortcut-grid">
            <button type="button" onClick={() => navigateTo('/flashcards')}><BookOpen size={16} /> Revise with Flashcards</button>
            <button type="button" onClick={() => navigateTo('/practice-zone')}><Target size={16} /> Practise Questions</button>
            <button type="button" onClick={() => navigateTo('/mistake-book')}><GraduationCap size={16} /> Review My Mistakes</button>
          </div>
          <div className="sp-reminder-settings">
            <Bell size={16} /><span><strong>In-app reminders</strong><small>Only fire while StudyMate is open</small></span>
            <button type="button" className="sp-text-button" onClick={enableBrowserAlerts}>{browserAlertsEnabled ? 'Browser alerts on' : 'Enable browser alerts'}</button>
          </div>
          <p className="sp-footnote">Browser reminders cannot run while the browser is closed. No server-side notification service is configured.</p>
        </section>
      </div>

      {data.plans.length > 0 && (
        <section className="sp-panel sp-saved-plans" aria-labelledby="sp-saved-plans-heading">
          <header className="sp-section-heading"><div><span className="sp-section-kicker">APPROVED TIMETABLES</span><h2 id="sp-saved-plans-heading">My Study Plans</h2></div><span>{data.plans.length} saved</span></header>
          <div className="sp-plan-list">
            {data.plans.map(plan => (
              <article className="sp-saved-plan" key={plan.id}>
                <button type="button" onClick={() => { setSelectedDate(plan.startDate); setViewType('week') }}><strong>{plan.title}</strong><span>{PLAN_TYPES.find(type => type.value === plan.planType)?.label || plan.planType} · {plan.startDate} – {plan.endDate}</span></button>
                <button type="button" className="sp-icon-button" onClick={() => deletePlan(plan)} aria-label={`Delete ${plan.title}`}><Trash2 size={15} /></button>
              </article>
            ))}
          </div>
        </section>
      )}

      {taskFormOpen && (
        <div className="sp-modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setTaskFormOpen(false) }}>
          <section className="sp-modal" role="dialog" aria-modal="true" aria-labelledby="sp-task-form-title">
            <header><div><span className="sp-section-kicker">{editingTaskId ? 'UPDATE YOUR SCHEDULE' : 'PLAN A STUDY SESSION'}</span><h2 id="sp-task-form-title">{editingTaskId ? 'Edit study task' : 'Create study task'}</h2></div><button type="button" className="sp-icon-button" onClick={() => setTaskFormOpen(false)} aria-label="Close form"><X size={17} /></button></header>
            <form className="sp-task-form" onSubmit={saveTask}>
              <label className="sp-span-all"><span>Task title *</span><input autoFocus maxLength="120" value={taskDraft.title} onChange={event => setTaskDraft(current => ({ ...current, title: event.target.value }))} required placeholder="e.g. Revise quadratic equations" /></label>
              <label><span>Subject</span><input maxLength="80" value={taskDraft.subject} onChange={event => setTaskDraft(current => ({ ...current, subject: event.target.value }))} placeholder="Any subject" /></label>
              <label><span>Topic or chapter</span><input maxLength="160" value={taskDraft.topic} onChange={event => setTaskDraft(current => ({ ...current, topic: event.target.value }))} placeholder="Chapter or concept" /></label>
              <label><span>Study date *</span><input type="date" value={taskDraft.scheduledDate} onChange={event => setTaskDraft(current => ({ ...current, scheduledDate: event.target.value }))} required /></label>
              <label><span>Start time *</span><input type="time" value={taskDraft.startTime} onChange={event => setTaskDraft(current => ({ ...current, startTime: event.target.value }))} required /></label>
              <label><span>Duration (minutes) *</span><input type="number" min="1" max="720" value={taskDraft.durationMinutes} onChange={event => setTaskDraft(current => ({ ...current, durationMinutes: event.target.value }))} required /></label>
              <label><span>Priority</span><select value={taskDraft.priority} onChange={event => setTaskDraft(current => ({ ...current, priority: event.target.value }))}>{PRIORITIES.map(priority => <option key={priority} value={priority}>{priority[0].toUpperCase() + priority.slice(1)}</option>)}</select></label>
              <label><span>Category</span><select value={taskDraft.category} onChange={event => setTaskDraft(current => ({ ...current, category: event.target.value }))}>{PLANNER_CATEGORIES.map(category => <option key={category.value} value={category.value}>{category.label}</option>)}</select></label>
              {taskDraft.category === 'revision' && !editingTaskId && (
                <>
                  <label><span>Repeat frequency</span><select value={taskDraft.repeatFrequency} onChange={event => setTaskDraft(current => ({ ...current, repeatFrequency: event.target.value }))}><option value="none">One revision</option><option value="every-3-days">Every 3 days</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option></select></label>
                  {taskDraft.repeatFrequency !== 'none' && <label><span>Number of revisions</span><input type="number" min="2" max="12" value={taskDraft.repeatCount} onChange={event => setTaskDraft(current => ({ ...current, repeatCount: event.target.value }))} /></label>}
                </>
              )}
              <label><span>Optional deadline</span><input type="date" value={taskDraft.deadline || ''} onChange={event => setTaskDraft(current => ({ ...current, deadline: event.target.value }))} /></label>
              <label><span>Reminder</span><select value={taskDraft.reminderMinutes ?? ''} onChange={event => setTaskDraft(current => ({ ...current, reminderMinutes: event.target.value }))}>{REMINDER_OPTIONS.map(option => <option value={option.value} key={option.value}>{option.label}</option>)}</select></label>
              {browserAlertsEnabled && <label><span>Notification type</span><select value={taskDraft.notificationType} onChange={event => setTaskDraft(current => ({ ...current, notificationType: event.target.value }))}><option value="in_app">In-app reminder</option><option value="browser">Browser notification</option></select></label>}
              <label className="sp-span-all"><span>Description</span><textarea rows={2} maxLength="2000" value={taskDraft.description} onChange={event => setTaskDraft(current => ({ ...current, description: event.target.value }))} /></label>
              <label className="sp-span-all"><span>Notes</span><textarea rows={2} maxLength="2000" value={taskDraft.notes} onChange={event => setTaskDraft(current => ({ ...current, notes: event.target.value }))} /></label>
              {taskError && <p className="sp-form-error sp-span-all" role="alert">{taskError}</p>}
              {overlapWarning.length > 0 && (
                <div className="sp-overlap-warning sp-span-all" role="alert">
                  <TriangleAlert size={17} /><div><strong>This task overlaps your existing schedule.</strong><p>{overlapWarning.map(task => task.title).join(', ')}</p><small>You can go back and adjust the time or continue with the overlap.</small></div>
                </div>
              )}
              <footer className="sp-modal-actions sp-span-all">
                <button type="button" className="sp-button sp-button-secondary" onClick={() => setTaskFormOpen(false)}>Cancel</button>
                {overlapWarning.length
                  ? <button type="button" className="sp-button sp-button-primary" onClick={() => saveTask(null, true)}><Save size={15} /> Save despite overlap</button>
                  : <button type="submit" className="sp-button sp-button-primary"><Save size={15} /> {editingTaskId ? 'Save changes' : 'Save task'}</button>}
              </footer>
            </form>
          </section>
        </div>
      )}

      {preferencesOpen && (
        <div className="sp-modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setPreferencesOpen(false) }}>
          <section className="sp-modal sp-preferences-modal" role="dialog" aria-modal="true" aria-labelledby="sp-preferences-title">
            <header><div><span className="sp-section-kicker">MAKE IT YOURS</span><h2 id="sp-preferences-title">Study availability & goals</h2></div><button type="button" className="sp-icon-button" onClick={() => setPreferencesOpen(false)} aria-label="Close preferences"><X size={17} /></button></header>
            <form className="sp-task-form" onSubmit={savePreferences}>
              <fieldset className="sp-span-all"><legend>Available study days</legend><div className="sp-day-checkboxes">{PLANNER_DAYS.map(day => <label key={day}><input type="checkbox" checked={preferenceDraft.availableDays.includes(day)} onChange={event => setPreferenceDraft(current => ({ ...current, availableDays: event.target.checked ? [...current.availableDays, day] : current.availableDays.filter(value => value !== day) }))} />{day.slice(0, 3)}</label>)}</div></fieldset>
              <label><span>Hours available per day</span><input type="number" min="0.25" max="16" step="0.25" value={preferenceDraft.dailyAvailableHours} onChange={event => setPreferenceDraft(current => ({ ...current, dailyAvailableHours: Number(event.target.value) }))} /></label>
              <label><span>Daily study goal (minutes)</span><input type="number" min="15" max="960" step="15" value={preferenceDraft.dailyGoalMinutes} onChange={event => setPreferenceDraft(current => ({ ...current, dailyGoalMinutes: Number(event.target.value) }))} /></label>
              <label><span>Weekly study goal (hours)</span><input type="number" min="1" max="80" step="0.5" value={preferenceDraft.weeklyGoalHours} onChange={event => setPreferenceDraft(current => ({ ...current, weeklyGoalHours: Number(event.target.value) }))} /></label>
              <label><span>Preferred start</span><input type="time" value={preferenceDraft.preferredStartTime} onChange={event => setPreferenceDraft(current => ({ ...current, preferredStartTime: event.target.value }))} /></label>
              <label><span>Preferred end</span><input type="time" value={preferenceDraft.preferredEndTime} onChange={event => setPreferenceDraft(current => ({ ...current, preferredEndTime: event.target.value }))} /></label>
              <label><span>Session duration (minutes)</span><input type="number" min="10" max="180" step="5" value={preferenceDraft.sessionDurationMinutes} onChange={event => setPreferenceDraft(current => ({ ...current, sessionDurationMinutes: Number(event.target.value) }))} /></label>
              <label><span>Break duration (minutes)</span><input type="number" min="0" max="60" step="5" value={preferenceDraft.breakDurationMinutes} onChange={event => setPreferenceDraft(current => ({ ...current, breakDurationMinutes: Number(event.target.value) }))} /></label>
              <label><span>Default priority</span><select value={preferenceDraft.defaultPriority} onChange={event => setPreferenceDraft(current => ({ ...current, defaultPriority: event.target.value }))}>{PRIORITIES.map(priority => <option key={priority} value={priority}>{priority}</option>)}</select></label>
              <label><span>Default reminder</span><select value={preferenceDraft.defaultReminderMinutes ?? ''} onChange={event => setPreferenceDraft(current => ({ ...current, defaultReminderMinutes: event.target.value === '' ? null : Number(event.target.value) }))}>{REMINDER_OPTIONS.map(option => <option value={option.value} key={option.value}>{option.label}</option>)}</select></label>
              <label className="sp-span-all"><span>School / college hours (optional)</span><textarea rows={2} value={preferenceDraft.schoolHours} onChange={event => setPreferenceDraft(current => ({ ...current, schoolHours: event.target.value }))} placeholder={'Monday 09:00-15:00\nWednesday 09:00-13:00'} /></label>
              <label className="sp-span-all"><span>Existing commitments (optional)</span><textarea rows={2} value={preferenceDraft.commitments} onChange={event => setPreferenceDraft(current => ({ ...current, commitments: event.target.value }))} placeholder="Tuesday 17:00-18:00" /></label>
              <label><span>Weak subjects (self-identified)</span><input value={preferenceDraft.weakSubjects.join(', ')} onChange={event => setPreferenceDraft(current => ({ ...current, weakSubjects: event.target.value.split(',').map(item => item.trim()).filter(Boolean) }))} /></label>
              <label><span>Stronger subjects (self-identified)</span><input value={preferenceDraft.strongSubjects.join(', ')} onChange={event => setPreferenceDraft(current => ({ ...current, strongSubjects: event.target.value.split(',').map(item => item.trim()).filter(Boolean) }))} /></label>
              {preferenceError && <p className="sp-form-error sp-span-all" role="alert">{preferenceError}</p>}
              <footer className="sp-modal-actions sp-span-all"><button type="button" className="sp-button sp-button-secondary" onClick={() => setPreferencesOpen(false)}>Cancel</button><button type="submit" className="sp-button sp-button-primary"><Save size={15} /> Save preferences</button></footer>
            </form>
          </section>
        </div>
      )}

      {selectedTask && (
        <div className="sp-modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setSelectedTask(null) }}>
          <section className="sp-modal sp-task-details" role="dialog" aria-modal="true" aria-labelledby="sp-task-details-title">
            <header><div><span className="sp-section-kicker">{PLANNER_CATEGORIES.find(category => category.value === selectedTask.category)?.label || 'Study task'}</span><h2 id="sp-task-details-title">{selectedTask.title}</h2></div><button type="button" className="sp-icon-button" onClick={() => setSelectedTask(null)} aria-label="Close task details"><X size={17} /></button></header>
            <div className="sp-details-grid">
              <span>Subject</span><strong>{selectedTask.subject || 'Not specified'}</strong>
              <span>Topic</span><strong>{selectedTask.topic || 'Not specified'}</strong>
              <span>Scheduled</span><strong>{formatDay(selectedTask.scheduledDate)} at {formatTime(selectedTask.startTime)}</strong>
              <span>Duration</span><strong>{selectedTask.durationMinutes} minutes</strong>
              <span>Priority / status</span><strong>{selectedTask.priority} · {selectedTask.status}</strong>
              <span>Focus time</span><strong>{formatFocusDuration(actualByTask.get(selectedTask.id) || 0)}</strong>
              {selectedTask.deadline && <><span>Deadline</span><strong>{formatDay(selectedTask.deadline)}</strong></>}
              {selectedTask.description && <><span>Description</span><p>{selectedTask.description}</p></>}
              {selectedTask.notes && <><span>Notes</span><p>{selectedTask.notes}</p></>}
            </div>
            <footer className="sp-modal-actions">
              <button type="button" className="sp-button sp-button-secondary" onClick={() => duplicateTask(selectedTask)}><Copy size={15} /> Duplicate</button>
              <button type="button" className="sp-button sp-button-secondary" onClick={() => openTaskForm(selectedTask)}><Pencil size={15} /> Edit / reschedule</button>
              <button type="button" className="sp-button sp-button-secondary" onClick={() => toggleTask(selectedTask)}>{selectedTask.status === 'completed' ? <ArrowLeft size={15} /> : <Check size={15} />}{selectedTask.status === 'completed' ? 'Mark pending' : 'Complete'}</button>
              <button type="button" className="sp-button sp-button-primary" onClick={() => startTask(selectedTask)}><ArrowRight size={15} /> Start studying</button>
              <button type="button" className="sp-text-button sp-delete-button" onClick={() => { setDeleteCandidate(selectedTask); setSelectedTask(null) }}><Trash2 size={14} /> Delete task</button>
            </footer>
          </section>
        </div>
      )}

      {deleteCandidate && (
        <div className="sp-modal-backdrop" role="presentation">
          <section className="sp-modal sp-confirm-modal" role="alertdialog" aria-modal="true" aria-labelledby="sp-delete-title">
            <span className="sp-confirm-icon"><Trash2 size={20} /></span><h2 id="sp-delete-title">Delete this study task?</h2><p>{deleteCandidate.title} will be removed from your planner. This can't be undone.</p>
            <footer className="sp-modal-actions"><button type="button" className="sp-button sp-button-secondary" onClick={() => setDeleteCandidate(null)}>Keep task</button><button type="button" className="sp-button sp-button-danger" onClick={() => deleteTask(deleteCandidate)}><Trash2 size={15} /> Delete task</button></footer>
          </section>
        </div>
      )}
    </div>
  )
}
