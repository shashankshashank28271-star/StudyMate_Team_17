import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight, BookOpen, Check, CircleHelp, FileText, Layers,
  Plus, Sparkles, Target, Trash2, Upload, CalendarDays,
} from 'lucide-react'
import StudyBuddyMascot from './StudyBuddyMascot'

const quickActions = [
  { title: 'Ask AI', description: 'Get help with a topic', icon: Sparkles, path: '/ai-studio' },
  { title: 'Upload Notes', description: 'Open your documents', icon: Upload, path: '/documents' },
  { title: 'Create Flashcards', description: 'Review key concepts', icon: Layers, path: '/flashcards' },
  { title: 'Start Practice', description: 'Open practice activities', icon: CircleHelp, path: '/practice-zone' },
  { title: 'Plan My Day', description: 'Open your study planner', icon: CalendarDays, path: '/study-planner' },
]

function getLocalDateKey(date = new Date()) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

const DASHBOARD_DATE = new Date()
const DASHBOARD_DATE_KEY = getLocalDateKey(DASHBOARD_DATE)
const DASHBOARD_DATE_LABEL = DASHBOARD_DATE.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })

function parseTasks(value) {
  if (!value) return []
  const parsed = JSON.parse(value)
  if (!Array.isArray(parsed)) throw new Error('Invalid focus task data.')
  return parsed.filter(task => (
    task
    && typeof task.id === 'string'
    && typeof task.title === 'string'
    && typeof task.done === 'boolean'
  ))
}

function loadFocusSnapshot(storageKey) {
  try {
    return {
      tasks: parseTasks(window.localStorage.getItem(storageKey)),
      error: '',
    }
  } catch (error) {
    return {
      tasks: [],
      error: error instanceof Error
        ? `Unable to load saved focus tasks: ${error.message}`
        : 'Unable to load saved focus tasks.',
    }
  }
}

function EmptyState({ icon: Icon, title, description, action, onAction }) {
  return (
    <div className="home-empty-state">
      <span className="home-empty-icon"><Icon size={20} /></span>
      <strong>{title}</strong>
      <p>{description}</p>
      {action && <button className="home-text-action" onClick={onAction}>{action}<ArrowRight size={15} /></button>}
    </div>
  )
}

function TodayFocus({ snapshot, updateTasks, onTaskCompleted }) {
  const [taskTitle, setTaskTitle] = useState('')
  const tasks = snapshot.tasks
  const completed = tasks.filter(task => task.done).length
  const percent = tasks.length ? Math.round((completed / tasks.length) * 100) : 0

  const addTask = event => {
    event.preventDefault()
    const title = taskTitle.trim()
    if (!title) return
    updateTasks(current => [...current, { id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, title, done: false }])
    setTaskTitle('')
  }

  return (
    <section className="home-panel focus-panel">
      <header className="home-panel-heading">
        <div>
          <span className="home-eyebrow">A LITTLE PROGRESS ADDS UP</span>
          <h2><Target size={19} /> Today&apos;s Focus</h2>
        </div>
        <span className="focus-date">{DASHBOARD_DATE_LABEL}</span>
      </header>
      <p className="local-storage-note">Stored on this device only; checklist sync is not available yet.</p>
      {snapshot.error && <p className="home-inline-warning" role="status">{snapshot.error}</p>}

      {tasks.length ? (
        <div className="focus-task-list">
          {tasks.map(task => (
            <div className={`focus-task ${task.done ? 'is-done' : ''}`} key={task.id}>
              <button
                type="button"
                className="focus-task-check"
                aria-label={`${task.done ? 'Mark incomplete' : 'Mark complete'}: ${task.title}`}
                aria-pressed={task.done}
                onClick={() => {
                  const nextTasks = tasks.map(item => item.id === task.id ? { ...item, done: !item.done } : item)
                  updateTasks(() => nextTasks)
                  if (!task.done) onTaskCompleted(nextTasks)
                }}
              >
                {task.done && <Check size={14} />}
              </button>
              <span>{task.title}</span>
              <button
                type="button"
                className="focus-task-remove"
                aria-label={`Remove task: ${task.title}`}
                onClick={() => updateTasks(current => current.filter(item => item.id !== task.id))}
              >
                <Trash2 size={15} />
              </button>
            </div>
          ))}
          <div className="focus-completion">
            <span>{completed} of {tasks.length} complete</span>
            <div className="home-progress-track" role="progressbar" aria-label="Today's task completion" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
              <span style={{ width: `${percent}%` }} />
            </div>
          </div>
        </div>
      ) : (
        <EmptyState
          icon={Check}
          title="Start with one small task"
          description="Add a focus task for today. It will be saved in this browser."
        />
      )}

      <form className="focus-add-form" onSubmit={addTask}>
        <label className="visually-hidden" htmlFor="focus-task-input">Add a task for today</label>
        <input
          id="focus-task-input"
          value={taskTitle}
          onChange={event => setTaskTitle(event.target.value)}
          placeholder="Add a task for today"
          maxLength={120}
        />
        <button type="submit" disabled={!taskTitle.trim()} aria-label="Add focus task">
          <Plus size={17} /> Add task
        </button>
      </form>
    </section>
  )
}

export default function HomeDashboard({ user, onNavigate }) {
  const studentName = user?.user_metadata?.display_name?.trim()
    || user?.user_metadata?.full_name?.trim()
    || user?.user_metadata?.name?.trim()
    || user?.email?.split('@')[0]
  const firstName = studentName?.split(/\s+/)[0]
  const focusStorageKey = `studymate-focus-${user?.id || 'anonymous'}-${DASHBOARD_DATE_KEY}`
  const [focusSnapshot, setFocusSnapshot] = useState(() => loadFocusSnapshot(focusStorageKey))
  const focusSnapshotRef = useRef(focusSnapshot)
  const mascotReactionTimer = useRef(null)
  const [mascotMood, setMascotMood] = useState('welcome')
  const focusCompleted = focusSnapshot.tasks.filter(task => task.done).length

  useEffect(() => {
    mascotReactionTimer.current = window.setTimeout(() => setMascotMood('encouraging'), 2800)
    return () => window.clearTimeout(mascotReactionTimer.current)
  }, [])

  const reactToTaskCompletion = tasks => {
    window.clearTimeout(mascotReactionTimer.current)
    const completed = tasks.filter(task => task.done).length
    const milestone = tasks.length > 0 && completed === tasks.length
    setMascotMood(milestone ? 'celebrate' : 'happy')
    mascotReactionTimer.current = window.setTimeout(() => setMascotMood('encouraging'), 3200)
  }

  const updateFocusTasks = update => {
    const tasks = update(focusSnapshotRef.current.tasks)
    let nextSnapshot = { tasks, error: '' }
    try {
      window.localStorage.setItem(focusStorageKey, JSON.stringify(tasks))
    } catch {
      nextSnapshot = { tasks, error: 'Your browser could not save this list. Changes may not remain after refresh.' }
    }
    focusSnapshotRef.current = nextSnapshot
    setFocusSnapshot(nextSnapshot)
  }

  return (
    <div className="home-dashboard">
      <section className="welcome-panel">
        <div className="welcome-copy">
          <span className="home-eyebrow"><Sparkles size={14} /> YOUR STUDY SPACE</span>
          <h1>{firstName ? `Welcome back, ${firstName}!` : 'Welcome to StudyMate!'}</h1>
          <p>Ready to make today a productive learning day?</p>
          <span className="welcome-activity">Your account is ready. Study activity and progress will appear once learning data is connected.</span>
        </div>
        <div className="welcome-decoration" aria-hidden="true"><span /><i /><b /></div>
        <StudyBuddyMascot mood={mascotMood} />
      </section>

      <section className="quick-action-section" aria-labelledby="quick-actions-title">
        <div className="home-section-title">
          <div><span className="home-eyebrow">MAKE YOUR NEXT MOVE</span><h2 id="quick-actions-title">Quick actions</h2></div>
        </div>
        <div className="quick-action-grid">
          {quickActions.map(({ title, description, icon: Icon, path }) => (
            <button type="button" className="quick-action-card" key={path} onClick={() => onNavigate(path)}>
              <span className="quick-action-icon"><Icon size={21} /></span>
              <span className="quick-action-copy"><strong>{title}</strong><small>{description}</small></span>
              <ArrowRight className="quick-action-arrow" size={16} />
            </button>
          ))}
        </div>
      </section>

      <div className="home-content-grid">
        <div className="home-main-column">
          <section className="home-panel progress-panel">
            <header className="home-panel-heading">
              <div><span className="home-eyebrow">YOUR LEARNING JOURNEY</span><h2>My Learning Progress</h2></div>
              <button type="button" className="home-text-action" onClick={() => onNavigate('/progress')}>View progress <ArrowRight size={15} /></button>
            </header>
            <div className="progress-summary">
              <div className="progress-donut" role="img" aria-label="Overall learning progress unavailable">
                <span>—<small>no data</small></span>
              </div>
              <div className="progress-detail-grid">
                <div><span>Total study time</span><strong>Not available</strong></div>
                <div><span>Study streak</span><strong>Not available</strong></div>
                <div><span>Completed lessons</span><strong>Not available</strong></div>
              </div>
            </div>
            <EmptyState
              icon={BookOpen}
              title="Your progress starts with your first lesson"
              description="There are no learning records in your account yet."
              action="Explore My Learning"
              onAction={() => onNavigate('/learning')}
            />
          </section>

          <section className="home-panel continue-panel">
            <header className="home-panel-heading">
              <div><span className="home-eyebrow">PICK UP WHERE YOU LEFT OFF</span><h2>Continue Learning</h2></div>
              <button type="button" className="home-text-action" onClick={() => onNavigate('/learning')}>My Learning <ArrowRight size={15} /></button>
            </header>
            <EmptyState
              icon={Layers}
              title="Nothing to continue just yet"
              description="Your recent and unfinished learning materials will show up here when they are available."
              action="Open My Learning"
              onAction={() => onNavigate('/learning')}
            />
          </section>

          <TodayFocus snapshot={focusSnapshot} updateTasks={updateFocusTasks} onTaskCompleted={reactToTaskCompletion} />
        </div>

        <aside className="home-side-column">
          <section className="home-panel statistics-panel">
            <header className="home-panel-heading">
              <div><span className="home-eyebrow">A CLEAR PICTURE</span><h2>Study snapshot</h2></div>
            </header>
            <div className="statistics-list">
              <article className="dashboard-stat">
                <span className="dashboard-stat-icon"><Target size={18} /></span>
                <div><strong>—</strong><span>Total Study Hours</span><small>No study-time records yet</small></div>
              </article>
              <article className="dashboard-stat">
                <span className="dashboard-stat-icon"><Sparkles size={18} /></span>
                <div><strong>—</strong><span>Current Study Streak</span><small>No activity data yet</small></div>
              </article>
              <article className="dashboard-stat">
                <span className="dashboard-stat-icon"><Check size={18} /></span>
                <div><strong>{focusCompleted}</strong><span>Tasks Completed</span><small>Today, on this device</small></div>
              </article>
              <article className="dashboard-stat">
                <span className="dashboard-stat-icon"><BookOpen size={18} /></span>
                <div><strong>—</strong><span>Learning Progress</span><small>No learning records yet</small></div>
              </article>
            </div>
          </section>

          <section className="home-panel subject-panel">
            <header className="home-panel-heading">
              <div><span className="home-eyebrow">SUBJECT BREAKDOWN</span><h2>Subject progress</h2></div>
            </header>
            <EmptyState
              icon={FileText}
              title="No subjects yet"
              description="Subject progress will appear once learning data is connected."
            />
          </section>

        </aside>
      </div>
      <p className="dashboard-data-note">Learning records, study time, and notifications have no Supabase data source in this workspace yet. Connect those tables to populate this dashboard.</p>
    </div>
  )
}
