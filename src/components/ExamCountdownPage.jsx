import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowRight, Bell, BookOpen, CalendarDays, Check, CheckCircle2,
  ChevronDown, Clock3, GraduationCap, ListChecks, LoaderCircle,
  Pencil, Plus, RefreshCw, Save, Sparkles, Target, Timer, Trash2, TriangleAlert, X,
} from 'lucide-react'
import { supabase } from '../auth/supabase'
import { navigateTo } from '../routing'
import {
  claimDueExamReminders,
  createExam,
  createExamReminder,
  createExamSubject,
  dateKeyInTimeZone,
  dateTimePartsInTimeZone,
  deleteExam,
  deleteExamChapter,
  deleteExamMockTest,
  deleteExamRevision,
  deleteExamSubject,
  disableExamReminder,
  formatExamDate,
  formatScheduledDateTime,
  getExamCountdown,
  getExamTargetIso,
  getLocalTimeZone,
  linkExamMockTestToPlannerTask,
  linkExamRevisionToPlannerTask,
  loadExamCountdownData,
  localDateTimeToIso,
  saveExamChapter,
  saveExamMockTest,
  saveExamRevision,
  setPrimaryExam,
  updateExam,
  updateExamSubject,
} from '../services/examCountdown'
import {
  createPlannerId,
  DEFAULT_PLANNER_PREFERENCES,
  deletePlannerTaskRemote,
  getPlannerTaskReminder,
  loadStudyPlannerData,
  persistApprovedPlan,
  persistPlannerTask,
  PLANNER_CATEGORIES,
} from '../services/studyPlanner'
import { loadMistakeBookData } from '../services/mistakeBook'

const EMPTY_EXAM_DATA = { exams: [], subjects: [], chapters: [], mockTests: [], revisions: [], reminders: [] }
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/
const PRIORITIES = ['low', 'medium', 'high', 'urgent']
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const CATEGORY_LABELS = Object.fromEntries(PLANNER_CATEGORIES.map(category => [category.value, category.label]))

function todayKey(zone, value = Date.now()) {
  return dateKeyInTimeZone(value, zone)
}

function shiftDate(key, amount) {
  const date = new Date(`${key}T12:00:00Z`)
  date.setUTCDate(date.getUTCDate() + amount)
  return date.toISOString().slice(0, 10)
}

function daysBetween(start, end) {
  return (Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000
}

function timeMinutes(value) {
  const match = TIME_PATTERN.exec(value || '')
  return match ? Number(match[1]) * 60 + Number(match[2]) : -1
}

function addMinutes(value, amount) {
  const total = Math.max(0, Math.min(1439, timeMinutes(value) + amount))
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

function displayTime(value) {
  if (!value || timeMinutes(value) < 0) return 'Time not set'
  const [hours, minutes] = value.split(':').map(Number)
  return new Date(2000, 0, 1, hours, minutes).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
}

function displayMinutes(value) {
  if (!value) return '0 min'
  const hours = Math.floor(value / 60)
  const minutes = value % 60
  return [hours ? `${hours} hr${hours === 1 ? '' : 's'}` : '', minutes ? `${minutes} min` : ''].filter(Boolean).join(' ')
}

function getWeekKey(dateKey) {
  const date = new Date(`${dateKey}T12:00:00Z`)
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7))
  return date.toISOString().slice(0, 10)
}

function formatDay(dateKey, timeZone) {
  const value = new Date(localDateTimeToIso(dateKey, '12:00', timeZone))
  return new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric', timeZone }).format(value)
}

function formatWeek(dateKey, timeZone) {
  const end = shiftDate(dateKey, 6)
  const startLabel = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone }).format(new Date(localDateTimeToIso(dateKey, '12:00', timeZone)))
  const endLabel = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric', timeZone }).format(new Date(localDateTimeToIso(end, '12:00', timeZone)))
  return `${startLabel} – ${endLabel}`
}

function taskOverlap(left, right) {
  if (
    left.scheduledDate !== right.scheduledDate
    || left.status === 'completed'
    || right.status === 'completed'
  ) return false
  const leftStart = timeMinutes(left.startTime)
  const rightStart = timeMinutes(right.startTime)
  if (leftStart < 0 || rightStart < 0) return false
  const leftEnd = leftStart + Number(left.durationMinutes || 0)
  const rightEnd = rightStart + Number(right.durationMinutes || 0)
  return leftStart < rightEnd && rightStart < leftEnd
}

function assertNoTaskConflict(task, tasks) {
  const conflict = tasks.find(existing => existing.id !== task.id && taskOverlap(task, existing))
  if (conflict) throw new Error(`This session overlaps “${conflict.title}” on ${task.scheduledDate}.`)
}

function scheduleBlocks(text, date, weekday) {
  if (!text) return []
  return text.split('\n').flatMap(line => {
    const match = /^(?:(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)|(\d{4}-\d{2}-\d{2}))\s+([01]\d|2[0-3]):([0-5]\d)\s*-\s*([01]\d|2[0-3]):([0-5]\d)$/i.exec(line.trim())
    if (!match) return []
    const matchesDate = match[2] ? match[2] === date : match[1].toLowerCase() === weekday.toLowerCase()
    if (!matchesDate) return []
    return [{
      start: Number(match[3]) * 60 + Number(match[4]),
      end: Number(match[5]) * 60 + Number(match[6]),
    }]
  })
}

function normalizeSession(session, examinationId, now) {
  if (
    !session || typeof session.title !== 'string' || typeof session.subject !== 'string'
    || typeof session.topic !== 'string' || !DATE_PATTERN.test(session.scheduledDate || '')
    || !TIME_PATTERN.test(session.startTime || '') || !Number.isInteger(Number(session.durationMinutes))
  ) throw new Error('The secure Study Planner returned a malformed session.')
  return {
    ...session,
    id: createPlannerId(),
    planId: '',
    examinationId,
    status: 'pending',
    reminderMinutes: null,
    notificationType: 'in_app',
    generationSource: 'ai',
    createdAt: now,
    updatedAt: now,
  }
}

function buildReadiness(exam, data, tasks, preferences, now, zone) {
  const subjects = data.subjects.filter(subject => subject.examId === exam.id)
  const chapters = data.chapters.filter(chapter => chapter.examId === exam.id)
  const revisions = data.revisions.filter(revision => revision.examId === exam.id)
  const tests = data.mockTests.filter(test => test.examId === exam.id)
  const examTasks = tasks.filter(task => task.examinationId === exam.id)
  const practiceTasks = examTasks.filter(task => ['practice', 'exam_prep', 'homework'].includes(task.category))
  const completedTests = tests.filter(test => (
    test.status === 'completed' && test.totalMarks > 0 && test.obtainedMarks !== null
  ))
  const components = []
  if (chapters.length) {
    const completed = chapters.filter(chapter => chapter.completionStatus === 'completed').length
    components.push({ key: 'syllabus', label: 'Syllabus coverage', value: completed / chapters.length * 100, weight: 35 })
  }
  if (revisions.length) {
    components.push({
      key: 'revision',
      label: 'Revisions completed',
      value: revisions.filter(revision => revision.status === 'completed').length / revisions.length * 100,
      weight: 15,
    })
  }
  if (practiceTasks.length) {
    components.push({
      key: 'practice',
      label: 'Study Planner practice',
      value: practiceTasks.filter(task => task.status === 'completed').length / practiceTasks.length * 100,
      weight: 20,
    })
  }
  if (completedTests.length) {
    const score = completedTests.reduce((sum, test) => sum + test.obtainedMarks / test.totalMarks * 100, 0) / completedTests.length
    components.push({ key: 'mock', label: 'Recorded mock-test scores', value: score, weight: 15 })
  }
  if (chapters.length) {
    const currentDay = todayKey(zone, now)
    const examDateInStudentZone = dateKeyInTimeZone(Date.parse(getExamTargetIso(exam)), zone)
    const daysLeft = Math.max(0, daysBetween(currentDay, examDateInStudentZone))
    const availableDaysPerWeek = Math.max(0, (preferences.availableDays || DEFAULT_PLANNER_PREFERENCES.availableDays).length)
    const availableHoursPerDay = Number(preferences.dailyAvailableHours || DEFAULT_PLANNER_PREFERENCES.dailyAvailableHours)
    const availableMinutes = daysLeft * availableDaysPerWeek / 7 * availableHoursPerDay * 60
    const remainingMinutes = chapters
      .filter(chapter => chapter.completionStatus !== 'completed')
      .reduce((sum, chapter) => sum + Number(chapter.estimatedMinutes || 0), 0)
    const timeCapacity = remainingMinutes === 0 ? 100 : Math.min(100, availableMinutes / remainingMinutes * 100)
    components.push({ key: 'time', label: 'Time available for remaining syllabus', value: timeCapacity, weight: 15 })
  }
  if (!chapters.length || !components.length) return { score: null, components, chapters, subjects, revisions, tests, examTasks }
  const weight = components.reduce((sum, component) => sum + component.weight, 0)
  const score = Math.round(components.reduce((sum, component) => sum + component.value * component.weight, 0) / weight)
  return { score, components, chapters, subjects, revisions, tests, examTasks }
}

function newExamDraft(zone) {
  return {
    name: '',
    examType: '',
    boardOrUniversity: '',
    course: '',
    examDate: '',
    startTime: '',
    endTime: '',
    timeZone: zone,
    description: '',
    targetScore: '',
    priority: 'medium',
    isPrimary: false,
    status: 'upcoming',
    subjectsText: '',
  }
}

function newChapterDraft(exam, subject) {
  return {
    examId: exam.id,
    subjectId: subject?.id || '',
    name: '',
    estimatedMinutes: 60,
    priority: 'medium',
    difficulty: 'medium',
    completionStatus: 'not_started',
    revisionStatus: 'not_scheduled',
    notes: '',
  }
}

function newMockDraft(exam, subject) {
  return {
    examId: exam.id,
    subjectId: subject?.id || '',
    title: '',
    testDate: exam.examDate,
    startTime: exam.startTime || '09:00',
    durationMinutes: 60,
    totalMarks: '',
    targetMarks: '',
    obtainedMarks: '',
    status: 'scheduled',
    notes: '',
  }
}

function dateTimeInputValue(date = new Date(), timeZone = getLocalTimeZone()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date)
  const values = Object.fromEntries(parts.filter(part => part.type !== 'literal').map(part => [part.type, part.value]))
  return `${values.year}-${values.month}-${values.day}T${values.hour}:${values.minute}`
}

function getErrorMessage(error, fallback) {
  return error instanceof Error && error.message ? error.message : fallback
}

function validateTimeZone(timeZone) {
  try {
    new Intl.DateTimeFormat(undefined, { timeZone }).format(new Date())
  } catch {
    throw new Error('Enter a valid IANA time zone, such as Asia/Kolkata or America/New_York.')
  }
}

function makeGeneratorDefaults(mistakeSubjects) {
  return {
    weakSubjects: mistakeSubjects.join(', '),
    strongSubjects: '',
    revisionRequirements: '',
    includeRevision: true,
    includeMockTests: true,
    mockTestCount: '2',
  }
}

export default function ExamCountdownPage({ user, onNavigate }) {
  const userId = user?.id || ''
  const [data, setData] = useState(EMPTY_EXAM_DATA)
  const [planner, setPlanner] = useState({ tasks: [], plans: [], preferences: { ...DEFAULT_PLANNER_PREFERENCES } })
  const [mistakeItems, setMistakeItems] = useState([])
  const [plannerWarning, setPlannerWarning] = useState('')
  const [loadError, setLoadError] = useState('')
  const [loading, setLoading] = useState(true)
  const [now, setNow] = useState(() => Date.now())
  const [selectedExamId, setSelectedExamId] = useState('')
  const [activeTab, setActiveTab] = useState('overview')
  const [notice, setNotice] = useState('')
  const [actionError, setActionError] = useState('')
  const [busy, setBusy] = useState(false)
  const [modal, setModal] = useState('')
  const [draft, setDraft] = useState({})
  const [modalError, setModalError] = useState('')
  const [planDraft, setPlanDraft] = useState(null)
  const [planPreview, setPlanPreview] = useState(null)
  const [planView, setPlanView] = useState('day')
  const [planError, setPlanError] = useState('')
  const [generatingPlan, setGeneratingPlan] = useState(false)
  const [savingPlan, setSavingPlan] = useState(false)
  const [notificationPermission, setNotificationPermission] = useState(() => (
    typeof window !== 'undefined' && 'Notification' in window ? window.Notification.permission : 'unsupported'
  ))

  const zone = getLocalTimeZone()

  const loadData = useCallback(async (showLoading = true) => {
    if (!userId) {
      setLoadError('Sign in before managing examinations.')
      setLoading(false)
      return
    }
    if (showLoading) setLoading(true)
    setLoadError('')
    const [examResult, plannerResult, mistakeResult] = await Promise.allSettled([
      loadExamCountdownData(userId),
      loadStudyPlannerData(userId),
      loadMistakeBookData(userId),
    ])
    if (examResult.status === 'fulfilled') {
      setData(examResult.value)
      const usableExams = examResult.value.exams.filter(exam => (
        exam.status === 'upcoming' && getExamCountdown(exam).state !== 'past'
      ))
      const defaultExam = usableExams.find(exam => exam.isPrimary) || usableExams[0] || examResult.value.exams[0]
      setSelectedExamId(current => (
        current && examResult.value.exams.some(exam => exam.id === current)
          ? current
          : defaultExam?.id || ''
      ))
    } else {
      setLoadError(getErrorMessage(examResult.reason, 'Your examination data could not be loaded.'))
    }
    if (plannerResult.status === 'fulfilled') {
      setPlanner(plannerResult.value.data)
      setPlannerWarning(plannerResult.value.error?.message || '')
    } else {
      setPlannerWarning(getErrorMessage(plannerResult.reason, 'Study Planner data is unavailable.'))
    }
    if (mistakeResult.status === 'fulfilled') {
      setMistakeItems(mistakeResult.value.data?.items || [])
    }
    if (showLoading) setLoading(false)
  }, [userId])

  useEffect(() => {
    const timer = window.setTimeout(() => loadData(), 0)
    return () => window.clearTimeout(timer)
  }, [loadData])
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  const activeExam = useMemo(() => {
    const selected = data.exams.find(exam => exam.id === selectedExamId)
    if (selected) return selected
    const upcoming = data.exams.filter(exam => exam.status === 'upcoming' && getExamCountdown(exam, now).state !== 'past')
    return upcoming.find(exam => exam.isPrimary) || upcoming[0] || data.exams[0] || null
  }, [data.exams, now, selectedExamId])

  const activeSubjects = useMemo(
    () => activeExam ? data.subjects.filter(subject => subject.examId === activeExam.id) : [],
    [activeExam, data.subjects],
  )
  const activeChapters = useMemo(
    () => activeExam ? data.chapters.filter(chapter => chapter.examId === activeExam.id) : [],
    [activeExam, data.chapters],
  )
  const activeRevisions = useMemo(
    () => activeExam ? data.revisions.filter(revision => revision.examId === activeExam.id) : [],
    [activeExam, data.revisions],
  )
  const activeTests = useMemo(
    () => activeExam ? data.mockTests.filter(test => test.examId === activeExam.id) : [],
    [activeExam, data.mockTests],
  )
  const activeReminders = useMemo(
    () => activeExam ? data.reminders.filter(reminder => reminder.examId === activeExam.id) : [],
    [activeExam, data.reminders],
  )
  const relatedPlanIds = useMemo(() => new Set(
    activeExam
      ? planner.plans.filter(plan => plan.examinationId === activeExam.id).map(plan => plan.id)
      : [],
  ), [activeExam, planner.plans])
  const activeTasks = useMemo(() => planner.tasks.filter(task => (
    activeExam && (task.examinationId === activeExam.id || relatedPlanIds.has(task.planId))
  )), [activeExam, planner.tasks, relatedPlanIds])
  const readiness = useMemo(
    () => activeExam ? buildReadiness(activeExam, data, planner.tasks, planner.preferences, now, zone) : null,
    [activeExam, data, now, planner.preferences, planner.tasks, zone],
  )
  const today = todayKey(zone, now)
  const examDateInStudentZone = activeExam
    ? dateKeyInTimeZone(Date.parse(getExamTargetIso(activeExam)), zone)
    : today
  const todayTasks = activeTasks.filter(task => task.scheduledDate === today)
    .sort((left, right) => left.startTime.localeCompare(right.startTime))
  const nextTasks = activeTasks.filter(task => task.status !== 'completed' && task.scheduledDate > today)
    .sort((left, right) => `${left.scheduledDate}T${left.startTime}`.localeCompare(`${right.scheduledDate}T${right.startTime}`))
  const upcomingExams = data.exams
    .filter(exam => exam.status === 'upcoming' && getExamCountdown(exam, now).state !== 'past')
    .sort((left, right) => `${left.examDate}T${left.startTime || '00:00'}`.localeCompare(`${right.examDate}T${right.startTime || '00:00'}`))
  const pastExams = data.exams.filter(exam => !upcomingExams.some(upcoming => upcoming.id === exam.id))
  const mistakeSignals = useMemo(() => {
    if (!activeExam) return []
    const subjectNames = new Map(activeSubjects.map(subject => [subject.name.toLocaleLowerCase(), subject.name]))
    return [...new Set(mistakeItems
      .filter(item => item.reviewStatus !== 'mastered')
      .map(item => subjectNames.get(String(item.subject || '').toLocaleLowerCase()))
      .filter(Boolean))]
  }, [activeExam, activeSubjects, mistakeItems])

  const generatorDraft = activeExam
    ? planDraft?.examId === activeExam.id
      ? planDraft
      : { examId: activeExam.id, ...makeGeneratorDefaults(mistakeSignals) }
    : null

  function updateGeneratorDraft(key, value) {
    if (!activeExam) return
    setPlanDraft(current => ({
      ...(current?.examId === activeExam.id ? current : { examId: activeExam.id, ...makeGeneratorDefaults(mistakeSignals) }),
      [key]: value,
    }))
  }

  const pageAction = useCallback(async (action, successMessage, refresh = true) => {
    setBusy(true)
    setActionError('')
    setNotice('')
    try {
      const result = await action()
      if (refresh) await loadData(false)
      if (successMessage) setNotice(successMessage)
      return result
    } catch (error) {
      setActionError(getErrorMessage(error, 'The requested change could not be saved.'))
      return null
    } finally {
      setBusy(false)
    }
  }, [loadData])

  function openModal(type, values = {}) {
    setModal(type)
    setDraft(values)
    setModalError('')
    setActionError('')
  }

  function closeModal() {
    if (busy) return
    setModal('')
    setDraft({})
    setModalError('')
  }

  function updateDraft(key, value) {
    setDraft(current => ({ ...current, [key]: value }))
  }

  function openExamForm() {
    openModal('exam', newExamDraft(zone))
  }

  function openEditExam() {
    if (!activeExam) return
    openModal('editExam', {
      ...activeExam,
      targetScore: activeExam.targetScore ?? '',
    })
  }

  function openSubjectForm(subject) {
    if (subject) openModal('editSubject', { id: subject.id, name: subject.name })
    else openModal('subject', { name: '' })
  }

  function openChapterForm(chapter, subject) {
    openModal(chapter ? 'editChapter' : 'chapter', chapter ? { ...chapter } : newChapterDraft(activeExam, subject))
  }

  function openMockForm(test, subject) {
    openModal(test ? 'editMock' : 'mock', test ? { ...test } : newMockDraft(activeExam, subject || activeSubjects[0]))
  }

  function openRevisionForm(revision, chapter) {
    const currentDate = activeExam ? todayKey(activeExam.timeZone, now) : todayKey(zone, now)
    const initialTime = dateTimeInputValue(new Date(now + 86400000), activeExam?.timeZone || zone)
    openModal(revision ? 'editRevision' : 'revision', revision ? {
      ...revision,
      scheduledLocal: dateTimeInputValue(new Date(revision.scheduledAt), activeExam?.timeZone || zone),
    } : {
      examId: activeExam?.id,
      chapterId: chapter?.id || '',
      revisionNumber: '1',
      revisionType: 'first',
      scheduledLocal: initialTime,
      status: 'pending',
      notes: '',
      scheduledDate: currentDate,
      startTime: '16:00',
    })
  }

  function openReminderForm() {
    const localDate = activeExam ? todayKey(activeExam.timeZone, now) : todayKey(zone, now)
    const nextDay = shiftDate(localDate, 1)
    openModal('reminder', {
      examId: activeExam?.id,
      reminderType: 'exam_approaching',
      reminderDate: nextDay,
      reminderTime: '09:00',
      message: activeExam ? `${activeExam.name} is coming up.` : '',
      channel: notificationPermission === 'granted' ? 'browser' : 'in_app',
    })
  }

  function openTaskForm() {
    openModal('task', {
      title: '',
      subject: activeSubjects[0]?.name || '',
      topic: '',
      description: '',
      category: 'exam_prep',
      scheduledDate: today,
      startTime: planner.preferences.preferredStartTime || '16:00',
      durationMinutes: planner.preferences.sessionDurationMinutes || 45,
      priority: 'medium',
      notes: '',
    })
  }

  async function submitModal(event) {
    event.preventDefault()
    setModalError('')
    setBusy(true)
    try {
      if (modal === 'exam' || modal === 'editExam') {
        validateTimeZone(draft.timeZone)
        const parsedDate = new Date(`${draft.examDate}T00:00:00Z`)
        if (!DATE_PATTERN.test(draft.examDate || '') || Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== draft.examDate) {
          throw new Error('Choose a valid examination date.')
        }
        if (draft.startTime && draft.endTime && timeMinutes(draft.endTime) <= timeMinutes(draft.startTime)) {
          throw new Error('The examination end time must be after its start time.')
        }
        if (draft.endTime && !draft.startTime) throw new Error('Add a start time if you also set an end time.')
        if (draft.startTime) localDateTimeToIso(draft.examDate, draft.startTime, draft.timeZone)
        if (draft.endTime) localDateTimeToIso(draft.examDate, draft.endTime, draft.timeZone)
        if (draft.scoreTotal && draft.scoreObtained && Number(draft.scoreObtained) > Number(draft.scoreTotal)) {
          throw new Error('Your obtained exam score cannot exceed the total marks.')
        }
      }
      if (modal === 'exam') {
        const subjects = draft.subjectsText.split(/[\n,]/).map(value => value.trim()).filter(Boolean)
        if (subjects.length > 30) throw new Error('Add no more than 30 subjects to one examination.')
        const created = await createExam(userId, draft, subjects)
        setSelectedExamId(created.id)
        setModal('')
        setNotice('Your examination and subjects have been saved.')
      } else if (modal === 'editExam') {
        const updated = await updateExam(userId, draft)
        setModal('')
        setNotice('Examination details updated.')
        if (updated.status !== 'upcoming') setSelectedExamId(current => current === updated.id ? '' : current)
      } else if (modal === 'subject') {
        await createExamSubject(userId, activeExam.id, draft.name)
        setModal('')
        setNotice('Subject added to this examination.')
      } else if (modal === 'editSubject') {
        await updateExamSubject(userId, draft.id, draft.name)
        setModal('')
        setNotice('Subject name updated.')
      } else if (modal === 'chapter' || modal === 'editChapter') {
        await saveExamChapter(userId, draft)
        setModal('')
        setNotice('Syllabus chapter saved.')
      } else if (modal === 'mock' || modal === 'editMock') {
        await submitMockTest()
        setModal('')
        setNotice('Mock test saved and added to your Study Planner.')
      } else if (modal === 'revision' || modal === 'editRevision') {
        await submitRevision()
        setModal('')
        setNotice('Revision saved and added to your Study Planner.')
      } else if (modal === 'reminder') {
        const reminderAt = localDateTimeToIso(draft.reminderDate, draft.reminderTime, activeExam.timeZone)
        if (Date.parse(reminderAt) <= now) throw new Error('Choose a reminder time in the future.')
        const examTarget = localDateTimeToIso(activeExam.examDate, activeExam.startTime || '00:00', activeExam.timeZone)
        if (Date.parse(reminderAt) >= Date.parse(examTarget)) throw new Error('Schedule this reminder before the examination begins.')
        await createExamReminder(userId, {
          ...draft,
          reminderAt,
        })
        setModal('')
        setNotice('Reminder saved. It will be delivered while StudyMate is open.')
      } else if (modal === 'task') {
        await createExamTask()
        setModal('')
        setNotice('Task added to this examination and the Study Planner.')
      }
      await loadData(false)
    } catch (error) {
      setModalError(getErrorMessage(error, 'The information could not be saved.'))
    } finally {
      setBusy(false)
    }
  }

  async function submitMockTest() {
    const subject = activeSubjects.find(item => item.id === draft.subjectId)
    if (!subject) throw new Error('Choose a subject for this mock test.')
    if (draft.totalMarks !== '' && draft.totalMarks !== null) {
      const total = Number(draft.totalMarks)
      if (draft.targetMarks !== '' && Number(draft.targetMarks) > total) throw new Error('Target marks cannot exceed total marks.')
      if (draft.obtainedMarks !== '' && Number(draft.obtainedMarks) > total) throw new Error('Obtained marks cannot exceed total marks.')
    }
    const existingTask = planner.tasks.find(task => task.id === draft.plannerTaskId)
    const examLocalTime = localDateTimeToIso(draft.testDate, draft.startTime || '09:00', activeExam.timeZone)
    const plannerLocalDateTime = dateTimePartsInTimeZone(examLocalTime, zone)
    const task = {
      ...(existingTask || {}),
      id: draft.plannerTaskId || createPlannerId(),
      planId: existingTask?.planId || '',
      examinationId: activeExam.id,
      title: draft.title.trim(),
      subject: subject.name,
      topic: draft.title.trim(),
      description: draft.notes.trim(),
      category: 'mock_test',
      scheduledDate: plannerLocalDateTime.date,
      startTime: plannerLocalDateTime.time,
      durationMinutes: Number(draft.durationMinutes || 60),
      priority: activeExam.priority || 'medium',
      status: draft.status === 'completed' ? 'completed' : 'pending',
      reminderMinutes: null,
      notificationType: 'in_app',
      notes: draft.notes.trim(),
      generationSource: 'manual',
      createdAt: existingTask?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }
    assertNoTaskConflict(task, planner.tasks)
    await persistPlannerTask(userId, task, getPlannerTaskReminder(task))
    try {
      await saveExamMockTest(userId, { ...draft, plannerTaskId: task.id, completedAt: draft.status === 'completed' ? draft.completedAt || new Date().toISOString() : null })
    } catch (error) {
      if (existingTask) await persistPlannerTask(userId, existingTask, getPlannerTaskReminder(existingTask))
      else await deletePlannerTaskRemote(userId, task.id)
      throw error
    }
  }

  async function submitRevision() {
    const [scheduledDate, startTime] = (draft.scheduledLocal || '').split('T')
    const scheduledAt = localDateTimeToIso(scheduledDate, startTime, activeExam.timeZone)
    const plannerLocalDateTime = dateTimePartsInTimeZone(scheduledAt, zone)
    const selectedChapter = activeChapters.find(chapter => chapter.id === draft.chapterId)
    const subject = activeSubjects.find(item => item.id === selectedChapter?.subjectId)
    const existingTask = planner.tasks.find(task => task.id === draft.plannerTaskId)
    if (draft.status === 'cancelled') {
      if (!existingTask) {
        await saveExamRevision(userId, { ...draft, examId: activeExam.id, scheduledAt, plannerTaskId: '', chapterId: draft.chapterId || '' })
        if (selectedChapter) await saveExamChapter(userId, { ...selectedChapter, revisionStatus: 'needs_revision' })
        return
      }
      await deletePlannerTaskRemote(userId, existingTask.id)
      try {
        await saveExamRevision(userId, {
          ...draft,
          examId: activeExam.id,
          scheduledAt,
          plannerTaskId: '',
          chapterId: draft.chapterId || '',
        })
        if (selectedChapter) await saveExamChapter(userId, { ...selectedChapter, revisionStatus: 'needs_revision' })
      } catch (error) {
        await persistPlannerTask(userId, existingTask, getPlannerTaskReminder(existingTask))
        throw error
      }
      return
    }
    const task = {
      ...(existingTask || {}),
      id: draft.plannerTaskId || createPlannerId(),
      planId: existingTask?.planId || '',
      examinationId: activeExam.id,
      title: `Revision${selectedChapter ? `: ${selectedChapter.name}` : `: ${activeExam.name}`}`,
      subject: subject?.name || '',
      topic: selectedChapter?.name || 'Exam revision',
      description: draft.notes || `Revision ${draft.revisionNumber} for ${activeExam.name}.`,
      category: 'revision',
      scheduledDate: plannerLocalDateTime.date,
      startTime: plannerLocalDateTime.time,
      durationMinutes: 30,
      priority: activeExam.priority || 'medium',
      status: draft.status === 'completed' ? 'completed' : 'pending',
      reminderMinutes: null,
      notificationType: 'in_app',
      notes: draft.notes || '',
      generationSource: 'manual',
      createdAt: existingTask?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }
    const oldTask = existingTask || null
    assertNoTaskConflict(task, planner.tasks)
    await persistPlannerTask(userId, task, getPlannerTaskReminder(task))
    try {
      const saved = await saveExamRevision(userId, {
        ...draft,
        examId: activeExam.id,
        scheduledAt,
        plannerTaskId: task.id,
        chapterId: draft.chapterId || '',
        revisionNumber: Number(draft.revisionNumber),
        status: draft.status,
        completedAt: draft.status === 'completed' ? draft.completedAt || new Date().toISOString() : null,
      })
      if (selectedChapter && saved.status !== 'cancelled') {
        const revisionStatus = saved.status === 'completed' ? 'completed' : 'scheduled'
        await saveExamChapter(userId, { ...selectedChapter, revisionStatus })
      }
    } catch (error) {
      if (oldTask) await persistPlannerTask(userId, oldTask, getPlannerTaskReminder(oldTask))
      else await deletePlannerTaskRemote(userId, task.id)
      throw error
    }
  }

  async function createExamTask() {
    const subjectName = draft.subject || ''
    const subject = activeSubjects.find(item => item.name === subjectName)
    const nowIso = new Date().toISOString()
    const task = {
      id: createPlannerId(),
      planId: '',
      examinationId: activeExam.id,
      title: draft.title.trim(),
      subject: subjectName,
      topic: draft.topic.trim(),
      description: draft.description.trim(),
      category: draft.category,
      scheduledDate: draft.scheduledDate,
      startTime: draft.startTime,
      durationMinutes: Number(draft.durationMinutes),
      priority: draft.priority,
      status: 'pending',
      reminderMinutes: null,
      notificationType: 'in_app',
      notes: draft.notes.trim(),
      generationSource: 'manual',
      createdAt: nowIso,
      updatedAt: nowIso,
      subjectId: subject?.id || '',
    }
    assertNoTaskConflict(task, planner.tasks)
    await persistPlannerTask(userId, task, getPlannerTaskReminder(task))
  }

  async function deleteActiveExam() {
    if (!activeExam) return
    const accepted = window.confirm(`Delete “${activeExam.name}” and its syllabus, revisions, mock tests, and reminders? This cannot be undone.`)
    if (!accepted) return
    await pageAction(async () => {
      await deleteExam(userId, activeExam.id)
      setSelectedExamId('')
      setModal('')
    }, 'Examination and its linked records deleted.')
  }

  async function makePrimary(exam) {
    const updated = await pageAction(() => setPrimaryExam(userId, exam.id), 'Primary examination updated.')
    if (updated) setSelectedExamId(updated.id)
  }

  async function toggleChapter(chapter) {
    const completed = chapter.completionStatus !== 'completed'
    const next = {
      ...chapter,
      completionStatus: completed ? 'completed' : 'in_progress',
      completedAt: completed ? new Date().toISOString() : null,
      revisionStatus: completed && chapter.revisionStatus === 'not_scheduled' ? 'needs_revision' : chapter.revisionStatus,
    }
    await pageAction(() => saveExamChapter(userId, next), completed ? 'Chapter marked complete.' : 'Chapter marked in progress.')
  }

  async function removeChapter(chapter) {
    if (!window.confirm(`Remove chapter “${chapter.name}” and its linked revision records?`)) return
    await pageAction(() => deleteExamChapter(userId, chapter.id), 'Chapter removed.')
  }

  async function removeSubject(subject) {
    if (!window.confirm(`Remove “${subject.name}”, its chapters, revisions, and mock tests?`)) return
    await pageAction(() => deleteExamSubject(userId, subject.id), 'Subject and linked records removed.')
  }

  async function removeMockTest(test) {
    if (!window.confirm(`Delete “${test.title}”?`)) return
    await pageAction(async () => {
      await deleteExamMockTest(userId, test.id)
      if (test.plannerTaskId) await deletePlannerTaskRemote(userId, test.plannerTaskId)
    }, 'Mock test and its Study Planner task removed.')
  }

  async function removeRevision(revision) {
    if (!window.confirm('Delete this revision and its linked Study Planner task?')) return
    await pageAction(async () => {
      if (revision.plannerTaskId) await deletePlannerTaskRemote(userId, revision.plannerTaskId)
      await deleteExamRevision(userId, revision.id)
      const chapter = activeChapters.find(item => item.id === revision.chapterId)
      const otherPending = activeRevisions.some(item => item.id !== revision.id && item.chapterId === revision.chapterId && item.status === 'pending')
      if (chapter && !otherPending) await saveExamChapter(userId, { ...chapter, revisionStatus: 'needs_revision' })
    }, 'Revision removed.')
  }

  async function completeRevision(revision) {
    const status = revision.status === 'completed' ? 'pending' : 'completed'
    const updated = { ...revision, status, completedAt: status === 'completed' ? new Date().toISOString() : null }
    await pageAction(async () => {
      await saveExamRevision(userId, updated)
      const linkedTask = planner.tasks.find(task => task.id === revision.plannerTaskId)
      if (linkedTask) {
        const task = { ...linkedTask, status, updatedAt: new Date().toISOString() }
        await persistPlannerTask(userId, task, getPlannerTaskReminder(task))
      }
      const chapter = activeChapters.find(item => item.id === revision.chapterId)
      if (chapter) await saveExamChapter(userId, { ...chapter, revisionStatus: status === 'completed' ? 'completed' : 'scheduled' })
    }, status === 'completed' ? 'Revision marked complete.' : 'Revision marked pending.')
  }

  async function toggleTask(task) {
    const status = task.status === 'completed' ? 'pending' : 'completed'
    const updated = { ...task, status, updatedAt: new Date().toISOString() }
    await pageAction(async () => {
      await persistPlannerTask(userId, updated, getPlannerTaskReminder(updated))
      const linkedRevision = activeRevisions.find(revision => revision.plannerTaskId === task.id)
      if (linkedRevision) {
        await saveExamRevision(userId, {
          ...linkedRevision,
          status,
          completedAt: status === 'completed' ? new Date().toISOString() : null,
        })
        const chapter = activeChapters.find(item => item.id === linkedRevision.chapterId)
        if (chapter) await saveExamChapter(userId, { ...chapter, revisionStatus: status === 'completed' ? 'completed' : 'scheduled' })
      }
      const linkedTest = activeTests.find(test => test.plannerTaskId === task.id)
      if (linkedTest) {
        await saveExamMockTest(userId, {
          ...linkedTest,
          status: status === 'completed' ? 'completed' : 'scheduled',
          completedAt: status === 'completed' ? new Date().toISOString() : null,
        })
      }
    }, status === 'completed' ? 'Study task completed.' : 'Study task reopened.')
  }

  async function createPlanRequest(request, selectedDay = '') {
    if (!supabase) throw new Error('The secure Study Planner AI service is unavailable because Supabase is not configured.')
    const { data: response, error } = await supabase.functions.invoke('ai-chat', {
      body: { action: 'generate-study-plan', plan: request },
    })
    if (error) {
      let message = response?.error
      if (!message && error.context?.clone) {
        try {
          const body = await error.context.clone().json()
          message = body?.error || body?.message
        } catch {
          message = ''
        }
      }
      throw new Error(message || error.message || 'The secure Study Planner AI could not be reached.')
    }
    if (typeof response?.error === 'string') throw new Error(response.error)
    if (!response || typeof response.title !== 'string' || !Array.isArray(response.sessions)) {
      throw new Error('The secure Study Planner returned an invalid response.')
    }
    const createdAt = new Date().toISOString()
    const sessions = response.sessions.map(session => normalizeSession(session, activeExam.id, createdAt))
    setPlanPreview(current => {
      if (selectedDay && current) {
        return {
          ...current,
          updatedAt: createdAt,
          sessions: [...current.sessions.filter(item => item.scheduledDate !== selectedDay), ...sessions],
        }
      }
      return {
        id: current?.id || createPlannerId(),
        title: response.title,
        planType: request.planType,
        startDate: request.startDate,
        endDate: request.endDate,
        examDate: request.examDate || '',
        examinationId: activeExam.id,
        generationSource: 'ai',
        createdAt: current?.createdAt || createdAt,
        updatedAt: createdAt,
        sessions,
        request,
      }
    })
    setPlanError('')
  }

  async function generateExamPlan(event) {
    event.preventDefault()
    if (!activeExam || !generatorDraft) return
    setGeneratingPlan(true)
    setPlanError('')
    try {
      const startDate = today
      if (examDateInStudentZone <= startDate) throw new Error('This exam is today or has passed. You can still add revisions, mock tests, and study tasks.')
      if (!activeSubjects.length) throw new Error('Add at least one subject before generating an exam plan.')
      if (activeSubjects.length > 12) throw new Error('The secure study planner supports up to 12 subjects per generation. Split the subjects into separate plans.')
      const chaptersBySubject = activeSubjects.map(subject => {
        const chapters = activeChapters.filter(chapter => chapter.subjectId === subject.id)
        return {
          name: subject.name,
          topics: chapters.filter(chapter => (
            chapter.completionStatus !== 'completed' || chapter.revisionStatus === 'needs_revision'
          )).map(chapter => chapter.name),
        }
      }).filter(subject => subject.topics.length)
      if (!chaptersBySubject.length) throw new Error('Add unfinished chapters or mark a completed chapter as needing revision before generating a plan.')
      const endBeforeExam = shiftDate(examDateInStudentZone, -1)
      const endDate = daysBetween(startDate, endBeforeExam) > 89 ? shiftDate(startDate, 89) : endBeforeExam
      const preferences = planner.preferences || DEFAULT_PLANNER_PREFERENCES
      if (!preferences.availableDays?.length) throw new Error('Choose available study days in Study Planner before generating a timetable.')
      const pendingTasks = planner.tasks.filter(task => (
        task.status !== 'completed' && task.scheduledDate >= startDate && task.scheduledDate <= endDate
      )).map(task => `${task.scheduledDate} ${task.startTime}-${addMinutes(task.startTime, Number(task.durationMinutes))}`)
      const commitments = [...new Set([preferences.commitments || '', ...pendingTasks].filter(Boolean))].join('\n').slice(0, 2400)
      const completedTopics = activeChapters
        .filter(chapter => chapter.completionStatus === 'completed')
        .map(chapter => ({
          subject: activeSubjects.find(subject => subject.id === chapter.subjectId)?.name || '',
          topic: chapter.name,
        }))
        .filter(item => item.subject)
      const weakSubjects = generatorDraft.weakSubjects.trim()
        ? generatorDraft.weakSubjects.split(',').map(value => value.trim()).filter(Boolean)
        : mistakeSignals
      const request = {
        planType: 'exam',
        startDate,
        endDate,
        examDate: examDateInStudentZone,
        subjects: chaptersBySubject,
        completedTopics,
        availableDays: preferences.availableDays,
        dailyAvailableHours: Number(preferences.dailyAvailableHours),
        dailyGoalMinutes: Number(preferences.dailyGoalMinutes),
        preferredStartTime: preferences.preferredStartTime,
        preferredEndTime: preferences.preferredEndTime,
        schoolHours: preferences.schoolHours || '',
        commitments,
        weakSubjects,
        strongSubjects: generatorDraft.strongSubjects.trim()
          ? generatorDraft.strongSubjects.split(',').map(value => value.trim()).filter(Boolean)
          : preferences.strongSubjects || [],
        sessionDurationMinutes: Number(preferences.sessionDurationMinutes),
        breakDurationMinutes: Number(preferences.breakDurationMinutes),
        includeRevision: generatorDraft.includeRevision,
        revisionRequirements: generatorDraft.revisionRequirements.trim(),
        includeMockTests: generatorDraft.includeMockTests,
        mockTestCount: generatorDraft.includeMockTests ? Number(generatorDraft.mockTestCount) : 0,
      }
      await createPlanRequest(request)
      setNotice(endDate !== endBeforeExam
        ? `A 90-day plan segment is ready to review (${startDate} – ${endDate}).`
        : 'AI plan ready. Review and edit every session before saving.')
    } catch (error) {
      setPlanError(getErrorMessage(error, 'Exam study plan generation failed.'))
    } finally {
      setGeneratingPlan(false)
    }
  }

  async function regeneratePlan() {
    if (!planPreview?.request) return
    setGeneratingPlan(true)
    setPlanError('')
    try {
      await createPlanRequest(planPreview.request)
      setNotice('A new exam-plan preview is ready. It has not been saved.')
    } catch (error) {
      setPlanError(getErrorMessage(error, 'Plan regeneration failed.'))
    } finally {
      setGeneratingPlan(false)
    }
  }

  async function regeneratePlanDay(date) {
    if (!planPreview?.request) return
    const request = { ...planPreview.request, planType: 'daily', startDate: date, endDate: date, examDate: '' }
    setGeneratingPlan(true)
    setPlanError('')
    try {
      await createPlanRequest(request, date)
      setNotice(`${formatDay(date, zone)} has a new preview.`)
    } catch (error) {
      setPlanError(getErrorMessage(error, 'This day could not be regenerated.'))
    } finally {
      setGeneratingPlan(false)
    }
  }

  function editPreviewSession(sessionId, field, value) {
    setPlanPreview(current => ({
      ...current,
      sessions: current.sessions.map(session => session.id === sessionId ? { ...session, [field]: value } : session),
    }))
  }

  function removePreviewSession(sessionId) {
    setPlanPreview(current => ({ ...current, sessions: current.sessions.filter(session => session.id !== sessionId) }))
  }

  function addPreviewSession() {
    if (!planPreview || !activeSubjects.length) return
    const subject = activeSubjects[0]
    const chapter = activeChapters.find(item => item.subjectId === subject.id)
    const date = planPreview.startDate
    const preferences = planner.preferences || DEFAULT_PLANNER_PREFERENCES
    const createdAt = new Date().toISOString()
    const session = normalizeSession({
      title: `Study ${chapter?.name || subject.name}`,
      subject: subject.name,
      topic: chapter?.name || subject.name,
      description: 'Study session added to the exam plan.',
      category: 'learn',
      scheduledDate: date,
      startTime: preferences.preferredStartTime || '16:00',
      durationMinutes: Math.min(45, Number(preferences.sessionDurationMinutes) || 45),
      priority: activeExam.priority || 'medium',
      deadline: examDateInStudentZone,
      notes: '',
    }, activeExam.id, createdAt)
    setPlanPreview(current => ({ ...current, sessions: [...current.sessions, session] }))
  }

  async function savePlan() {
    if (!planPreview?.sessions.length) {
      setPlanError('Add at least one session before saving this plan.')
      return
    }
    const invalid = planPreview.sessions.find(session => (
      !session.title?.trim() || !session.subject?.trim() || !session.topic?.trim()
      || !DATE_PATTERN.test(session.scheduledDate)
      || session.scheduledDate < planPreview.startDate || session.scheduledDate > planPreview.endDate
      || !TIME_PATTERN.test(session.startTime)
      || Number(session.durationMinutes) < 5
      || Number(session.durationMinutes) > Number(planner.preferences.sessionDurationMinutes || 180)
    ))
    if (invalid) {
      setPlanError(`Review the title, subject, topic, date, and duration for “${invalid.title || 'this session'}”.`)
      return
    }
    const conflicts = []
    const sessionsByDay = new Map()
    const preferences = planner.preferences || DEFAULT_PLANNER_PREFERENCES
    for (let index = 0; index < planPreview.sessions.length; index += 1) {
      const session = planPreview.sessions[index]
      const weekday = WEEKDAYS[new Date(`${session.scheduledDate}T12:00:00Z`).getUTCDay()]
      const start = timeMinutes(session.startTime)
      const end = start + Number(session.durationMinutes)
      if (!(preferences.availableDays || []).includes(weekday)) {
        conflicts.push(`${session.title} is scheduled on an unavailable day (${weekday}).`)
      }
      if (start < timeMinutes(preferences.preferredStartTime) || end > timeMinutes(preferences.preferredEndTime)) {
        conflicts.push(`${session.title} is outside your preferred study hours.`)
      }
      const busyBlocks = [
        ...scheduleBlocks(preferences.schoolHours || '', session.scheduledDate, weekday),
        ...scheduleBlocks(planPreview.request?.schoolHours || '', session.scheduledDate, weekday),
        ...scheduleBlocks(planPreview.request?.commitments || '', session.scheduledDate, weekday),
      ]
      if (busyBlocks.some(block => start < block.end && end > block.start)) {
        conflicts.push(`${session.title} overlaps a school hour or other commitment.`)
      }
      sessionsByDay.set(session.scheduledDate, [...(sessionsByDay.get(session.scheduledDate) || []), session])
      const external = planner.tasks.filter(task => task.status !== 'completed' && task.id !== session.id)
      if (external.some(task => taskOverlap(session, task))) conflicts.push(`${session.title} overlaps an existing task on ${session.scheduledDate}.`)
      for (let other = index + 1; other < planPreview.sessions.length; other += 1) {
        if (taskOverlap(session, planPreview.sessions[other])) conflicts.push(`${session.title} overlaps ${planPreview.sessions[other].title}.`)
      }
    }
    for (const [date, sessions] of sessionsByDay) {
      const availableMinutes = Number(preferences.dailyAvailableHours || DEFAULT_PLANNER_PREFERENCES.dailyAvailableHours) * 60
      if (sessions.reduce((sum, session) => sum + Number(session.durationMinutes), 0) > availableMinutes) {
        conflicts.push(`${date} exceeds your daily available study time.`)
      }
      sessions.sort((left, right) => left.startTime.localeCompare(right.startTime))
      for (let index = 1; index < sessions.length; index += 1) {
        const gap = timeMinutes(sessions[index].startTime) - timeMinutes(sessions[index - 1].startTime) - Number(sessions[index - 1].durationMinutes)
        const requiredBreak = Number(preferences.breakDurationMinutes || 0)
        if (gap >= 0 && gap < requiredBreak) conflicts.push(`${date} does not leave your ${requiredBreak}-minute break between sessions.`)
      }
    }
    if (conflicts.length) {
      setPlanError(`Resolve schedule conflicts before saving: ${conflicts.slice(0, 3).join(' ')}`)
      return
    }
    setSavingPlan(true)
    setPlanError('')
    const nowIso = new Date().toISOString()
    const plan = {
      id: planPreview.id,
      title: planPreview.title,
      planType: 'exam',
      startDate: planPreview.startDate,
      endDate: planPreview.endDate,
      examDate: planPreview.request.examDate,
      examinationId: activeExam.id,
      generationSource: 'ai',
      createdAt: planPreview.createdAt,
      updatedAt: nowIso,
      approvalStatus: 'approved',
    }
    const approvedTasks = planPreview.sessions.map(session => ({
      ...session,
      planId: plan.id,
      examinationId: activeExam.id,
      updatedAt: nowIso,
      generationSource: 'ai',
    }))
    try {
      await persistApprovedPlan(userId, plan, approvedTasks)
      setPlanPreview(null)
      setNotice('Approved exam plan and sessions saved to Study Planner.')
      try {
        const priorRevisionNumbers = new Map()
        for (const task of approvedTasks.filter(item => item.category === 'revision')) {
          const subject = activeSubjects.find(item => item.name.toLocaleLowerCase() === task.subject.toLocaleLowerCase())
          const chapter = activeChapters.find(item => (
            subject && item.subjectId === subject.id && item.name.toLocaleLowerCase() === task.topic.toLocaleLowerCase()
          ))
          const nextNumber = (priorRevisionNumbers.get(chapter?.id || task.subject) || 0) + 1
          priorRevisionNumbers.set(chapter?.id || task.subject, nextNumber)
          await linkExamRevisionToPlannerTask(userId, {
            examId: activeExam.id,
            chapterId: chapter?.id || '',
            plannerTaskId: task.id,
            revisionNumber: Math.min(10, nextNumber),
            revisionType: nextNumber === 1 ? 'first' : nextNumber === 2 ? 'second' : 'custom',
            scheduledAt: localDateTimeToIso(task.scheduledDate, task.startTime, zone),
            status: task.status,
            notes: task.notes || '',
          })
          if (chapter) await saveExamChapter(userId, {
            ...chapter,
            revisionStatus: task.status === 'completed' ? 'completed' : 'scheduled',
          })
        }
        for (const task of approvedTasks.filter(item => item.category === 'mock_test')) {
          const subject = activeSubjects.find(item => item.name.toLocaleLowerCase() === task.subject.toLocaleLowerCase())
          if (!subject) throw new Error(`Could not link the scheduled mock test for ${task.subject}.`)
          const examLocalDateTime = dateTimePartsInTimeZone(
            localDateTimeToIso(task.scheduledDate, task.startTime, zone),
            activeExam.timeZone,
          )
          await linkExamMockTestToPlannerTask(userId, {
            examId: activeExam.id,
            subjectId: subject.id,
            plannerTaskId: task.id,
            title: task.title,
            testDate: examLocalDateTime.date,
            startTime: examLocalDateTime.time,
            durationMinutes: task.durationMinutes,
            totalMarks: null,
            targetMarks: null,
            obtainedMarks: null,
            status: 'scheduled',
            notes: task.notes || '',
          })
        }
      } catch (error) {
        setNotice(`Study plan saved, but some revision or mock-test links need attention: ${getErrorMessage(error, 'Linking failed.')}`)
      }
      await loadData(false)
    } catch (error) {
      setPlanError(getErrorMessage(error, 'The approved plan could not be saved.'))
    } finally {
      setSavingPlan(false)
    }
  }

  async function createReminderPermission() {
    if (!('Notification' in window)) {
      setNotice('This browser does not support desktop notifications. In-app reminders are still available while StudyMate is open.')
      setNotificationPermission('unsupported')
      return
    }
    const permission = await window.Notification.requestPermission()
    setNotificationPermission(permission)
    setNotice(permission === 'granted'
      ? 'Browser notifications are enabled for reminders while StudyMate is open.'
      : 'Browser notifications were not enabled. In-app reminders remain available.')
  }

  useEffect(() => {
    if (!userId || !data.exams.length) return undefined
    let active = true
    const check = async () => {
      try {
        const due = await claimDueExamReminders(userId)
        if (!active || !due.length) return
        for (const reminder of due) {
          const exam = data.exams.find(item => item.id === reminder.examId)
          const message = reminder.message || `${exam?.name || 'An examination'} reminder`
          if (reminder.channel === 'browser' && 'Notification' in window && window.Notification.permission === 'granted') {
            new window.Notification('StudyMate exam reminder', { body: message, tag: reminder.id })
          }
          setNotice(message)
        }
        await loadData(false)
      } catch (error) {
        if (active) setActionError(getErrorMessage(error, 'A reminder could not be checked.'))
      }
    }
    check()
    const timer = window.setInterval(check, 60_000)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [data.exams, loadData, userId])

  const openMistakesForSubject = subject => mistakeItems.filter(item => (
    item.reviewStatus !== 'mastered' && String(item.subject || '').toLocaleLowerCase() === subject.name.toLocaleLowerCase()
  )).length

  if (loading) {
    return <section className="ec-page"><div className="ec-loading-card" role="status"><LoaderCircle className="ec-spin" size={22} /> Loading your examination data…</div></section>
  }

  if (loadError) {
    return (
      <section className="ec-page">
        <header className="ec-page-header"><div><span className="ec-eyebrow">YOUR PREPARATION SPACE</span><h1>Exam Countdown</h1><p>Keep every exam, chapter, and revision on track.</p></div></header>
        <div className="ec-alert ec-alert-error" role="alert"><TriangleAlert size={20} /><div><strong>Exam Countdown could not load your account data.</strong><p>{loadError}</p><button type="button" className="ec-button ec-button-secondary" onClick={() => loadData()}>Retry</button></div></div>
      </section>
    )
  }

  const countdown = activeExam ? getExamCountdown(activeExam, now) : null
  const chapterProgress = readiness?.chapters.length
    ? Math.round(readiness.chapters.filter(chapter => chapter.completionStatus === 'completed').length / readiness.chapters.length * 100)
    : null
  const remainingTasks = todayTasks.filter(task => task.status !== 'completed')
  const completedToday = todayTasks.length - remainingTasks.length
  const groupedPlanSessions = planPreview ? planPreview.sessions.reduce((groups, session) => {
    const key = planView === 'week' ? getWeekKey(session.scheduledDate) : session.scheduledDate
    groups[key] = [...(groups[key] || []), session]
    return groups
  }, {}) : {}

  return (
    <section className="ec-page">
      <header className="ec-page-header">
        <div>
          <span className="ec-eyebrow">YOUR PREPARATION SPACE</span>
          <h1>Exam Countdown</h1>
          <p>Prepare with a clear plan, one chapter and one focused session at a time.</p>
        </div>
        <button type="button" className="ec-button ec-button-primary" onClick={openExamForm}><Plus size={17} /> Add examination</button>
      </header>

      {(notice || actionError) && (
        <div className={`ec-alert ${actionError ? 'ec-alert-error' : 'ec-alert-success'}`} role={actionError ? 'alert' : 'status'}>
          {actionError ? <TriangleAlert size={17} /> : <CheckCircle2 size={17} />}
          <span>{actionError || notice}</span>
          <button type="button" className="ec-alert-close" aria-label="Dismiss message" onClick={() => { setNotice(''); setActionError('') }}><X size={15} /></button>
        </div>
      )}

      {plannerWarning && (
        <div className="ec-alert ec-alert-warning" role="status">
          <TriangleAlert size={17} /><span>Study Planner sync is limited: {plannerWarning}</span>
          <button type="button" className="ec-text-button" onClick={() => onNavigate('/study-planner')}>Open Study Planner</button>
        </div>
      )}

      {!data.exams.length ? (
        <div className="ec-empty">
          <span className="ec-empty-icon"><GraduationCap size={30} /></span>
          <h2>Start with your next examination</h2>
          <p>Add the exam date and your subjects. Your countdown, syllabus progress, revision schedule, and real preparation activity will appear here.</p>
          <button type="button" className="ec-button ec-button-primary" onClick={openExamForm}><Plus size={17} /> Add your first examination</button>
        </div>
      ) : (
        <>
          <div className="ec-exam-switcher">
            <label htmlFor="ec-exam-select">Active examination</label>
            <div className="ec-exam-select-wrap">
              <select id="ec-exam-select" value={activeExam?.id || ''} onChange={event => setSelectedExamId(event.target.value)}>
                {data.exams.map(exam => <option key={exam.id} value={exam.id}>{exam.name} · {formatExamDate(exam.examDate, exam.timeZone, { year: 'numeric' })}</option>)}
              </select>
              <ChevronDown size={16} aria-hidden="true" />
            </div>
            {activeExam?.status === 'upcoming' && !activeExam.isPrimary && <button type="button" className="ec-text-button" onClick={() => makePrimary(activeExam)} disabled={busy}>Set as primary</button>}
          </div>

          {activeExam && (
            <>
              <div className="ec-hero">
                <div className="ec-hero-copy">
                  <span className="ec-hero-kicker"><Timer size={15} /> {activeExam.examType}{activeExam.course ? ` · ${activeExam.course}` : ''}</span>
                  <h2>{activeExam.name}</h2>
                  <p>{formatExamDate(activeExam.examDate, activeExam.timeZone)}{activeExam.startTime ? ` · ${displayTime(activeExam.startTime)}` : ' · All-day date'}</p>
                  <p className="ec-hero-meta">{[activeExam.boardOrUniversity, activeExam.priority && `${activeExam.priority[0].toUpperCase()}${activeExam.priority.slice(1)} priority`, activeExam.scoreObtained !== null && activeExam.scoreTotal ? `Result ${activeExam.scoreObtained} / ${activeExam.scoreTotal}` : ''].filter(Boolean).join(' · ')}</p>
                  <div className="ec-hero-actions">
                    <button type="button" className="ec-button ec-button-on-blue" onClick={openEditExam}><Pencil size={15} /> Edit exam</button>
                    <button type="button" className="ec-button ec-button-ghost" onClick={openReminderForm}><Bell size={15} /> Add reminder</button>
                  </div>
                </div>
                <div className={`ec-countdown ${countdown?.state === 'past' ? 'is-past' : ''}`}>
                  {countdown?.state === 'today' ? (
                    <><strong>Today</strong><span>All-day examination</span></>
                  ) : countdown?.state === 'past' ? (
                    <><strong>{activeExam.status === 'completed' ? 'Completed' : 'Past'}</strong><span>Update its result or archive it.</span></>
                  ) : (
                    <>
                      <span className="ec-countdown-label">TIME REMAINING</span>
                      <div className="ec-countdown-units" aria-live="polite">
                        {(activeExam.startTime ? [
                          ['Days', countdown.days],
                          ['Hours', countdown.hours],
                          ['Minutes', countdown.minutes],
                          ['Seconds', countdown.seconds],
                        ] : [['Days', countdown.days]]).map(([label, value]) => <div key={label}><strong>{String(value).padStart(2, '0')}</strong><span>{label}</span></div>)}
                      </div>
                    </>
                  )}
                  <small>Times shown in {activeExam.timeZone}</small>
                </div>
              </div>

              <div className="ec-stat-grid">
                <article className="ec-stat-card"><span className="ec-stat-icon ec-blue"><BookOpen size={18} /></span><span className="ec-stat-label">Syllabus covered</span><strong>{chapterProgress === null ? '—' : `${chapterProgress}%`}</strong><small>{readiness?.chapters.length ? `${readiness.chapters.filter(chapter => chapter.completionStatus === 'completed').length} of ${readiness.chapters.length} chapters` : 'Add chapters to track progress'}</small></article>
                <article className="ec-stat-card"><span className="ec-stat-icon ec-lavender"><RefreshCw size={18} /></span><span className="ec-stat-label">Revisions</span><strong>{activeRevisions.filter(revision => revision.status === 'completed').length}<span> / {activeRevisions.length}</span></strong><small>completed / scheduled</small></article>
                <article className="ec-stat-card"><span className="ec-stat-icon ec-sage"><Target size={18} /></span><span className="ec-stat-label">Mock tests</span><strong>{activeTests.filter(test => test.status === 'completed').length}<span> / {activeTests.length}</span></strong><small>{activeTests.filter(test => test.status === 'scheduled').length} scheduled</small></article>
                <article className="ec-stat-card"><span className="ec-stat-icon ec-peach"><CheckCircle2 size={18} /></span><span className="ec-stat-label">Study tasks</span><strong>{activeTasks.filter(task => task.status === 'completed').length}<span> / {activeTasks.length}</span></strong><small>completed in Study Planner</small></article>
              </div>

              <nav className="ec-tabs" aria-label="Examination sections">
                {[
                  ['overview', 'Overview'],
                  ['syllabus', 'Syllabus'],
                  ['revisions', 'Revisions'],
                  ['mock-tests', 'Mock tests'],
                ].map(([value, label]) => <button key={value} type="button" className={activeTab === value ? 'is-active' : ''} onClick={() => setActiveTab(value)}>{label}</button>)}
              </nav>

              {activeTab === 'overview' && (
                <div className="ec-content-grid">
                  <div className="ec-main-column">
                    <section className="ec-panel">
                      <div className="ec-section-heading"><div><span className="ec-eyebrow">TODAY</span><h2>Today's preparation</h2><p>{formatDay(today, zone)} · {completedToday} of {todayTasks.length} tasks complete</p></div><button type="button" className="ec-button ec-button-secondary" onClick={openTaskForm}><Plus size={15} /> Add task</button></div>
                      {todayTasks.length ? (
                        <div className="ec-task-list">
                          {todayTasks.map(task => <TaskItem key={task.id} task={task} onToggle={toggleTask} onFocus={() => navigateTo(`/focus-room?plannerTask=${encodeURIComponent(task.id)}`)} />)}
                        </div>
                      ) : (
                        <div className="ec-inline-empty"><ListChecks size={20} /><div><strong>No exam tasks scheduled for today.</strong><span>Add one here or build a full schedule in Study Planner.</span></div><button type="button" className="ec-text-button" onClick={() => onNavigate('/study-planner')}>Open planner</button></div>
                      )}
                      {nextTasks.length > 0 && <p className="ec-quiet-note">{nextTasks.length} upcoming task{nextTasks.length === 1 ? '' : 's'} in your Study Planner. <button type="button" className="ec-inline-link" onClick={() => onNavigate('/study-planner')}>View calendar</button></p>}
                    </section>

                    <section className="ec-panel">
                      <div className="ec-section-heading"><div><span className="ec-eyebrow">SYLLABUS</span><h2>Subjects & chapter progress</h2></div><button type="button" className="ec-button ec-button-secondary" onClick={() => openSubjectForm()}><Plus size={15} /> Add subject</button></div>
                      {!activeSubjects.length ? <EmptyInline title="No subjects yet" text="Add the subjects included in this examination." action="Add a subject" onClick={() => openSubjectForm()} /> : (
                        <div className="ec-subject-list">
                          {activeSubjects.map(subject => {
                            const chapters = activeChapters.filter(chapter => chapter.subjectId === subject.id)
                            const done = chapters.filter(chapter => chapter.completionStatus === 'completed').length
                            const percentage = chapters.length ? Math.round(done / chapters.length * 100) : null
                            return (
                              <article className="ec-subject-card" key={subject.id}>
                                <div className="ec-subject-heading">
                                  <div><h3>{subject.name}</h3><span>{chapters.length ? `${done}/${chapters.length} chapters complete` : 'No chapters added'}</span></div>
                                  {percentage !== null && <strong>{percentage}%</strong>}
                                  <button type="button" className="ec-icon-button" aria-label={`Add chapter to ${subject.name}`} onClick={() => openChapterForm(null, subject)}><Plus size={16} /></button>
                                  <button type="button" className="ec-icon-button" aria-label={`Edit ${subject.name}`} onClick={() => openSubjectForm(subject)}><Pencil size={15} /></button>
                                  <button type="button" className="ec-icon-button ec-danger-icon" aria-label={`Delete ${subject.name}`} onClick={() => removeSubject(subject)}><Trash2 size={15} /></button>
                                </div>
                                <ProgressBar value={percentage || 0} label={`${subject.name} syllabus progress`} />
                                {chapters.length ? <div className="ec-chapter-list">{chapters.map(chapter => <ChapterItem key={chapter.id} chapter={chapter} onToggle={toggleChapter} onEdit={() => openChapterForm(chapter, subject)} onDelete={() => removeChapter(chapter)} />)}</div> : <p className="ec-subject-empty">Add chapter names and estimated study time to calculate your syllabus progress.</p>}
                                <div className="ec-subject-links">
                                  <button type="button" onClick={() => onNavigate('/flashcards')}>Review flashcards <ArrowRight size={14} /></button>
                                  <button type="button" onClick={() => onNavigate('/practice-zone')}>Practice questions <ArrowRight size={14} /></button>
                                  {openMistakesForSubject(subject) > 0 && <button type="button" onClick={() => onNavigate('/mistake-book')}>{openMistakesForSubject(subject)} open Mistake Book item{openMistakesForSubject(subject) === 1 ? '' : 's'} <ArrowRight size={14} /></button>}
                                </div>
                              </article>
                            )
                          })}
                        </div>
                      )}
                    </section>

                    <section className="ec-panel">
                      <div className="ec-section-heading"><div><span className="ec-eyebrow">UP NEXT</span><h2>Scheduled revisions & tests</h2></div><button type="button" className="ec-text-button" onClick={() => setActiveTab('revisions')}>View all</button></div>
                      <UpcomingItemList exam={activeExam} revisions={activeRevisions} tests={activeTests} chapters={activeChapters} now={now} onRevision={() => openRevisionForm()} onTest={() => openMockForm(null, activeSubjects[0])} />
                    </section>
                  </div>

                  <aside className="ec-side-column">
                    <section className="ec-readiness-card">
                      <span className="ec-eyebrow">PREPARATION CHECK-IN</span>
                      <h2>Readiness estimate</h2>
                      {readiness?.score === null ? <p className="ec-readiness-empty">Add syllabus chapters to start an estimate based on your saved preparation data.</p> : (
                        <>
                          <div className="ec-readiness-score"><strong>{readiness?.score}</strong><span>/100</span></div>
                          <ProgressBar value={readiness?.score || 0} label="Estimated exam readiness" />
                          <p className="ec-readiness-caption">A progress indicator, not a prediction of exam performance.</p>
                          <div className="ec-readiness-signals">{readiness?.components.map(component => <div key={component.key}><span>{component.label}</span><strong>{Math.round(component.value)}%</strong></div>)}</div>
                          <details className="ec-formula"><summary>How this estimate is calculated</summary><p>Weighted completion: syllabus 35%, revisions 15%, Study Planner practice 20%, recorded mock scores 15%, and estimated available study time 15%. Missing data is omitted and the remaining weights are rescaled. The time component uses your unfinished chapters' estimated minutes and Study Planner availability.</p></details>
                        </>
                      )}
                    </section>
                    <section className="ec-panel ec-plan-card">
                      <span className="ec-eyebrow">AI STUDY PLANNER</span>
                      <h2>Build your exam plan</h2>
                      <p>Gemini uses your unfinished chapters, completed topics, availability, commitments, and exam date to draft a schedule. You review it before anything is saved.</p>
                      {mistakeSignals.length > 0 && <p className="ec-signal-note"><BookOpen size={15} /> Open Mistake Book entries in {mistakeSignals.join(', ')} can be prioritized.</p>}
                      <button type="button" className="ec-button ec-button-primary ec-full-button" onClick={() => document.getElementById('ec-plan-form')?.scrollIntoView({ behavior: 'smooth', block: 'center' })}><Sparkles size={16} /> Generate AI plan</button>
                      <button type="button" className="ec-button ec-button-secondary ec-full-button" onClick={() => onNavigate('/study-planner')}><CalendarDays size={16} /> Open Study Planner</button>
                    </section>
                    <section className="ec-panel ec-reminder-panel">
                      <div className="ec-section-heading"><div><span className="ec-eyebrow">REMINDERS</span><h2>Exam reminders</h2></div><button type="button" className="ec-icon-button" aria-label="Add reminder" onClick={openReminderForm}><Plus size={16} /></button></div>
                      <p className="ec-quiet-note">Reminders are delivered while StudyMate is open. Browser notifications require permission.</p>
                      {notificationPermission !== 'granted' && <button type="button" className="ec-text-button" onClick={createReminderPermission}>Enable browser notifications</button>}
                      {activeReminders.filter(reminder => reminder.status !== 'disabled').length ? (
                        <div className="ec-reminder-list">{activeReminders.filter(reminder => reminder.status !== 'disabled').map(reminder => <div className="ec-reminder-item" key={reminder.id}><Bell size={14} /><span><strong>{reminder.message || 'Exam reminder'}</strong><small>{formatScheduledDateTime(reminder.reminderAt, activeExam.timeZone)} · {reminder.channel === 'browser' ? 'Browser' : 'In-app'} · {reminder.status}</small></span><button type="button" className="ec-icon-button" aria-label="Disable reminder" onClick={() => pageAction(() => disableExamReminder(userId, reminder.id), 'Reminder disabled.')}><X size={14} /></button></div>)}</div>
                      ) : <p className="ec-subject-empty">No reminders scheduled.</p>}
                    </section>
                  </aside>
                </div>
              )}

              {activeTab === 'syllabus' && (
                <div className="ec-single-column">
                  <section className="ec-panel">
                    <div className="ec-section-heading"><div><span className="ec-eyebrow">SYLLABUS TRACKER</span><h2>Subjects & chapters</h2><p>Track progress and estimated study time using your own syllabus.</p></div><button type="button" className="ec-button ec-button-primary" onClick={() => openSubjectForm()}><Plus size={15} /> Add subject</button></div>
                    {!activeSubjects.length ? <EmptyInline title="No subjects yet" text="Create a subject to start adding your chapters." action="Add subject" onClick={() => openSubjectForm()} /> : activeSubjects.map(subject => {
                      const chapters = activeChapters.filter(chapter => chapter.subjectId === subject.id)
                      const completeCount = chapters.filter(chapter => chapter.completionStatus === 'completed').length
                      const percentage = chapters.length ? Math.round(completeCount / chapters.length * 100) : 0
                      return <article className="ec-subject-card ec-subject-expanded" key={subject.id}>
                        <div className="ec-subject-heading"><div><h3>{subject.name}</h3><span>{chapters.length ? `${completeCount}/${chapters.length} chapters complete` : 'No chapters added'}</span></div><strong>{chapters.length ? `${percentage}%` : '—'}</strong><button type="button" className="ec-button ec-button-secondary" onClick={() => openChapterForm(null, subject)}><Plus size={15} /> Add chapter</button></div>
                        <ProgressBar value={percentage} label={`${subject.name} syllabus progress`} />
                        {chapters.length ? <div className="ec-chapter-list">{chapters.map(chapter => <ChapterItem key={chapter.id} chapter={chapter} onToggle={toggleChapter} onEdit={() => openChapterForm(chapter, subject)} onDelete={() => removeChapter(chapter)} />)}</div> : <p className="ec-subject-empty">No chapters recorded. Add chapters to show meaningful progress and readiness.</p>}
                      </article>
                    })}
                  </section>
                </div>
              )}

              {activeTab === 'revisions' && (
                <div className="ec-single-column">
                  <section className="ec-panel">
                    <div className="ec-section-heading"><div><span className="ec-eyebrow">SPACED REVIEW</span><h2>Revision schedule</h2><p>Revision sessions are also linked to your Study Planner calendar.</p></div><button type="button" className="ec-button ec-button-primary" onClick={() => openRevisionForm()}><Plus size={15} /> Schedule revision</button></div>
                    {!activeRevisions.length ? <EmptyInline title="No revisions scheduled" text="Schedule a revision for any chapter, or create an AI study plan with revision sessions." action="Schedule revision" onClick={() => openRevisionForm()} /> : <div className="ec-record-list">{activeRevisions.slice().sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt)).map(revision => <RevisionItem key={revision.id} revision={revision} chapter={activeChapters.find(chapter => chapter.id === revision.chapterId)} zone={activeExam.timeZone} onToggle={() => completeRevision(revision)} onEdit={() => openRevisionForm(revision)} onDelete={() => removeRevision(revision)} />)}</div>}
                  </section>
                </div>
              )}

              {activeTab === 'mock-tests' && (
                <div className="ec-single-column">
                  <section className="ec-panel">
                    <div className="ec-section-heading"><div><span className="ec-eyebrow">PRACTICE & RESULTS</span><h2>Mock test planner</h2><p>Record results only when you have them; blank scores are not counted as performance.</p></div><button type="button" className="ec-button ec-button-primary" onClick={() => openMockForm(null, activeSubjects[0])} disabled={!activeSubjects.length}><Plus size={15} /> Schedule mock test</button></div>
                    {!activeTests.length ? <EmptyInline title="No mock tests yet" text={activeSubjects.length ? 'Schedule a test for one of your examination subjects.' : 'Add a subject first, then schedule a mock test.'} action={activeSubjects.length ? 'Schedule test' : 'Add a subject'} onClick={() => activeSubjects.length ? openMockForm(null, activeSubjects[0]) : openSubjectForm()} /> : <div className="ec-record-list">{activeTests.slice().sort((a, b) => `${a.testDate}T${a.startTime}`.localeCompare(`${b.testDate}T${b.startTime}`)).map(test => <MockTestItem key={test.id} test={test} subject={activeSubjects.find(subject => subject.id === test.subjectId)} zone={activeExam.timeZone} onEdit={() => openMockForm(test)} onDelete={() => removeMockTest(test)} />)}</div>}
                    <ScoreTrend tests={activeTests} />
                    <button type="button" className="ec-button ec-button-secondary" onClick={() => onNavigate('/practice-zone')}><Target size={16} /> Go to Practice Zone</button>
                  </section>
                </div>
              )}

              {upcomingExams.length > 1 && <section className="ec-panel ec-other-exams"><div className="ec-section-heading"><div><span className="ec-eyebrow">YOUR CALENDAR</span><h2>Other upcoming examinations</h2></div></div><div className="ec-other-exam-list">{upcomingExams.filter(exam => exam.id !== activeExam.id).map(exam => <button key={exam.id} type="button" className="ec-other-exam" onClick={() => setSelectedExamId(exam.id)}><span><strong>{exam.name}</strong><small>{exam.examType} · {formatExamDate(exam.examDate, exam.timeZone, { month: 'short', day: 'numeric', year: 'numeric' })}</small></span><span className="ec-other-exam-days">{getExamCountdown(exam, now).days} days</span><ArrowRight size={16} /></button>)}</div></section>}

              {pastExams.length > 0 && <details className="ec-past-exams"><summary>Past and archived examinations <span>{pastExams.length}</span></summary><div>{pastExams.map(exam => <button type="button" key={exam.id} onClick={() => setSelectedExamId(exam.id)}><span><strong>{exam.name}</strong><small>{exam.status} · {formatExamDate(exam.examDate, exam.timeZone, { month: 'short', day: 'numeric', year: 'numeric' })}</small></span><ArrowRight size={15} /></button>)}</div></details>}

              <section className="ec-panel ec-ai-panel" id="ec-plan-form">
                <div className="ec-section-heading"><div><span className="ec-eyebrow">AI-ASSISTED PREPARATION</span><h2>Build a realistic exam study plan</h2><p>Uses your available days, daily hours, commitments, syllabus, and exam date. Nothing is scheduled until you approve it.</p></div><Sparkles size={23} /></div>
                {examDateInStudentZone <= today && <div className="ec-inline-empty"><TriangleAlert size={18} /><span>This examination is today or has passed. Create revisions, mock tests, and daily tasks below; the AI timetable requires a future exam date.</span></div>}
                <form className="ec-generator-form" onSubmit={generateExamPlan}>
                  <label><span>Weak subjects or priority areas</span><input value={generatorDraft?.weakSubjects || ''} onChange={event => updateGeneratorDraft('weakSubjects', event.target.value)} placeholder="Optional; defaults to subjects with open Mistake Book items" /></label>
                  <label><span>Strong subjects</span><input value={generatorDraft?.strongSubjects || ''} onChange={event => updateGeneratorDraft('strongSubjects', event.target.value)} placeholder="Optional, comma-separated" /></label>
                  <label className="ec-span-all"><span>Revision requirements</span><textarea rows={2} value={generatorDraft?.revisionRequirements || ''} onChange={event => updateGeneratorDraft('revisionRequirements', event.target.value)} placeholder="Optional: final review, spaced repetition, or specific chapters to revisit" /></label>
                  <div className="ec-generator-options ec-span-all">
                    <label><input type="checkbox" checked={Boolean(generatorDraft?.includeRevision)} onChange={event => updateGeneratorDraft('includeRevision', event.target.checked)} /> Include revision sessions</label>
                    <label><input type="checkbox" checked={Boolean(generatorDraft?.includeMockTests)} onChange={event => updateGeneratorDraft('includeMockTests', event.target.checked)} /> Include mock tests</label>
                    {generatorDraft?.includeMockTests && <label className="ec-mock-count"><span>Mock tests</span><input type="number" min="1" max="10" value={generatorDraft.mockTestCount} onChange={event => updateGeneratorDraft('mockTestCount', event.target.value)} /></label>}
                  </div>
                  <div className="ec-availability ec-span-all"><Clock3 size={16} /><span>{(planner.preferences.availableDays || []).join(', ') || 'No available days set'} · {planner.preferences.dailyAvailableHours} hours/day · {displayTime(planner.preferences.preferredStartTime)}–{displayTime(planner.preferences.preferredEndTime)} · {planner.preferences.sessionDurationMinutes} min sessions</span><button type="button" className="ec-text-button" onClick={() => onNavigate('/study-planner')}>Adjust in Study Planner</button></div>
                  {planError && <p className="ec-form-error ec-span-all" role="alert">{planError}</p>}
                  <button type="submit" className="ec-button ec-button-primary" disabled={generatingPlan || savingPlan || examDateInStudentZone <= today}>
                    {generatingPlan ? <><LoaderCircle className="ec-spin" size={17} /> Generating preview…</> : <><Sparkles size={16} /> Generate plan preview</>}
                  </button>
                </form>

                {planPreview && (
                  <section className="ec-plan-preview" aria-label="Editable study plan preview">
                    <div className="ec-section-heading"><div><span className="ec-eyebrow">NOT SAVED YET</span><h3>{planPreview.title}</h3><p>{formatExamDate(planPreview.startDate, zone, { month: 'short', day: 'numeric' })} - {formatExamDate(planPreview.endDate, zone, { month: 'short', day: 'numeric', year: 'numeric' })} · {planPreview.sessions.length} sessions</p></div><div className="ec-preview-tools"><button type="button" className={`ec-segment-button ${planView === 'day' ? 'is-active' : ''}`} onClick={() => setPlanView('day')}>By day</button><button type="button" className={`ec-segment-button ${planView === 'week' ? 'is-active' : ''}`} onClick={() => setPlanView('week')}>By week</button></div></div>
                    <div className="ec-preview-actions"><button type="button" className="ec-button ec-button-secondary" onClick={addPreviewSession}><Plus size={15} /> Add session</button><button type="button" className="ec-button ec-button-secondary" onClick={regeneratePlan} disabled={generatingPlan}><RefreshCw size={15} /> Regenerate all</button></div>
                    {!planPreview.sessions.length ? <div className="ec-inline-empty"><TriangleAlert size={18} /><span>Remove no more sessions without adding at least one before approval.</span></div> : Object.entries(groupedPlanSessions).sort(([a], [b]) => a.localeCompare(b)).map(([groupKey, sessions]) => (
                      <div className="ec-preview-group" key={groupKey}>
                      <div className="ec-preview-group-heading"><h4>{planView === 'day' ? formatDay(groupKey, zone) : formatWeek(groupKey, zone)}</h4>{planView === 'day' && <button type="button" className="ec-text-button" onClick={() => regeneratePlanDay(groupKey)} disabled={generatingPlan}><RefreshCw size={13} /> Regenerate day</button>}</div>
                        {sessions.slice().sort((a, b) => a.startTime.localeCompare(b.startTime)).map(session => <PlanSessionEditor key={session.id} session={session} onChange={editPreviewSession} onRemove={removePreviewSession} />)}
                      </div>
                    ))}
                    <div className="ec-preview-footer">{planError && <p className="ec-form-error" role="alert">{planError}</p>}<button type="button" className="ec-button ec-button-primary" onClick={savePlan} disabled={savingPlan || generatingPlan}><Save size={16} /> {savingPlan ? 'Saving approved plan…' : 'Approve & add to Study Planner'}</button><button type="button" className="ec-text-button" onClick={() => { setPlanPreview(null); setPlanError('') }} disabled={savingPlan}>Discard preview</button></div>
                  </section>
                )}
              </section>
            </>
          )}
        </>
      )}

      {modal && (activeExam || modal === 'exam') && (
        <div className="ec-modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) closeModal() }}>
          <section className="ec-modal" role="dialog" aria-modal="true" aria-labelledby="ec-modal-title">
            <header><div><span className="ec-eyebrow">EXAM COUNTDOWN</span><h2 id="ec-modal-title">{modalTitle(modal)}</h2></div><button type="button" className="ec-icon-button" aria-label="Close dialog" onClick={closeModal}><X size={18} /></button></header>
            <form onSubmit={submitModal}>
              {(modal === 'exam' || modal === 'editExam') && <ExamFormFields draft={draft} update={updateDraft} isEdit={modal === 'editExam'} zone={zone} />}
              {(modal === 'subject' || modal === 'editSubject') && <label><span>Subject name</span><input required maxLength={100} value={draft.name || ''} onChange={event => updateDraft('name', event.target.value)} placeholder="e.g. Biology" /></label>}
              {(modal === 'chapter' || modal === 'editChapter') && <ChapterFormFields draft={draft} update={updateDraft} subjects={activeSubjects} />}
              {(modal === 'mock' || modal === 'editMock') && <MockFormFields draft={draft} update={updateDraft} subjects={activeSubjects} />}
              {(modal === 'revision' || modal === 'editRevision') && <RevisionFormFields draft={draft} update={updateDraft} chapters={activeChapters} />}
              {modal === 'reminder' && <ReminderFormFields draft={draft} update={updateDraft} permission={notificationPermission} />}
              {modal === 'task' && <TaskFormFields draft={draft} update={updateDraft} subjects={activeSubjects} />}
              {modalError && <p className="ec-form-error" role="alert">{modalError}</p>}
              <footer><button type="button" className="ec-button ec-button-secondary" onClick={closeModal} disabled={busy}>Cancel</button><button type="submit" className="ec-button ec-button-primary" disabled={busy}>{busy ? <><LoaderCircle className="ec-spin" size={16} /> Saving…</> : <><Save size={15} /> Save</>}</button>{modal === 'editExam' && <button type="button" className="ec-button ec-button-danger" onClick={deleteActiveExam} disabled={busy}><Trash2 size={15} /> Delete exam</button>}</footer>
            </form>
          </section>
        </div>
      )}
    </section>
  )
}

function modalTitle(modal) {
  return ({
    exam: 'Add examination',
    editExam: 'Edit examination',
    subject: 'Add subject',
    editSubject: 'Rename subject',
    chapter: 'Add syllabus chapter',
    editChapter: 'Edit chapter',
    mock: 'Schedule mock test',
    editMock: 'Update mock test',
    revision: 'Schedule revision',
    editRevision: 'Edit revision',
    reminder: 'Schedule reminder',
    task: 'Add exam preparation task',
  })[modal] || 'Update examination'
}

function TaskItem({ task, onToggle, onFocus }) {
  return (
    <article className={`ec-task-item ${task.status === 'completed' ? 'is-complete' : ''}`}>
      <button type="button" className="ec-task-check" aria-label={`${task.status === 'completed' ? 'Reopen' : 'Complete'} ${task.title}`} onClick={() => onToggle(task)}>{task.status === 'completed' && <Check size={15} />}</button>
      <div className="ec-task-copy"><strong>{task.title}</strong><span>{displayTime(task.startTime)} · {task.durationMinutes} min · {task.subject || 'Exam preparation'}{task.topic ? ` · ${task.topic}` : ''}</span></div>
      <span className={`ec-category-pill ec-category-${task.category}`}>{CATEGORY_LABELS[task.category] || 'Study task'}</span>
      <button type="button" className="ec-text-button" onClick={onFocus}>Start focus</button>
    </article>
  )
}

function ChapterItem({ chapter, onToggle, onEdit, onDelete }) {
  return (
    <div className={`ec-chapter-item ${chapter.completionStatus === 'completed' ? 'is-complete' : ''}`}>
      <button type="button" className="ec-chapter-toggle" onClick={() => onToggle(chapter)} aria-label={`${chapter.completionStatus === 'completed' ? 'Mark incomplete' : 'Mark complete'}: ${chapter.name}`}>{chapter.completionStatus === 'completed' && <Check size={14} />}</button>
      <span className="ec-chapter-name"><strong>{chapter.name}</strong><small>{displayMinutes(chapter.estimatedMinutes)} estimate · {chapter.priority} priority · {chapter.revisionStatus.replaceAll('_', ' ')}</small></span>
      <span className={`ec-status-pill ec-status-${chapter.completionStatus}`}>{chapter.completionStatus.replaceAll('_', ' ')}</span>
      <button type="button" className="ec-icon-button" aria-label={`Edit ${chapter.name}`} onClick={onEdit}><Pencil size={14} /></button>
      <button type="button" className="ec-icon-button ec-danger-icon" aria-label={`Delete ${chapter.name}`} onClick={onDelete}><Trash2 size={14} /></button>
    </div>
  )
}

function RevisionItem({ revision, chapter, zone, onToggle, onEdit, onDelete }) {
  return (
    <article className={`ec-record-item ${revision.status === 'completed' ? 'is-complete' : ''}`}>
      <button type="button" className="ec-task-check" aria-label={revision.status === 'completed' ? 'Mark revision pending' : 'Mark revision completed'} onClick={onToggle}>{revision.status === 'completed' && <Check size={15} />}</button>
      <div className="ec-record-copy"><strong>{chapter?.name || 'Exam revision'}</strong><span>{revision.revisionType} revision · {formatScheduledDateTime(revision.scheduledAt, zone)}</span>{revision.notes && <small>{revision.notes}</small>}</div>
      <span className={`ec-status-pill ec-status-${revision.status}`}>{revision.status}</span>
      <button type="button" className="ec-icon-button" aria-label="Edit revision" onClick={onEdit}><Pencil size={14} /></button>
      <button type="button" className="ec-icon-button ec-danger-icon" aria-label="Delete revision" onClick={onDelete}><Trash2 size={14} /></button>
    </article>
  )
}

function MockTestItem({ test, subject, zone, onEdit, onDelete }) {
  const score = test.totalMarks > 0 && test.obtainedMarks !== null ? `${test.obtainedMarks} / ${test.totalMarks} (${Math.round(test.obtainedMarks / test.totalMarks * 100)}%)` : 'No score recorded'
  return (
    <article className="ec-record-item">
      <span className="ec-record-icon"><Target size={18} /></span>
      <div className="ec-record-copy"><strong>{test.title}</strong><span>{subject?.name || 'Subject'} · {formatExamDate(test.testDate, zone, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}{test.startTime ? ` · ${displayTime(test.startTime)}` : ''}</span><small>{test.status === 'completed' ? score : 'Scheduled'}{test.durationMinutes ? ` · ${test.durationMinutes} min` : ''}</small></div>
      <span className={`ec-status-pill ec-status-${test.status}`}>{test.status}</span>
      <button type="button" className="ec-icon-button" aria-label="Edit mock test" onClick={onEdit}><Pencil size={14} /></button>
      <button type="button" className="ec-icon-button ec-danger-icon" aria-label="Delete mock test" onClick={onDelete}><Trash2 size={14} /></button>
    </article>
  )
}

function ScoreTrend({ tests }) {
  const scored = tests.filter(test => (
    test.status === 'completed' && test.totalMarks > 0 && test.obtainedMarks !== null
  )).sort((left, right) => left.testDate.localeCompare(right.testDate))
  if (scored.length < 2) {
    return <p className="ec-trend-empty">{scored.length ? 'One mock-test score is recorded. Complete another test with marks to view a trend.' : 'Record completed mock-test marks to see your score trend. No sample scores are shown.'}</p>
  }
  const points = scored.map((test, index) => ({
    x: scored.length === 1 ? 300 : 34 + index * (532 / (scored.length - 1)),
    y: 126 - (test.obtainedMarks / test.totalMarks) * 102,
    score: Math.round(test.obtainedMarks / test.totalMarks * 100),
    title: test.title,
    date: test.testDate,
  }))
  return (
    <div className="ec-trend-card">
      <div><h3>Recorded mock-test score trend</h3><span>Percent of total marks; based only on saved results.</span></div>
      <svg viewBox="0 0 600 160" role="img" aria-label={`Mock test scores: ${points.map(point => `${point.title} ${point.score} percent`).join(', ')}`}>
        {[0, 50, 100].map(value => {
          const y = 126 - value * 1.02
          return <g key={value}><line x1="34" y1={y} x2="566" y2={y} className="ec-chart-grid" /><text x="0" y={y + 4} className="ec-chart-label">{value}%</text></g>
        })}
        <polyline points={points.map(point => `${point.x},${point.y}`).join(' ')} className="ec-chart-line" />
        {points.map((point, index) => <g key={`${point.title}-${index}`}><circle cx={point.x} cy={point.y} r="5" className="ec-chart-point" /><text x={point.x} y="151" textAnchor="middle" className="ec-chart-label">{point.date.slice(5)}</text><title>{point.title}: {point.score}%</title></g>)}
      </svg>
    </div>
  )
}

function UpcomingItemList({ exam, revisions, tests, chapters, now, onRevision, onTest }) {
  const upcoming = [
    ...revisions.filter(item => item.status === 'pending').map(item => ({
      id: item.id,
      sortAt: item.scheduledAt,
      dateLabel: formatScheduledDateTime(item.scheduledAt, exam.timeZone),
      type: 'Revision',
      title: chapters.find(chapter => chapter.id === item.chapterId)?.name || 'Exam revision',
    })),
    ...tests.filter(item => item.status === 'scheduled' && item.testDate >= dateKeyInTimeZone(now, exam.timeZone)).map(item => ({
      id: item.id,
      sortAt: localDateTimeToIso(item.testDate, item.startTime || '12:00', exam.timeZone),
      dateLabel: `${formatExamDate(item.testDate, exam.timeZone, { weekday: 'short', month: 'short', day: 'numeric' })}${item.startTime ? ` · ${displayTime(item.startTime)}` : ' · Date only'}`,
      type: 'Mock test',
      title: item.title,
    })),
  ].filter(item => Date.parse(item.sortAt) >= now).sort((a, b) => a.sortAt.localeCompare(b.sortAt)).slice(0, 4)
  if (!upcoming.length) return <div className="ec-inline-empty"><CalendarDays size={20} /><div><strong>No upcoming revisions or tests.</strong><span>Schedule one now, or let the AI include them in your plan.</span></div><button type="button" className="ec-text-button" onClick={onRevision}>Schedule revision</button><button type="button" className="ec-text-button" onClick={onTest}>Schedule test</button></div>
  return <div className="ec-upcoming-list">{upcoming.map(item => <article key={`${item.type}-${item.id}`}><span className="ec-upcoming-icon">{item.type === 'Revision' ? <RefreshCw size={16} /> : <Target size={16} />}</span><div><strong>{item.title}</strong><small>{item.type} · {item.dateLabel}</small></div><span className="ec-upcoming-type">{item.type}</span></article>)}</div>
}

function ProgressBar({ value, label }) {
  const safe = Math.min(100, Math.max(0, Number(value) || 0))
  return <div className="ec-progress-track" role="progressbar" aria-label={label} aria-valuenow={safe} aria-valuemin="0" aria-valuemax="100"><span style={{ width: `${safe}%` }} /></div>
}

function EmptyInline({ title, text, action, onClick }) {
  return <div className="ec-empty-inline"><BookOpen size={20} /><div><strong>{title}</strong><span>{text}</span></div><button type="button" className="ec-button ec-button-secondary" onClick={onClick}><Plus size={15} /> {action}</button></div>
}

function PlanSessionEditor({ session, onChange, onRemove }) {
  return (
    <article className="ec-plan-session">
      <div className="ec-plan-session-fields">
        <label><span>Title</span><input value={session.title} maxLength={120} onChange={event => onChange(session.id, 'title', event.target.value)} /></label>
        <label><span>Subject</span><input value={session.subject} maxLength={80} onChange={event => onChange(session.id, 'subject', event.target.value)} /></label>
        <label><span>Topic</span><input value={session.topic} maxLength={160} onChange={event => onChange(session.id, 'topic', event.target.value)} /></label>
        <label><span>Date</span><input type="date" value={session.scheduledDate} onChange={event => onChange(session.id, 'scheduledDate', event.target.value)} /></label>
        <label><span>Start</span><input type="time" value={session.startTime} onChange={event => onChange(session.id, 'startTime', event.target.value)} /></label>
        <label><span>Minutes</span><input type="number" min="5" max="180" value={session.durationMinutes} onChange={event => onChange(session.id, 'durationMinutes', Number(event.target.value))} /></label>
        <label><span>Type</span><select value={session.category} onChange={event => onChange(session.id, 'category', event.target.value)}>{PLANNER_CATEGORIES.map(category => <option key={category.value} value={category.value}>{category.label}</option>)}</select></label>
      </div>
      {session.description && <p>{session.description}</p>}
      <button type="button" className="ec-text-button ec-remove-session" onClick={() => onRemove(session.id)}><Trash2 size={14} /> Remove session</button>
    </article>
  )
}

function ExamFormFields({ draft, update, isEdit, zone }) {
  return (
    <div className="ec-form-grid">
      <label><span>Examination name</span><input required maxLength={120} value={draft.name || ''} onChange={event => update('name', event.target.value)} placeholder="e.g. Final examinations" /></label>
      <label><span>Type</span><input required maxLength={80} value={draft.examType || ''} onChange={event => update('examType', event.target.value)} placeholder="e.g. Semester exam" /></label>
      <label><span>Board / university</span><input maxLength={120} value={draft.boardOrUniversity || ''} onChange={event => update('boardOrUniversity', event.target.value)} placeholder="Optional" /></label>
      <label><span>Course / grade</span><input maxLength={120} value={draft.course || ''} onChange={event => update('course', event.target.value)} placeholder="Optional" /></label>
      <label><span>Exam date</span><input type="date" required value={draft.examDate || ''} onChange={event => update('examDate', event.target.value)} /></label>
      <label><span>Start time <small>Optional; blank means all-day</small></span><input type="time" value={draft.startTime || ''} onChange={event => update('startTime', event.target.value)} /></label>
      <label><span>End time</span><input type="time" value={draft.endTime || ''} onChange={event => update('endTime', event.target.value)} /></label>
      <label><span>Priority</span><select value={draft.priority || 'medium'} onChange={event => update('priority', event.target.value)}>{PRIORITIES.map(value => <option key={value} value={value}>{value[0].toUpperCase() + value.slice(1)}</option>)}</select></label>
      <label><span>Target score <small>Optional</small></span><input type="number" min="0" step="0.5" value={draft.targetScore ?? ''} onChange={event => update('targetScore', event.target.value)} /></label>
      <label><span>Local time zone</span><input required maxLength={80} value={draft.timeZone || zone} onChange={event => update('timeZone', event.target.value)} /></label>
      {isEdit && <label><span>Status</span><select value={draft.status || 'upcoming'} onChange={event => update('status', event.target.value)}><option value="upcoming">Upcoming</option><option value="completed">Completed</option><option value="archived">Archived</option></select></label>}
      {isEdit && <label><span>Exam total marks <small>Optional result</small></span><input type="number" min="0.01" step="0.5" value={draft.scoreTotal ?? ''} onChange={event => update('scoreTotal', event.target.value)} /></label>}
      {isEdit && <label><span>Marks obtained <small>Optional result</small></span><input type="number" min="0" step="0.5" value={draft.scoreObtained ?? ''} onChange={event => update('scoreObtained', event.target.value)} /></label>}
      {!isEdit && <label className="ec-checkbox-label"><input type="checkbox" checked={Boolean(draft.isPrimary)} onChange={event => update('isPrimary', event.target.checked)} /> Set as primary examination</label>}
      {!isEdit && <label className="ec-span-all"><span>Subjects <small>Optional; separate names with commas or new lines</small></span><textarea rows={2} value={draft.subjectsText || ''} onChange={event => update('subjectsText', event.target.value)} placeholder="Mathematics, Physics, Biology" /></label>}
      <label className="ec-span-all"><span>Description / notes</span><textarea rows={3} maxLength={2000} value={draft.description || ''} onChange={event => update('description', event.target.value)} /></label>
    </div>
  )
}

function ChapterFormFields({ draft, update, subjects }) {
  return (
    <div className="ec-form-grid">
      <label className="ec-span-all"><span>Subject</span><select required value={draft.subjectId || ''} onChange={event => update('subjectId', event.target.value)}><option value="">Select a subject</option>{subjects.map(subject => <option key={subject.id} value={subject.id}>{subject.name}</option>)}</select></label>
      <label className="ec-span-all"><span>Chapter / topic</span><input required maxLength={160} value={draft.name || ''} onChange={event => update('name', event.target.value)} placeholder="e.g. Electromagnetic induction" /></label>
      <label><span>Estimated study minutes</span><input type="number" min="1" max="1440" value={draft.estimatedMinutes || 60} onChange={event => update('estimatedMinutes', Number(event.target.value))} /></label>
      <label><span>Priority</span><select value={draft.priority || 'medium'} onChange={event => update('priority', event.target.value)}>{PRIORITIES.map(value => <option key={value} value={value}>{value}</option>)}</select></label>
      <label><span>Difficulty</span><select value={draft.difficulty || 'medium'} onChange={event => update('difficulty', event.target.value)}><option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option></select></label>
      <label><span>Completion</span><select value={draft.completionStatus || 'not_started'} onChange={event => update('completionStatus', event.target.value)}><option value="not_started">Not started</option><option value="in_progress">In progress</option><option value="completed">Completed</option></select></label>
      <label><span>Revision state</span><select value={draft.revisionStatus || 'not_scheduled'} onChange={event => update('revisionStatus', event.target.value)}><option value="not_scheduled">Not scheduled</option><option value="needs_revision">Needs revision</option><option value="scheduled">Scheduled</option><option value="completed">Completed</option></select></label>
      <label className="ec-span-all"><span>Notes</span><textarea rows={2} maxLength={2000} value={draft.notes || ''} onChange={event => update('notes', event.target.value)} /></label>
    </div>
  )
}

function MockFormFields({ draft, update, subjects }) {
  return (
    <div className="ec-form-grid">
      <label><span>Subject</span><select required value={draft.subjectId || ''} onChange={event => update('subjectId', event.target.value)}><option value="">Select a subject</option>{subjects.map(subject => <option key={subject.id} value={subject.id}>{subject.name}</option>)}</select></label>
      <label><span>Test title</span><input required maxLength={120} value={draft.title || ''} onChange={event => update('title', event.target.value)} placeholder="e.g. Unit 2 mock" /></label>
      <label><span>Date</span><input type="date" required value={draft.testDate || ''} onChange={event => update('testDate', event.target.value)} /></label>
      <label><span>Start time</span><input type="time" required value={draft.startTime || ''} onChange={event => update('startTime', event.target.value)} /></label>
      <label><span>Duration (minutes)</span><input type="number" required min="1" max="720" value={draft.durationMinutes ?? ''} onChange={event => update('durationMinutes', event.target.value)} /></label>
      <label><span>Status</span><select value={draft.status || 'scheduled'} onChange={event => update('status', event.target.value)}><option value="scheduled">Scheduled</option><option value="completed">Completed</option></select></label>
      <label><span>Total marks</span><input type="number" min="0.01" step="0.5" value={draft.totalMarks ?? ''} onChange={event => update('totalMarks', event.target.value)} /></label>
      <label><span>Target marks</span><input type="number" min="0" step="0.5" value={draft.targetMarks ?? ''} onChange={event => update('targetMarks', event.target.value)} /></label>
      <label><span>Obtained marks</span><input type="number" min="0" step="0.5" value={draft.obtainedMarks ?? ''} onChange={event => update('obtainedMarks', event.target.value)} /></label>
      <label className="ec-span-all"><span>Notes</span><textarea rows={2} maxLength={2000} value={draft.notes || ''} onChange={event => update('notes', event.target.value)} /></label>
    </div>
  )
}

function RevisionFormFields({ draft, update, chapters }) {
  return (
    <div className="ec-form-grid">
      <label className="ec-span-all"><span>Chapter <small>Optional for general revision</small></span><select value={draft.chapterId || ''} onChange={event => update('chapterId', event.target.value)}><option value="">General exam revision</option>{chapters.map(chapter => <option key={chapter.id} value={chapter.id}>{chapter.name}</option>)}</select></label>
      <label><span>Revision number</span><input type="number" min="1" max="10" value={draft.revisionNumber || 1} onChange={event => update('revisionNumber', event.target.value)} /></label>
      <label><span>Revision type</span><select value={draft.revisionType || 'custom'} onChange={event => update('revisionType', event.target.value)}><option value="first">First</option><option value="second">Second</option><option value="final">Final</option><option value="custom">Custom</option></select></label>
      <label className="ec-span-all"><span>Local date and time</span><input type="datetime-local" required value={draft.scheduledLocal || ''} onChange={event => update('scheduledLocal', event.target.value)} /></label>
      <label><span>Status</span><select value={draft.status || 'pending'} onChange={event => update('status', event.target.value)}><option value="pending">Pending</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option></select></label>
      <label className="ec-span-all"><span>Notes</span><textarea rows={2} maxLength={1000} value={draft.notes || ''} onChange={event => update('notes', event.target.value)} /></label>
    </div>
  )
}

function ReminderFormFields({ draft, update, permission }) {
  return (
    <div className="ec-form-grid">
      <label><span>Reminder for</span><select value={draft.reminderType} onChange={event => update('reminderType', event.target.value)}><option value="exam_approaching">Examination</option><option value="syllabus_deadline">Syllabus deadline</option><option value="revision">Revision</option><option value="mock_test">Mock test</option><option value="preparation_task">Preparation task</option></select></label>
      <label><span>Delivery</span><select value={draft.channel} onChange={event => update('channel', event.target.value)}><option value="in_app">In-app</option><option value="browser" disabled={permission !== 'granted'}>Browser notification</option></select></label>
      <label><span>Date</span><input type="date" required value={draft.reminderDate || ''} onChange={event => update('reminderDate', event.target.value)} /></label>
      <label><span>Time</span><input type="time" required value={draft.reminderTime || ''} onChange={event => update('reminderTime', event.target.value)} /></label>
      <label className="ec-span-all"><span>Message</span><input maxLength={240} value={draft.message || ''} onChange={event => update('message', event.target.value)} /></label>
      {permission !== 'granted' && <p className="ec-form-hint ec-span-all">Browser notifications are unavailable until permission is granted; choose in-app delivery or enable them in the reminder panel.</p>}
    </div>
  )
}

function TaskFormFields({ draft, update, subjects }) {
  return (
    <div className="ec-form-grid">
      <label className="ec-span-all"><span>Task title</span><input required maxLength={120} value={draft.title || ''} onChange={event => update('title', event.target.value)} /></label>
      <label><span>Subject</span><select value={draft.subject || ''} onChange={event => update('subject', event.target.value)}><option value="">General exam prep</option>{subjects.map(subject => <option key={subject.id} value={subject.name}>{subject.name}</option>)}</select></label>
      <label><span>Topic</span><input maxLength={160} value={draft.topic || ''} onChange={event => update('topic', event.target.value)} /></label>
      <label><span>Date</span><input type="date" required value={draft.scheduledDate || ''} onChange={event => update('scheduledDate', event.target.value)} /></label>
      <label><span>Start</span><input type="time" required value={draft.startTime || ''} onChange={event => update('startTime', event.target.value)} /></label>
      <label><span>Duration (minutes)</span><input type="number" min="5" max="720" value={draft.durationMinutes || 45} onChange={event => update('durationMinutes', event.target.value)} /></label>
      <label><span>Task type</span><select value={draft.category || 'exam_prep'} onChange={event => update('category', event.target.value)}>{PLANNER_CATEGORIES.map(category => <option key={category.value} value={category.value}>{category.label}</option>)}</select></label>
      <label><span>Priority</span><select value={draft.priority || 'medium'} onChange={event => update('priority', event.target.value)}>{PRIORITIES.map(value => <option key={value} value={value}>{value}</option>)}</select></label>
      <label className="ec-span-all"><span>Description</span><textarea rows={2} maxLength={1000} value={draft.description || ''} onChange={event => update('description', event.target.value)} /></label>
    </div>
  )
}
