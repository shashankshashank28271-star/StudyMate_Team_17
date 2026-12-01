import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Accessibility, Bell, BookOpen, Check, ChevronRight, CircleHelp, Clock3,
  Database, Download, ExternalLink, Eye, FileText, FolderOpen, GraduationCap,
  Headphones, Info, LockKeyhole, Mail, Moon, Palette, RotateCcw, Save,
  Settings2, ShieldCheck, Sparkles, Sun, Upload, UserRound, Volume2, X,
} from 'lucide-react'
import { supabase } from '../auth/supabase'
import {
  AMBIENT_SOUNDS, DEFAULT_FOCUS_PREFERENCES, loadFocusRoomData,
  readFocusRoomLocalData, saveFocusRoomLocalData, saveFocusRoomPreferences,
  TIMER_SOUNDS,
} from '../services/focusRoom'
import { loadExamCountdownData } from '../services/examCountdown'
import { getFlashcardLibrary, getOwnedStudyDocuments } from '../services/flashcards'
import {
  DEFAULT_PLANNER_PREFERENCES, loadStudyPlannerData, persistPlannerPreferences,
  readPlannerLocalData, savePlannerLocalData,
} from '../services/studyPlanner'
import { FocusRoomAudio } from '../services/focusRoomAudio'
import {
  getProfileImageUrl, MAX_PROFILE_IMAGE_SIZE, normalizeSettings,
  removeProfileImage, saveUserProfile, saveUserSettings, submitSettingsFeedback,
  uploadProfileImage,
} from '../services/settings'

const categories = [
  { id: 'profile', label: 'My Profile', icon: UserRound, description: 'Personal information and profile picture.' },
  { id: 'account', label: 'Account', icon: LockKeyhole, description: 'Sign-in email, password and sessions.' },
  { id: 'appearance', label: 'Appearance', icon: Palette, description: 'Theme and accessibility preferences.' },
  { id: 'notifications', label: 'Notifications', icon: Bell, description: 'Configure the reminder sources StudyMate supports.' },
  { id: 'study', label: 'Study Preferences', icon: BookOpen, description: 'Goals, study times and learning preferences.' },
  { id: 'focus', label: 'Focus Room', icon: Headphones, description: 'Timer, break and sound preferences.' },
  { id: 'ai', label: 'AI Preferences', icon: Sparkles, description: 'Set your default AI explanation style.' },
  { id: 'privacy', label: 'Privacy & Security', icon: ShieldCheck, description: 'Review account privacy and security details.' },
  { id: 'connected', label: 'Connected Features', icon: Settings2, description: 'Open available StudyMate learning tools.' },
  { id: 'data', label: 'Data & Storage', icon: Database, description: 'Review your saved records and export them.' },
  { id: 'help', label: 'Help & Support', icon: CircleHelp, description: 'Find answers or send feedback.' },
  { id: 'about', label: 'About StudyMate', icon: Info, description: 'Product details and legal information.' },
]

const feedbackCategories = [
  ['question', 'Question'],
  ['bug', 'Report a bug'],
  ['feature', 'Feature idea'],
  ['account', 'Account help'],
  ['other', 'Other'],
]

const languages = [
  ['en', 'English'],
  ['es', 'Spanish'],
  ['fr', 'French'],
  ['hi', 'Hindi'],
  ['bn', 'Bengali'],
  ['ar', 'Arabic'],
  ['pt', 'Portuguese'],
]

function profileFromUser(user) {
  const metadata = user?.user_metadata || {}
  const text = key => typeof metadata[key] === 'string' ? metadata[key] : ''
  const fullName = text('full_name') || text('name')
  const language = text('preferred_language')
  return {
    fullName,
    displayName: text('display_name') || fullName,
    phone: text('phone'),
    grade: text('grade'),
    school: text('school'),
    board: text('board'),
    country: text('country'),
    timeZone: text('time_zone') || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    language: languages.some(([code]) => code === language) ? language : 'en',
  }
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return 'Unavailable'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function providerLabel(user) {
  const providers = user?.app_metadata?.providers
    || user?.identities?.map(identity => identity.provider).filter(Boolean)
    || []
  return providers.length ? [...new Set(providers)].map(value => value[0].toUpperCase() + value.slice(1)).join(', ') : 'Not provided by Supabase'
}

function parseSubjects(value) {
  return [...new Set(value.split(',').map(subject => subject.trim()).filter(Boolean))]
    .map(subject => subject.slice(0, 80))
    .slice(0, 20)
}

function Field({ label, hint, children, className = '' }) {
  return <label className={`settings-field ${className}`}><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>
}

function Toggle({ label, description, checked, onChange, disabled = false }) {
  return (
    <div className="settings-toggle-row">
      <span><strong>{label}</strong>{description && <small>{description}</small>}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        className={`settings-switch ${checked ? 'is-on' : ''}`}
        onClick={() => onChange(!checked)}
      ><i /></button>
    </div>
  )
}

function SettingsCard({ icon: Icon, title, description, children, className = '' }) {
  return (
    <section className={`settings-card ${className}`}>
      <div className="settings-card-heading">
        <span className="settings-card-icon"><Icon size={18} /></span>
        <div><h2>{title}</h2>{description && <p>{description}</p>}</div>
      </div>
      {children}
    </section>
  )
}

function PreferenceReset({ onReset, disabled = false }) {
  return <button type="button" className="settings-quiet-button" onClick={onReset} disabled={disabled}><RotateCcw size={14} /> Reset to default</button>
}

function SaveActions({ busy, label = 'Save changes', onReset }) {
  return (
    <div className="settings-form-actions">
      {onReset && <PreferenceReset onReset={onReset} disabled={busy} />}
      <button type="submit" className="settings-primary-button" disabled={busy}><Save size={15} />{busy ? 'Saving…' : label}</button>
    </div>
  )
}

function StatusNotice({ error, success }) {
  if (!error && !success) return null
  return <div className={`settings-notice ${error ? 'is-error' : 'is-success'}`} role={error ? 'alert' : 'status'}>{error ? <X size={16} /> : <Check size={16} />}<span>{error || success}</span></div>
}

export default function SettingsPage({
  user,
  navItems,
  onNavigate,
  themeMode,
  onThemeModeChange,
  appearance,
  onAppearanceChange,
}) {
  const [activeCategory, setActiveCategory] = useState('profile')
  const [profileDraft, setProfileDraft] = useState(() => profileFromUser(user))
  const [settings, setSettings] = useState(() => normalizeSettings(user?.user_metadata?.studymate_settings))
  const [studyDraft, setStudyDraft] = useState(() => normalizeSettings(user?.user_metadata?.studymate_settings).study)
  const [studySubjects, setStudySubjects] = useState(() => normalizeSettings(user?.user_metadata?.studymate_settings).study.preferredSubjects.join(', '))
  const [aiDraft, setAiDraft] = useState(() => normalizeSettings(user?.user_metadata?.studymate_settings).ai)
  const [focusDeepDefault, setFocusDeepDefault] = useState(() => normalizeSettings(user?.user_metadata?.studymate_settings).focus.deepFocusDefault)
  const [plannerPreferences, setPlannerPreferences] = useState(DEFAULT_PLANNER_PREFERENCES)
  const [focusPreferences, setFocusPreferences] = useState(DEFAULT_FOCUS_PREFERENCES)
  const [sourceState, setSourceState] = useState({})
  const [stats, setStats] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [busyAction, setBusyAction] = useState('')
  const [actionError, setActionError] = useState('')
  const [actionSuccess, setActionSuccess] = useState('')
  const [avatarUrl, setAvatarUrl] = useState('')
  const [avatarBusy, setAvatarBusy] = useState(false)
  const [notificationPermission, setNotificationPermission] = useState(() => (
    'Notification' in window ? Notification.permission : 'unsupported'
  ))
  const [previewingSound, setPreviewingSound] = useState(false)
  const [feedbackDraft, setFeedbackDraft] = useState({ category: 'question', subject: '', message: '' })
  const [feedbackBusy, setFeedbackBusy] = useState(false)
  const [feedbackError, setFeedbackError] = useState('')
  const [feedbackSuccess, setFeedbackSuccess] = useState('')
  const fileInput = useRef(null)
  const audio = useRef(null)
  const previewTimer = useRef(null)
  const userId = user?.id || ''
  const hasAvatar = Boolean(user?.user_metadata?.studymate_avatar_path)
  const displayedAvatarUrl = hasAvatar ? avatarUrl : ''
  const currentCategory = categories.find(item => item.id === activeCategory) || categories[0]
  const availableFeatures = useMemo(() => (navItems || []).filter(item => item.path !== '/home' && item.path !== '/settings'), [navItems])

  const loadSources = useCallback(async () => {
    if (!userId) return
    setLoading(true)
    setLoadError('')
    const results = await Promise.allSettled([
      loadStudyPlannerData(userId, { includeFocusSessions: false }),
      loadFocusRoomData(userId),
      getOwnedStudyDocuments(userId),
      getFlashcardLibrary(userId),
    ])
    const statuses = {}
    let nextStats = {}
    if (results[0].status === 'fulfilled') {
      const result = results[0].value
      setPlannerPreferences(result.data.preferences)
      statuses.planner = { available: !result.error, synced: result.synced, message: result.error?.message || '' }
      nextStats.plans = { value: result.data.plans.length, source: result.synced ? 'Synced with Supabase' : 'Browser data; sync unavailable' }
    } else {
      statuses.planner = { available: false, message: results[0].reason?.message || 'Study Planner preferences are unavailable.' }
      nextStats.plans = { error: statuses.planner.message }
    }
    if (results[1].status === 'fulfilled') {
      const result = results[1].value
      setFocusPreferences(result.data.preferences)
      statuses.focus = { available: !result.error, synced: result.synced, message: result.error?.message || '' }
      nextStats.sessions = {
        value: result.data.sessions.filter(session => session.sessionType === 'focus' && session.completionStatus === 'completed').length,
        source: result.synced ? 'Synced with Supabase' : 'Browser data; sync unavailable',
      }
    } else {
      statuses.focus = { available: false, message: results[1].reason?.message || 'Focus Room preferences are unavailable.' }
      nextStats.sessions = { error: statuses.focus.message }
    }
    if (results[2].status === 'fulfilled') {
      const documents = results[2].value
      nextStats.documents = {
        value: documents.length,
        source: `${documents.length} private document record${documents.length === 1 ? '' : 's'}`,
      }
      nextStats.storage = { value: formatBytes(documents.reduce((sum, document) => sum + Number(document.size_bytes || 0), 0)), source: 'Study documents only' }
    } else {
      nextStats.documents = { error: results[2].reason?.message || 'Document data is unavailable.' }
      nextStats.storage = { error: nextStats.documents.error }
    }
    if (results[3].status === 'fulfilled') {
      nextStats.decks = { value: results[3].value.decks.length, source: 'Saved flashcard decks' }
    } else {
      nextStats.decks = { error: results[3].reason?.message || 'Flashcard data is unavailable.' }
    }
    setSourceState(statuses)
    setStats(nextStats)
    const failed = results.filter(result => result.status === 'rejected')
    if (failed.length === results.length) setLoadError('Study data could not be loaded. Check your connection and try again.')
    setLoading(false)
  }, [userId])

  useEffect(() => { loadSources() }, [loadSources])

  const refreshAvatar = useCallback(async (path, isCurrent) => {
    try {
      const url = await getProfileImageUrl(path)
      if (isCurrent()) setAvatarUrl(url)
    } catch (error) {
      if (isCurrent()) setActionError(error.message)
    }
  }, [])

  useEffect(() => {
    let active = true
    let refreshTimer
    const path = user?.user_metadata?.studymate_avatar_path
    if (!path) return undefined
    const loadAvatar = () => refreshAvatar(path, () => active)
    loadAvatar()
    refreshTimer = window.setInterval(loadAvatar, 50 * 60 * 1000)
    return () => {
      active = false
      window.clearInterval(refreshTimer)
    }
  }, [refreshAvatar, user?.id, user?.user_metadata?.studymate_avatar_path])

  useEffect(() => () => {
    if (previewTimer.current) window.clearTimeout(previewTimer.current)
    if (audio.current) audio.current.close()
  }, [])

  async function runAction(action, successMessage, work) {
    setBusyAction(action)
    setActionError('')
    setActionSuccess('')
    try {
      const result = await work()
      setActionSuccess(typeof result === 'string' ? result : successMessage)
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'The setting could not be saved.')
    } finally {
      setBusyAction('')
    }
  }

  async function saveProfile(event) {
    event.preventDefault()
    await runAction('profile', 'Your profile was saved.', async () => {
      const savedUser = await saveUserProfile(user, profileDraft)
      setProfileDraft(profileFromUser(savedUser))
    })
  }

  async function handleAvatarUpload(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (file.size > MAX_PROFILE_IMAGE_SIZE) {
      setActionError('Profile images must be smaller than 2 MB.')
      return
    }
    setAvatarBusy(true)
    setActionError('')
    setActionSuccess('')
    try {
      const result = await uploadProfileImage(user, file)
      setAvatarUrl(result.signedUrl)
      setActionSuccess(result.warning || 'Your profile image was saved.')
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Your profile image could not be uploaded.')
    } finally {
      setAvatarBusy(false)
    }
  }

  async function handleAvatarRemove() {
    if (!window.confirm('Remove your current profile picture?')) return
    setAvatarBusy(true)
    setActionError('')
    setActionSuccess('')
    try {
      const result = await removeProfileImage(user)
      setAvatarUrl('')
      setActionSuccess(result.warning || 'Your profile picture was removed.')
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Your profile picture could not be removed.')
    } finally {
      setAvatarBusy(false)
    }
  }

  async function changeEmail(event) {
    event.preventDefault()
    const email = event.currentTarget.elements.email.value.trim()
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setActionError('Enter a valid email address.')
      return
    }
    if (email.toLowerCase() === user.email?.toLowerCase()) {
      setActionError('That is already your current email address.')
      return
    }
    await runAction('email', 'Email update requested. Check your inboxes to confirm the change.', async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { error } = await supabase.auth.updateUser({ email })
      if (error) throw new Error(`Could not update your email: ${error.message}`)
    })
  }

  async function sendPasswordReset() {
    await runAction('password', 'Password reset link sent. Follow the secure link in your email to choose a new password.', async () => {
      if (!supabase || !user?.email) throw new Error('A verified account email is required to send a password reset link.')
      const { error } = await supabase.auth.resetPasswordForEmail(user.email, {
        redirectTo: `${window.location.origin}/reset-password`,
      })
      if (error) throw new Error(`Could not send a password reset link: ${error.message}`)
    })
  }

  async function signOutEverywhere() {
    if (!window.confirm('Sign out this account on all devices, including this one? You will need to sign in again.')) return
    await runAction('sessions', 'Signed out of all sessions.', async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { error } = await supabase.auth.signOut({ scope: 'global' })
      if (error) throw new Error(`Could not sign out all sessions: ${error.message}`)
      onNavigate('/')
    })
  }

  async function saveStudyPreferences(event) {
    event.preventDefault()
    const days = plannerPreferences.availableDays.filter(Boolean)
    if (!days.length) {
      setActionError('Select at least one preferred study day.')
      return
    }
    const start = plannerPreferences.preferredStartTime
    const end = plannerPreferences.preferredEndTime
    if (!start || !end || start >= end) {
      setActionError('Study hours must have a valid start time before the end time.')
      return
    }
    const dailyAvailableHours = Number(plannerPreferences.dailyAvailableHours)
    const dailyGoalMinutes = Number(plannerPreferences.dailyGoalMinutes)
    const weeklyGoalHours = Number(plannerPreferences.weeklyGoalHours)
    const sessionDurationMinutes = Number(plannerPreferences.sessionDurationMinutes)
    const breakDurationMinutes = Number(plannerPreferences.breakDurationMinutes)
    if (dailyAvailableHours < 0.25 || dailyAvailableHours > 16 || dailyGoalMinutes < 15 || dailyGoalMinutes > 960 || weeklyGoalHours < 1 || weeklyGoalHours > 80) {
      setActionError('Available study time must be 0.25–16 hours/day, daily goal 15–960 minutes, and weekly goal 1–80 hours.')
      return
    }
    if (sessionDurationMinutes < 10 || sessionDurationMinutes > 180 || breakDurationMinutes < 0 || breakDurationMinutes > 60) {
      setActionError('Study sessions must be 10–180 minutes and breaks 0–60 minutes.')
      return
    }
    const nextPlanner = {
      ...plannerPreferences,
      dailyAvailableHours,
      dailyGoalMinutes,
      weeklyGoalHours,
      sessionDurationMinutes,
      breakDurationMinutes,
      updatedAt: new Date().toISOString(),
    }
    const nextStudy = {
      ...studyDraft,
      preferredSubjects: parseSubjects(studySubjects),
    }
    const previousPlanner = plannerPreferences
    await runAction('study', 'Study preferences saved.', async () => {
      await persistPlannerPreferences(userId, nextPlanner)
      let updatedSettings
      try {
        const result = await saveUserSettings(user, { study: nextStudy })
        updatedSettings = result.settings
      } catch (error) {
        try {
          await persistPlannerPreferences(userId, previousPlanner)
        } catch (rollbackError) {
          throw new Error(`Study hours were saved but the other preferences failed (${error.message}); rollback also failed (${rollbackError.message}).`)
        }
        throw error
      }
      let localWarning = ''
      try {
        const local = readPlannerLocalData(userId)
        savePlannerLocalData(userId, { ...local, preferences: nextPlanner })
      } catch (error) {
        localWarning = `Preferences are saved to Supabase, but this browser could not update its Study Planner cache: ${error.message}`
      }
      setPlannerPreferences(nextPlanner)
      setStudyDraft(updatedSettings.study)
      setStudySubjects(updatedSettings.study.preferredSubjects.join(', '))
      setSettings(updatedSettings)
      return localWarning || 'Study preferences saved.'
    })
  }

  async function saveFocusPreferences(event) {
    event.preventDefault()
    const nextFocus = {
      ...focusPreferences,
      focusMinutes: Number(focusPreferences.focusMinutes),
      shortBreakMinutes: Number(focusPreferences.shortBreakMinutes),
      longBreakMinutes: Number(focusPreferences.longBreakMinutes),
      sessionsBeforeLongBreak: Number(focusPreferences.sessionsBeforeLongBreak),
      ambientVolume: Number(focusPreferences.ambientVolume),
      dailyGoalMinutes: Number(focusPreferences.dailyGoalMinutes),
      weeklyGoalHours: Number(focusPreferences.weeklyGoalHours),
      targetSessions: Number(focusPreferences.targetSessions),
      updatedAt: new Date().toISOString(),
    }
    if (nextFocus.focusMinutes < 1 || nextFocus.focusMinutes > 180
      || nextFocus.shortBreakMinutes < 1 || nextFocus.shortBreakMinutes > 60
      || nextFocus.longBreakMinutes < 1 || nextFocus.longBreakMinutes > 120
      || nextFocus.sessionsBeforeLongBreak < 1 || nextFocus.sessionsBeforeLongBreak > 12
      || nextFocus.ambientVolume < 0 || nextFocus.ambientVolume > 100
      || nextFocus.dailyGoalMinutes < 1 || nextFocus.dailyGoalMinutes > 1440
      || nextFocus.weeklyGoalHours < 1 || nextFocus.weeklyGoalHours > 168
      || nextFocus.targetSessions < 1 || nextFocus.targetSessions > 50) {
      setActionError('Review the timer, break, session-count and volume limits.')
      return
    }
    const previousFocus = focusPreferences
    await runAction('focus', 'Focus Room preferences saved.', async () => {
      await saveFocusRoomPreferences(userId, nextFocus)
      try {
        const result = await saveUserSettings(user, { focus: { deepFocusDefault } })
        setSettings(result.settings)
      } catch (error) {
        try {
          await saveFocusRoomPreferences(userId, previousFocus)
        } catch (rollbackError) {
          throw new Error(`Focus Room settings were saved but the default mode failed (${error.message}); rollback also failed (${rollbackError.message}).`)
        }
        throw error
      }
      let localWarning = ''
      try {
        const local = readFocusRoomLocalData(userId)
        saveFocusRoomLocalData(userId, { ...local, preferences: nextFocus })
      } catch (error) {
        localWarning = `Preferences are saved to Supabase, but this browser could not update its Focus Room cache: ${error.message}`
      }
      setFocusPreferences(nextFocus)
      return localWarning || 'Focus Room preferences saved.'
    })
  }

  async function persistPlannerPreferenceChange(next) {
    const updated = { ...next, updatedAt: new Date().toISOString() }
    await persistPlannerPreferences(userId, updated)
    let warning = ''
    try {
      const local = readPlannerLocalData(userId)
      savePlannerLocalData(userId, { ...local, preferences: updated })
    } catch (error) {
      warning = `The setting is saved in Supabase, but the browser cache could not be updated: ${error.message}`
    }
    setPlannerPreferences(updated)
    return warning
  }

  async function persistFocusPreferenceChange(next) {
    const updated = { ...next, updatedAt: new Date().toISOString() }
    await saveFocusRoomPreferences(userId, updated)
    let warning = ''
    try {
      const local = readFocusRoomLocalData(userId)
      saveFocusRoomLocalData(userId, { ...local, preferences: updated })
    } catch (error) {
      warning = `The setting is saved in Supabase, but the browser cache could not be updated: ${error.message}`
    }
    setFocusPreferences(updated)
    return warning
  }

  async function updateStudyReminderSetting(enabled) {
    await runAction('study-notifications', 'Study Planner reminder preference saved.', async () => {
      if (enabled && notificationPermission !== 'granted') throw new Error('Enable browser notification permission first.')
      return await persistPlannerPreferenceChange({ ...plannerPreferences, browserNotificationsEnabled: enabled })
    })
  }

  async function updateFocusNotificationSetting(enabled) {
    await runAction('focus-notifications', 'Focus Room notification preference saved.', async () => {
      if (enabled && notificationPermission !== 'granted') throw new Error('Enable browser notification permission first.')
      return await persistFocusPreferenceChange({ ...focusPreferences, notificationsEnabled: enabled })
    })
  }

  async function resetNotificationPreferences() {
    if (!window.confirm('Turn off Study Planner browser reminders and Focus Room completion alerts? Browser permission itself will not be changed.')) return
    await runAction('notifications-reset', 'Notification preferences reset.', async () => {
      const previousPlanner = plannerPreferences
      const nextPlanner = { ...plannerPreferences, browserNotificationsEnabled: false, updatedAt: new Date().toISOString() }
      const nextFocus = { ...focusPreferences, notificationsEnabled: false, updatedAt: new Date().toISOString() }
      await persistPlannerPreferences(userId, nextPlanner)
      try {
        await saveFocusRoomPreferences(userId, nextFocus)
      } catch (error) {
        try {
          await persistPlannerPreferences(userId, previousPlanner)
        } catch (rollbackError) {
          throw new Error(`Study Planner notifications were reset but Focus Room failed (${error.message}); rollback also failed (${rollbackError.message}).`)
        }
        throw error
      }
      let warning = ''
      try {
        savePlannerLocalData(userId, { ...readPlannerLocalData(userId), preferences: nextPlanner })
        saveFocusRoomLocalData(userId, { ...readFocusRoomLocalData(userId), preferences: nextFocus })
      } catch (error) {
        warning = `Settings are reset in Supabase, but this browser cache could not be updated: ${error.message}`
      }
      setPlannerPreferences(nextPlanner)
      setFocusPreferences(nextFocus)
      return warning || 'Notification preferences reset.'
    })
  }

  async function requestNotificationPermission() {
    if (!('Notification' in window)) {
      setActionError('This browser does not support desktop notifications. In-app reminders remain available.')
      return
    }
    if (Notification.permission === 'granted') {
      setNotificationPermission('granted')
      setActionSuccess('Browser notifications are already allowed.')
      return
    }
    try {
      const permission = await Notification.requestPermission()
      setNotificationPermission(permission)
      setActionError('')
      setActionSuccess(permission === 'granted'
        ? 'Browser notifications are enabled. Reminders are delivered only while StudyMate is open.'
        : 'Permission was not granted. Reminder preferences remain available in-app.')
    } catch (error) {
      setActionError(error instanceof Error ? `Browser permission could not be requested: ${error.message}` : 'Browser permission could not be requested.')
      setActionSuccess('')
    }
  }

  async function saveAISettings(event) {
    event.preventDefault()
    await runAction('ai', 'AI preferences saved.', async () => {
      const next = {
        ...aiDraft,
        defaultSubject: aiDraft.defaultSubject.trim().slice(0, 80),
        defaultGrade: aiDraft.defaultGrade.trim().slice(0, 40),
        defaultBoard: aiDraft.defaultBoard.trim().slice(0, 60),
      }
      const result = await saveUserSettings(user, { ai: next })
      setAiDraft(result.settings.ai)
      setSettings(result.settings)
    })
  }

  async function resetStudyPreferences() {
    if (!window.confirm('Reset only Study Preferences to their defaults? Your profile, study tasks and plans will not be deleted.')) return
    await runAction('study-reset', 'Study Preferences reset.', async () => {
      const defaults = { ...DEFAULT_PLANNER_PREFERENCES, updatedAt: new Date().toISOString() }
      const previousPlanner = plannerPreferences
      await persistPlannerPreferences(userId, defaults)
      const resetStudy = normalizeSettings(settings).study
      resetStudy.preferredSubjects = []
      resetStudy.revisionFrequency = 'weekly'
      resetStudy.learningStyle = 'step-by-step'
      resetStudy.defaultQuestionDifficulty = 'Medium'
      resetStudy.explanationStyle = 'step-by-step'
      let result
      try {
        result = await saveUserSettings(user, { study: resetStudy })
      } catch (error) {
        try {
          await persistPlannerPreferences(userId, previousPlanner)
        } catch (rollbackError) {
          throw new Error(`Study Planner defaults were saved but account preferences failed (${error.message}); rollback also failed (${rollbackError.message}).`)
        }
        throw error
      }
      let warning = ''
      try {
        savePlannerLocalData(userId, { ...readPlannerLocalData(userId), preferences: defaults })
      } catch (error) {
        warning = `The reset is saved to Supabase, but this browser cache could not be updated: ${error.message}`
      }
      setPlannerPreferences(defaults)
      setStudyDraft(result.settings.study)
      setStudySubjects('')
      setSettings(result.settings)
      return warning || 'Study Preferences reset.'
    })
  }

  async function resetFocusPreferences() {
    if (!window.confirm('Reset only Focus Room preferences? Your timer history and tasks will remain unchanged.')) return
    await runAction('focus-reset', 'Focus Room preferences reset.', async () => {
      const defaults = { ...DEFAULT_FOCUS_PREFERENCES, updatedAt: new Date().toISOString() }
      const previousFocus = focusPreferences
      await saveFocusRoomPreferences(userId, defaults)
      let result
      try {
        result = await saveUserSettings(user, { focus: { deepFocusDefault: false } })
      } catch (error) {
        try {
          await saveFocusRoomPreferences(userId, previousFocus)
        } catch (rollbackError) {
          throw new Error(`Focus Room defaults were saved but account preferences failed (${error.message}); rollback also failed (${rollbackError.message}).`)
        }
        throw error
      }
      let warning = ''
      try {
        saveFocusRoomLocalData(userId, { ...readFocusRoomLocalData(userId), preferences: defaults })
      } catch (error) {
        warning = `The reset is saved to Supabase, but this browser cache could not be updated: ${error.message}`
      }
      setFocusPreferences(defaults)
      setFocusDeepDefault(false)
      setSettings(result.settings)
      return warning || 'Focus Room preferences reset.'
    })
  }

  async function resetAISettings() {
    if (!window.confirm('Reset only AI Learning Preferences to their defaults?')) return
    await runAction('ai-reset', 'AI preferences reset.', async () => {
      const defaults = normalizeSettings({}).ai
      const result = await saveUserSettings(user, { ai: defaults })
      setAiDraft(result.settings.ai)
      setSettings(result.settings)
    })
  }

  async function previewAmbient() {
    setActionError('')
    setActionSuccess('')
    try {
      if (!audio.current) audio.current = new FocusRoomAudio()
      await audio.current.startAmbient(focusPreferences.favoriteAmbient, focusPreferences.ambientVolume)
      setPreviewingSound(true)
      if (previewTimer.current) window.clearTimeout(previewTimer.current)
      previewTimer.current = window.setTimeout(() => {
        audio.current?.stopAmbient(focusPreferences.favoriteAmbient)
        setPreviewingSound(false)
      }, 5000)
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Audio preview is unavailable.')
    }
  }

  async function previewTimerSound() {
    setActionError('')
    setActionSuccess('')
    try {
      if (!audio.current) audio.current = new FocusRoomAudio()
      await audio.current.playAlert(focusPreferences.timerSound)
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Timer sound preview is unavailable.')
    }
  }

  function stopAmbientPreview() {
    if (previewTimer.current) window.clearTimeout(previewTimer.current)
    audio.current?.stopAmbient(focusPreferences.favoriteAmbient)
    setPreviewingSound(false)
  }

  async function sendFeedback(event) {
    event.preventDefault()
    setFeedbackBusy(true)
    setFeedbackError('')
    setFeedbackSuccess('')
    try {
      await submitSettingsFeedback(userId, feedbackDraft)
      setFeedbackDraft({ category: 'question', subject: '', message: '' })
      setFeedbackSuccess('Your feedback was submitted successfully.')
    } catch (error) {
      setFeedbackError(error instanceof Error ? error.message : 'Feedback could not be submitted.')
    } finally {
      setFeedbackBusy(false)
    }
  }

  async function exportData() {
    await runAction('export', 'Your personal data export has been downloaded.', async () => {
      const labels = ['My Documents', 'Flashcards', 'Study Planner', 'Focus Room', 'Exam Countdown']
      const tasks = [
        getOwnedStudyDocuments(userId),
        getFlashcardLibrary(userId),
        loadStudyPlannerData(userId),
        loadFocusRoomData(userId),
        loadExamCountdownData(userId),
      ]
      const results = await Promise.allSettled(tasks)
      const exported = {}
      const unavailable = []
      results.forEach((result, index) => {
        if (result.status === 'rejected') {
          unavailable.push({ source: labels[index], reason: result.reason?.message || 'Unavailable' })
          return
        }
        if ([2, 3].includes(index) && result.value.error) {
          unavailable.push({ source: labels[index], reason: result.value.error.message, included: 'Browser data only; not fully synced.' })
        }
        if (index === 0) exported.documents = result.value
        if (index === 1) exported.flashcards = result.value.decks
        if (index === 2) exported.studyPlanner = result.value.data
        if (index === 3) exported.focusRoom = result.value.data
        if (index === 4) exported.examCountdown = result.value
      })
      const payload = {
        exportedAt: new Date().toISOString(),
        account: {
          id: user.id,
          email: user.email,
          profile: profileFromUser(user),
          settings,
        },
        records: exported,
        unavailableOrLocalOnlySources: unavailable,
        note: 'Documents are exported as metadata only. Private uploaded files and authentication credentials are not included.',
      }
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `studymate-data-${new Date().toISOString().slice(0, 10)}.json`
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      return unavailable.length
        ? `Export downloaded. ${unavailable.length} unavailable or local-only source${unavailable.length === 1 ? ' is' : 's are'} listed in the file.`
        : 'Your personal data export has been downloaded.'
    })
  }

  function changeAppearance(key, value) {
    onAppearanceChange({ ...appearance, [key]: value })
    setActionError('')
    setActionSuccess('Appearance preference saved in this browser.')
  }

  async function resetAppearance() {
    if (!window.confirm('Reset only Appearance preferences?')) return
    onThemeModeChange('light')
    onAppearanceChange({ density: 'comfortable', reducedMotion: false, largerText: false })
    setActionError('')
    setActionSuccess('Appearance preferences reset.')
  }

  function renderProfile() {
    return (
      <>
        <SettingsCard icon={UserRound} title="My Profile" description="Your profile details are saved to your authenticated Supabase account.">
          <form className="settings-form" onSubmit={saveProfile}>
            <div className="settings-avatar-editor">
              <span className="settings-large-avatar">{displayedAvatarUrl ? <img src={displayedAvatarUrl} alt="Your profile" /> : <UserRound size={28} />}</span>
              <div><strong>Profile picture</strong><small>Private JPG or PNG · up to 2 MB</small>
                <div className="settings-inline-actions">
                  <button type="button" className="settings-secondary-button" onClick={() => fileInput.current?.click()} disabled={avatarBusy}><Upload size={14} />{avatarBusy ? 'Uploading…' : hasAvatar ? 'Replace picture' : 'Upload picture'}</button>
                  {hasAvatar && <button type="button" className="settings-quiet-button" onClick={handleAvatarRemove} disabled={avatarBusy}>Remove</button>}
                  <input ref={fileInput} type="file" accept="image/jpeg,image/png" hidden onChange={handleAvatarUpload} />
                </div>
              </div>
            </div>
            <div className="settings-form-grid">
              <Field label="Full name"><input required maxLength={100} value={profileDraft.fullName} onChange={event => setProfileDraft({ ...profileDraft, fullName: event.target.value })} autoComplete="name" /></Field>
              <Field label="Display name"><input maxLength={60} value={profileDraft.displayName} onChange={event => setProfileDraft({ ...profileDraft, displayName: event.target.value })} /></Field>
              <Field label="Email address" hint="Managed securely by Supabase Authentication."><input value={user?.email || ''} readOnly aria-readonly="true" /></Field>
              <Field label="Phone number (optional)"><input type="tel" maxLength={30} value={profileDraft.phone} onChange={event => setProfileDraft({ ...profileDraft, phone: event.target.value })} autoComplete="tel" /></Field>
              <Field label="Grade or class"><input maxLength={80} value={profileDraft.grade} onChange={event => setProfileDraft({ ...profileDraft, grade: event.target.value })} /></Field>
              <Field label="School or college (optional)"><input maxLength={120} value={profileDraft.school} onChange={event => setProfileDraft({ ...profileDraft, school: event.target.value })} /></Field>
              <Field label="Board or university (optional)"><input maxLength={120} value={profileDraft.board} onChange={event => setProfileDraft({ ...profileDraft, board: event.target.value })} /></Field>
              <Field label="Country"><input maxLength={80} value={profileDraft.country} onChange={event => setProfileDraft({ ...profileDraft, country: event.target.value })} autoComplete="country-name" /></Field>
              <Field label="Timezone" hint="Use an IANA timezone, for example Asia/Kolkata."><input maxLength={80} value={profileDraft.timeZone} onChange={event => setProfileDraft({ ...profileDraft, timeZone: event.target.value })} /></Field>
              <Field label="Preferred language"><select value={profileDraft.language} onChange={event => setProfileDraft({ ...profileDraft, language: event.target.value })}>{languages.map(([code, label]) => <option key={code} value={code}>{label}</option>)}</select></Field>
            </div>
            <SaveActions busy={busyAction === 'profile'} />
          </form>
        </SettingsCard>
      </>
    )
  }

  function renderAccount() {
    const created = user?.created_at ? new Date(user.created_at).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) : 'Not provided'
    const confirmed = user?.email_confirmed_at ? 'Email confirmed' : 'Email confirmation pending'
    return (
      <>
        <SettingsCard icon={LockKeyhole} title="Account overview" description="Authentication and account security are handled by Supabase Auth.">
          <div className="settings-account-grid">
            <div><small>Account email</small><strong>{user?.email || 'Unavailable'}</strong></div>
            <div><small>Account status</small><strong>{confirmed}</strong></div>
            <div><small>Created</small><strong>{created}</strong></div>
            <div><small>Sign-in provider</small><strong>{providerLabel(user)}</strong></div>
          </div>
        </SettingsCard>
        <SettingsCard icon={Mail} title="Update email" description="Supabase may require confirmation from your current and new email addresses.">
          <form className="settings-form settings-account-form" onSubmit={changeEmail}>
            <Field label="New email address"><input name="email" type="email" required autoComplete="email" defaultValue={user?.email || ''} /></Field>
            <button type="submit" className="settings-primary-button" disabled={busyAction === 'email'}>{busyAction === 'email' ? 'Sending…' : 'Request email change'}</button>
          </form>
        </SettingsCard>
        <SettingsCard icon={ShieldCheck} title="Password and sessions" description="Passwords are never stored in StudyMate application tables.">
          <div className="settings-action-row"><div><strong>Change password</strong><small>Use the existing secure email recovery and reset flow.</small></div><button type="button" className="settings-secondary-button" onClick={sendPasswordReset} disabled={busyAction === 'password'}>{busyAction === 'password' ? 'Sending…' : 'Send reset link'}</button></div>
          <div className="settings-action-row"><div><strong>Sign out everywhere</strong><small>Revoke all Supabase sessions, including this browser.</small></div><button type="button" className="settings-danger-button" onClick={signOutEverywhere} disabled={busyAction === 'sessions'}>{busyAction === 'sessions' ? 'Signing out…' : 'Sign out all sessions'}</button></div>
        </SettingsCard>
      </>
    )
  }

  function renderAppearance() {
    return (
      <SettingsCard icon={Palette} title="Appearance" description="Theme changes apply across the authenticated StudyMate application.">
        <div className="settings-theme-options" role="group" aria-label="Color theme">
          {[['light', Sun, 'Light'], ['dark', Moon, 'Dark'], ['system', Accessibility, 'System']].map(([value, Icon, label]) => (
            <button key={value} type="button" className={`settings-theme-option ${themeMode === value ? 'is-selected' : ''}`} onClick={() => { onThemeModeChange(value); setActionSuccess(`${label} theme selected.`); setActionError('') }} aria-pressed={themeMode === value}>
              <Icon size={19} /><strong>{label}</strong><span>{value === 'system' ? 'Follows your device' : `${label} interface`}</span>
            </button>
          ))}
        </div>
        <div className="settings-theme-preview" aria-label="Live theme preview">
          <div className="settings-preview-window"><span /><span /><span /></div>
          <div><strong>Live preview</strong><small>The selected theme is already active throughout StudyMate.</small></div>
          <span className="settings-preview-sample">Study smarter</span>
        </div>
        <div className="settings-toggle-list">
          <div className="settings-select-row"><span><strong>Layout density</strong><small>Adjust spacing in the Settings workspace.</small></span><select value={appearance.density} onChange={event => changeAppearance('density', event.target.value)}><option value="comfortable">Comfortable</option><option value="compact">Compact</option></select></div>
          <Toggle label="Reduce animations" description="Reduce motion across the application." checked={appearance.reducedMotion} onChange={value => changeAppearance('reducedMotion', value)} />
          <Toggle label="Larger text" description="Increase text size in areas that support scalable sizing." checked={appearance.largerText} onChange={value => changeAppearance('largerText', value)} />
        </div>
        <div className="settings-form-actions"><PreferenceReset onReset={resetAppearance} /></div>
      </SettingsCard>
    )
  }

  function renderNotifications() {
    return (
      <>
        <SettingsCard icon={Bell} title="Browser permission" description="Permission is requested only after you choose Enable. Reminders work while StudyMate is open; they are not delivered by a server when your browser is closed.">
          <div className="settings-action-row"><div><strong>Browser notification access</strong><small>Status: {notificationPermission === 'unsupported' ? 'Not supported by this browser' : notificationPermission}</small></div><button type="button" className="settings-secondary-button" onClick={requestNotificationPermission} disabled={notificationPermission === 'granted' || notificationPermission === 'unsupported'}>{notificationPermission === 'granted' ? 'Allowed' : 'Enable browser alerts'}</button></div>
        </SettingsCard>
        <SettingsCard icon={Clock3} title="Study Planner reminders" description={sourceState.planner?.message || 'Uses your existing Study Planner preference for browser reminders.'}>
          <Toggle label="Browser reminders for study tasks" description="Applies to Study Planner tasks configured for browser delivery." checked={plannerPreferences.browserNotificationsEnabled} disabled={busyAction === 'study-notifications' || !sourceState.planner?.available} onChange={updateStudyReminderSetting} />
          {!sourceState.planner?.available && <p className="settings-inline-warning">{sourceState.planner?.message || 'Study Planner preferences are unavailable.'}</p>}
        </SettingsCard>
        <SettingsCard icon={Headphones} title="Focus Room alerts" description={sourceState.focus?.message || 'Uses the existing Focus Room completion notification setting.'}>
          <Toggle label="Focus session completion alerts" description="Browser alerts for completed Focus Room sessions." checked={focusPreferences.notificationsEnabled} disabled={busyAction === 'focus-notifications' || !sourceState.focus?.available} onChange={updateFocusNotificationSetting} />
          {!sourceState.focus?.available && <p className="settings-inline-warning">{sourceState.focus?.message || 'Focus Room preferences are unavailable.'}</p>}
        </SettingsCard>
        <SettingsCard icon={Bell} title="Other notification sources">
          <div className="settings-source-list">
            <div><span><GraduationCap size={16} /> Exam, revision and mock-test reminders</span><strong>Configure per examination</strong><button type="button" className="settings-text-link" onClick={() => onNavigate('/exam-countdown')}>Open Exam Countdown <ChevronRight size={14} /></button></div>
            <div><span><Sparkles size={16} /> Daily challenges and achievement alerts</span><strong>Not currently delivered by a notification service</strong></div>
            <div><span><BookOpen size={16} /> Flashcard review reminders</span><strong>Due cards are shown in Flashcards; push alerts are not configured</strong></div>
          </div>
          <div className="settings-form-actions"><PreferenceReset onReset={resetNotificationPreferences} disabled={busyAction === 'notifications-reset' || !sourceState.planner?.available || !sourceState.focus?.available} /></div>
        </SettingsCard>
        <SettingsCard icon={Eye} title="Notification preview" description="A preview only; no notification is sent.">
          <div className="settings-notification-preview"><span className="settings-card-icon"><Bell size={16} /></span><div><strong>StudyMate reminder</strong><small>Your scheduled study reminder will appear here while the app is open.</small></div></div>
        </SettingsCard>
      </>
    )
  }

  function renderStudy() {
    return (
      <SettingsCard icon={BookOpen} title="Study Preferences" description="Study goals and schedule defaults sync with your existing Study Planner. Additional learning choices are stored in your private account metadata.">
        <form className="settings-form" onSubmit={saveStudyPreferences}>
          <div className="settings-form-grid">
            <Field label="Preferred study days" hint="Choose one or more days."><div className="settings-day-picker">{['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map(day => {
              const selected = plannerPreferences.availableDays.includes(day)
              return <button key={day} type="button" aria-pressed={selected} className={selected ? 'is-selected' : ''} onClick={() => setPlannerPreferences({ ...plannerPreferences, availableDays: selected ? plannerPreferences.availableDays.filter(value => value !== day) : [...plannerPreferences.availableDays, day] })}>{day.slice(0, 3)}</button>
            })}</div></Field>
            <Field label="Preferred study subjects" hint="Enter any subjects, separated by commas."><input value={studySubjects} maxLength={1000} onChange={event => setStudySubjects(event.target.value)} placeholder="e.g. Mathematics, History, Python" /></Field>
            <Field label="Preferred study start"><input type="time" value={plannerPreferences.preferredStartTime} onChange={event => setPlannerPreferences({ ...plannerPreferences, preferredStartTime: event.target.value })} /></Field>
            <Field label="Preferred study end"><input type="time" value={plannerPreferences.preferredEndTime} onChange={event => setPlannerPreferences({ ...plannerPreferences, preferredEndTime: event.target.value })} /></Field>
            <Field label="Study availability per day (hours)"><input type="number" min="0.25" max="16" step="0.25" value={plannerPreferences.dailyAvailableHours} onChange={event => setPlannerPreferences({ ...plannerPreferences, dailyAvailableHours: event.target.value })} /></Field>
            <Field label="Daily study goal (minutes)"><input type="number" min="15" max="960" value={plannerPreferences.dailyGoalMinutes} onChange={event => setPlannerPreferences({ ...plannerPreferences, dailyGoalMinutes: event.target.value })} /></Field>
            <Field label="Weekly study goal (hours)"><input type="number" min="1" max="80" step="0.5" value={plannerPreferences.weeklyGoalHours} onChange={event => setPlannerPreferences({ ...plannerPreferences, weeklyGoalHours: event.target.value })} /></Field>
            <Field label="Typical session (minutes)"><input type="number" min="10" max="180" value={plannerPreferences.sessionDurationMinutes} onChange={event => setPlannerPreferences({ ...plannerPreferences, sessionDurationMinutes: event.target.value })} /></Field>
            <Field label="Break after a session (minutes)"><input type="number" min="0" max="60" value={plannerPreferences.breakDurationMinutes} onChange={event => setPlannerPreferences({ ...plannerPreferences, breakDurationMinutes: event.target.value })} /></Field>
            <Field label="Revision frequency"><select value={studyDraft.revisionFrequency} onChange={event => setStudyDraft({ ...studyDraft, revisionFrequency: event.target.value })}><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="biweekly">Every two weeks</option><option value="monthly">Monthly</option></select></Field>
            <Field label="Preferred learning style"><select value={studyDraft.learningStyle} onChange={event => setStudyDraft({ ...studyDraft, learningStyle: event.target.value })}><option value="step-by-step">Step-by-step explanations</option><option value="short">Short explanations</option><option value="detailed">Detailed explanations</option><option value="examples-first">Examples first</option><option value="visual">Visual explanations where supported</option><option value="practice-first">Practice first</option></select></Field>
            <Field label="Default question difficulty"><select value={studyDraft.defaultQuestionDifficulty} onChange={event => setStudyDraft({ ...studyDraft, defaultQuestionDifficulty: event.target.value })}>{['Easy', 'Medium', 'Hard', 'Mixed'].map(value => <option key={value}>{value}</option>)}</select></Field>
            <Field label="Preferred explanation style"><select value={studyDraft.explanationStyle} onChange={event => setStudyDraft({ ...studyDraft, explanationStyle: event.target.value })}><option value="step-by-step">Step-by-step</option><option value="short">Short</option><option value="detailed">Detailed</option><option value="examples-first">Examples first</option><option value="exam-oriented">Exam-oriented</option></select></Field>
          </div>
          {sourceState.planner?.message && <p className="settings-inline-warning">{sourceState.planner.message}</p>}
          <SaveActions busy={busyAction === 'study'} onReset={resetStudyPreferences} />
        </form>
      </SettingsCard>
    )
  }

  function renderFocus() {
    return (
      <SettingsCard icon={Headphones} title="Focus Room Preferences" description={sourceState.focus?.message || 'These values use the existing Focus Room preference table and audio system.'}>
        <form className="settings-form" onSubmit={saveFocusPreferences}>
          <div className="settings-form-grid">
            <Field label="Default focus duration (minutes)"><input type="number" min="1" max="180" value={focusPreferences.focusMinutes} onChange={event => setFocusPreferences({ ...focusPreferences, focusMinutes: event.target.value })} /></Field>
            <Field label="Short break (minutes)"><input type="number" min="1" max="60" value={focusPreferences.shortBreakMinutes} onChange={event => setFocusPreferences({ ...focusPreferences, shortBreakMinutes: event.target.value })} /></Field>
            <Field label="Long break (minutes)"><input type="number" min="1" max="120" value={focusPreferences.longBreakMinutes} onChange={event => setFocusPreferences({ ...focusPreferences, longBreakMinutes: event.target.value })} /></Field>
            <Field label="Sessions before long break"><input type="number" min="1" max="12" value={focusPreferences.sessionsBeforeLongBreak} onChange={event => setFocusPreferences({ ...focusPreferences, sessionsBeforeLongBreak: event.target.value })} /></Field>
            <Field label="Completion sound"><select value={focusPreferences.timerSound} onChange={event => setFocusPreferences({ ...focusPreferences, timerSound: event.target.value })}>{TIMER_SOUNDS.map(sound => <option key={sound.id} value={sound.id}>{sound.label}</option>)}</select></Field>
            <Field label="Ambient sound"><select value={focusPreferences.favoriteAmbient} onChange={event => setFocusPreferences({ ...focusPreferences, favoriteAmbient: event.target.value })}>{AMBIENT_SOUNDS.map(sound => <option key={sound.id} value={sound.id}>{sound.label}</option>)}</select></Field>
            <Field label={`Ambient volume (${focusPreferences.ambientVolume}%)`} className="settings-range-field"><input type="range" min="0" max="100" value={focusPreferences.ambientVolume} onChange={event => setFocusPreferences({ ...focusPreferences, ambientVolume: Number(event.target.value) })} /></Field>
            <Field label="Daily focus goal (minutes)"><input type="number" min="1" max="1440" value={focusPreferences.dailyGoalMinutes} onChange={event => setFocusPreferences({ ...focusPreferences, dailyGoalMinutes: event.target.value })} /></Field>
            <Field label="Weekly focus goal (hours)"><input type="number" min="1" max="168" value={focusPreferences.weeklyGoalHours} onChange={event => setFocusPreferences({ ...focusPreferences, weeklyGoalHours: event.target.value })} /></Field>
            <Field label="Target focus sessions per day"><input type="number" min="1" max="50" value={focusPreferences.targetSessions} onChange={event => setFocusPreferences({ ...focusPreferences, targetSessions: event.target.value })} /></Field>
          </div>
          <div className="settings-preview-sound"><div><strong>Sound preview</strong><small>Uses Focus Room’s existing audio engine.</small></div><div className="settings-inline-actions"><button type="button" className="settings-secondary-button" onClick={previewTimerSound}><Volume2 size={15} /> Preview timer sound</button>{previewingSound ? <button type="button" className="settings-secondary-button" onClick={stopAmbientPreview}><X size={14} /> Stop ambience</button> : <button type="button" className="settings-secondary-button" onClick={previewAmbient}><Volume2 size={15} /> Preview ambient</button>}</div></div>
          <div className="settings-toggle-list">
            <Toggle label="Auto-start breaks" checked={focusPreferences.autoStartBreaks} onChange={value => setFocusPreferences({ ...focusPreferences, autoStartBreaks: value })} />
            <Toggle label="Auto-start focus sessions" checked={focusPreferences.autoStartFocus} onChange={value => setFocusPreferences({ ...focusPreferences, autoStartFocus: value })} />
            <Toggle label="Timer completion sound" checked={focusPreferences.completionSound} onChange={value => setFocusPreferences({ ...focusPreferences, completionSound: value })} />
            <Toggle label="Deep Focus by default" description="Starts Focus Room in its existing Deep Focus interface." checked={focusDeepDefault} onChange={setFocusDeepDefault} />
          </div>
          {sourceState.focus?.message && <p className="settings-inline-warning">{sourceState.focus.message}</p>}
          <SaveActions busy={busyAction === 'focus'} onReset={resetFocusPreferences} />
        </form>
      </SettingsCard>
    )
  }

  function renderAI() {
    return (
      <SettingsCard icon={Sparkles} title="AI Learning Preferences" description="These preferences are saved to your account and passed as validated learning context to AI Studio. Gemini credentials remain server-side.">
        <form className="settings-form" onSubmit={saveAISettings}>
          <div className="settings-form-grid">
            <Field label="Explanation length"><select value={aiDraft.explanationLength} onChange={event => setAiDraft({ ...aiDraft, explanationLength: event.target.value })}><option value="simple">Simple and concise</option><option value="standard">Standard</option><option value="detailed">Detailed</option><option value="exam">Exam-oriented</option></select></Field>
            <Field label="Explanation difficulty"><select value={aiDraft.explanationDifficulty} onChange={event => setAiDraft({ ...aiDraft, explanationDifficulty: event.target.value })}><option value="beginner">Beginner</option><option value="standard">Standard</option><option value="advanced">Advanced</option></select></Field>
            <Field label="Response style"><select value={aiDraft.responseStyle} onChange={event => setAiDraft({ ...aiDraft, responseStyle: event.target.value })}><option value="clear">Clear and simple</option><option value="step-by-step">Step by step</option><option value="examples">Use examples</option><option value="summary">Concise summary</option><option value="exam">Exam preparation</option></select></Field>
            <Field label="Default subject (optional)"><input maxLength={80} value={aiDraft.defaultSubject} onChange={event => setAiDraft({ ...aiDraft, defaultSubject: event.target.value })} placeholder="Any subject or topic" /></Field>
            <Field label="Default grade or learning level"><input maxLength={40} value={aiDraft.defaultGrade} onChange={event => setAiDraft({ ...aiDraft, defaultGrade: event.target.value })} /></Field>
            <Field label="Default board or syllabus"><input maxLength={60} value={aiDraft.defaultBoard} onChange={event => setAiDraft({ ...aiDraft, defaultBoard: event.target.value })} /></Field>
          </div>
          <div className="settings-toggle-list">
            <Toggle label="Include examples by default" checked={aiDraft.includeExamples} onChange={value => setAiDraft({ ...aiDraft, includeExamples: value })} />
            <Toggle label="Show step-by-step solutions" checked={aiDraft.stepByStep} onChange={value => setAiDraft({ ...aiDraft, stepByStep: value })} />
            <Toggle label="Show formulas where appropriate" checked={aiDraft.showFormulas} onChange={value => setAiDraft({ ...aiDraft, showFormulas: value })} />
          </div>
          <SaveActions busy={busyAction === 'ai'} onReset={resetAISettings} />
        </form>
      </SettingsCard>
    )
  }

  function renderPrivacy() {
    return (
      <>
        <SettingsCard icon={ShieldCheck} title="Privacy overview" description="StudyMate uses the authenticated Supabase account and owner-scoped records in its existing features.">
          <div className="settings-security-list">
            <div><Check size={16} /><span><strong>Authenticated account</strong><small>{user?.email || 'Signed-in Supabase account'}</small></span></div>
            <div><Check size={16} /><span><strong>Profile visibility</strong><small>Your profile metadata is not exposed as a public profile in this application.</small></span></div>
            <div><Check size={16} /><span><strong>Credential handling</strong><small>Password changes use Supabase Auth. StudyMate does not store passwords in application tables.</small></span></div>
            <div><Info size={16} /><span><strong>Active session review</strong><small>Supabase does not expose a session list through this app. You can revoke all sessions from Account.</small></span></div>
            <div><Info size={16} /><span><strong>Analytics consent</strong><small>No optional analytics consent control is configured in this application.</small></span></div>
          </div>
        </SettingsCard>
        <SettingsCard icon={LockKeyhole} title="Sensitive actions">
          <div className="settings-action-row"><div><strong>Revoke all sessions</strong><small>Sign out on every device. Supabase requires you to sign in again afterwards.</small></div><button type="button" className="settings-danger-button" onClick={signOutEverywhere}>Sign out all sessions</button></div>
          <div className="settings-action-row"><div><strong>Account deletion</strong><small>Self-service deletion is not configured. Contact support before requesting account removal.</small></div><button type="button" className="settings-secondary-button" onClick={() => setActiveCategory('help')}>Contact support</button></div>
        </SettingsCard>
      </>
    )
  }

  function renderConnected() {
    return (
      <SettingsCard icon={Settings2} title="Connected StudyMate features" description="These are internal StudyMate routes, not external account connections.">
        <div className="settings-feature-list">{availableFeatures.map(item => {
          const Icon = item.icon
          return <button key={item.path} type="button" className="settings-feature-row" onClick={() => onNavigate(item.path)}><span className="settings-feature-icon"><Icon size={17} /></span><span><strong>{item.label}</strong><small>{item.description}</small></span><span className="settings-feature-status">Open feature</span><ChevronRight size={16} /></button>
        })}</div>
      </SettingsCard>
    )
  }

  function renderData() {
    const metricRows = [
      ['Private documents', stats?.documents, FileText],
      ['Study document storage', stats?.storage, Database],
      ['Flashcard decks', stats?.decks, BookOpen],
      ['Saved study plans', stats?.plans, Clock3],
      ['Completed focus sessions', stats?.sessions, Headphones],
    ]
    return (
      <>
        <SettingsCard icon={Database} title="Your StudyMate data" description="Counts come from your own records. Storage includes document sizes recorded in My Documents; it excludes untracked storage objects.">
          {loading ? <div className="settings-loading" role="status">Loading your saved study data…</div> : loadError ? <div className="settings-inline-warning" role="alert">{loadError} <button type="button" className="settings-text-link" onClick={loadSources}>Retry</button></div> : <div className="settings-metrics-grid">{metricRows.map(([label, metric, Icon]) => <article key={label} className="settings-metric"><span className="settings-card-icon"><Icon size={17} /></span><div><small>{label}</small><strong>{metric?.error ? 'Unavailable' : metric?.value ?? '—'}</strong><small>{metric?.error || metric?.source || 'Loading'}</small></div></article>)}</div>}
          <div className="settings-form-actions">
            <button type="button" className="settings-primary-button" onClick={exportData} disabled={busyAction === 'export' || loading}><Download size={15} />{busyAction === 'export' ? 'Preparing export…' : 'Export my data'}</button>
            <button type="button" className="settings-secondary-button" onClick={() => onNavigate('/documents')}><FolderOpen size={15} /> Open My Documents</button>
          </div>
          <p className="settings-footnote">The JSON export includes available StudyMate records and document metadata, not private file contents or authentication credentials. Any unavailable source is identified in the export.</p>
        </SettingsCard>
        <SettingsCard icon={ShieldCheck} title="Data retention">
          <p className="settings-body-copy">Your saved records remain in your StudyMate account until you remove them or request account support. StudyMate does not provide a self-service account deletion flow, so no partial deletion is offered here.</p>
        </SettingsCard>
      </>
    )
  }

  function renderHelp() {
    return (
      <>
        <SettingsCard icon={CircleHelp} title="Frequently asked questions">
          <details className="settings-faq"><summary>How do I change my password?</summary><p>Choose “Send reset link” in Account. Supabase sends a secure link to your account email; follow it to set a new password.</p></details>
          <details className="settings-faq"><summary>Why are some settings unavailable?</summary><p>Some features depend on their Supabase migration or deployed Edge Function. Settings shows the source status and errors instead of claiming those controls are active.</p></details>
          <details className="settings-faq"><summary>Do browser reminders work when StudyMate is closed?</summary><p>No. Browser reminders require StudyMate to remain open. There is no server-side push notification service configured.</p></details>
          <details className="settings-faq"><summary>Where are my uploaded documents?</summary><p>Open My Documents to manage your private uploaded files.</p></details>
        </SettingsCard>
        <SettingsCard icon={Mail} title="Send feedback" description="Feedback is stored only after the Supabase insert succeeds. The form does not create an unverified support ticket.">
          <form className="settings-form" onSubmit={sendFeedback}>
            <div className="settings-form-grid">
              <Field label="Feedback type"><select value={feedbackDraft.category} onChange={event => setFeedbackDraft({ ...feedbackDraft, category: event.target.value })}>{feedbackCategories.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
              <Field label="Subject"><input required minLength={3} maxLength={120} value={feedbackDraft.subject} onChange={event => setFeedbackDraft({ ...feedbackDraft, subject: event.target.value })} /></Field>
              <Field label="Message" className="settings-span-all"><textarea required minLength={10} maxLength={5000} rows={5} value={feedbackDraft.message} onChange={event => setFeedbackDraft({ ...feedbackDraft, message: event.target.value })} /></Field>
            </div>
            <StatusNotice error={feedbackError} success={feedbackSuccess} />
            <div className="settings-form-actions"><button type="submit" className="settings-primary-button" disabled={feedbackBusy}>{feedbackBusy ? 'Submitting…' : 'Submit feedback'}</button></div>
            <p className="settings-footnote">If feedback storage is not installed yet, apply the Settings migration listed in the repository’s Supabase migrations folder.</p>
          </form>
        </SettingsCard>
      </>
    )
  }

  function renderAbout() {
    return (
      <SettingsCard icon={Info} title="About StudyMate">
        <div className="settings-about-brand"><span className="settings-brand-mark"><Sparkles size={23} /></span><div><strong>StudyMate</strong><small>AI-powered learning companion</small></div></div>
        <p className="settings-body-copy">StudyMate helps students organize learning materials, study with AI, practise questions, review flashcards, plan study time and track their learning journey.</p>
        <div className="settings-about-facts"><span><small>Application version</small><strong>{import.meta.env.VITE_APP_VERSION?.trim() || 'Not specified'}</strong></span><span><small>Build channel</small><strong>{import.meta.env.MODE === 'production' ? 'Production' : 'Development'}</strong></span></div>
        <div className="settings-about-links"><button type="button" onClick={() => onNavigate('/terms')}>Terms and conditions <ExternalLink size={14} /></button><button type="button" onClick={() => onNavigate('/privacy')}>Privacy policy <ExternalLink size={14} /></button></div>
        <p className="settings-footnote">© {new Date().getFullYear()} StudyMate. Legal links open the policies included in this application.</p>
      </SettingsCard>
    )
  }

  function renderCategory() {
    switch (activeCategory) {
      case 'profile': return renderProfile()
      case 'account': return renderAccount()
      case 'appearance': return renderAppearance()
      case 'notifications': return renderNotifications()
      case 'study': return renderStudy()
      case 'focus': return renderFocus()
      case 'ai': return renderAI()
      case 'privacy': return renderPrivacy()
      case 'connected': return renderConnected()
      case 'data': return renderData()
      case 'help': return renderHelp()
      case 'about': return renderAbout()
      default: return renderProfile()
    }
  }

  return (
    <section className={`settings-page density-${appearance.density || 'comfortable'}`}>
      <header className="settings-page-heading">
        <div><span className="settings-eyebrow">YOUR STUDYMATE ACCOUNT</span><h1>Settings</h1><p>Personalise your StudyMate experience.</p></div>
        <div className="settings-header-user">
          <span className="settings-small-avatar">{displayedAvatarUrl ? <img src={displayedAvatarUrl} alt="" /> : <UserRound size={17} />}</span>
          <span><strong>{user?.user_metadata?.display_name || user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'Student'}</strong><small>{user?.email}</small></span>
        </div>
      </header>
      <StatusNotice error={actionError} success={actionSuccess} />
      {loading && activeCategory !== 'data' && <p className="settings-source-note" role="status">Loading your saved preferences…</p>}
      {loadError && activeCategory !== 'data' && <p className="settings-source-note is-error" role="alert">{loadError}</p>}
      <div className="settings-layout">
        <aside className="settings-navigation">
          <div className="settings-navigation-title"><Settings2 size={16} /><strong>Settings</strong></div>
          <nav aria-label="Settings categories">{categories.map(({ id, label, icon: Icon }) => <button key={id} type="button" className={activeCategory === id ? 'is-active' : ''} aria-current={activeCategory === id ? 'page' : undefined} onClick={() => { setActiveCategory(id); setActionError(''); setActionSuccess('') }}><Icon size={17} /><span>{label}</span><ChevronRight size={14} /></button>)}</nav>
          <div className="settings-navigation-foot"><span className="settings-privacy-mark"><ShieldCheck size={15} /></span><span><strong>Your account, your settings</strong><small>Personal preferences are saved to your account or this browser as indicated.</small></span></div>
        </aside>
        <main className="settings-content" key={activeCategory}>
          <div className="settings-category-heading"><div><span className="settings-eyebrow">SETTINGS</span><h2>{currentCategory.label}</h2><p>{currentCategory.description}</p></div><label className="settings-mobile-picker"><span>Choose category</span><select value={activeCategory} onChange={event => { setActiveCategory(event.target.value); setActionError(''); setActionSuccess('') }}>{categories.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label></div>
          <div className="settings-category-body">
            {renderCategory()}
          </div>
        </main>
      </div>
    </section>
  )
}
