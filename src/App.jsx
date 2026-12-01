import { useEffect, useState } from 'react'
import {
  Award, Bell, BookOpen, BookX, BrainCircuit, CalendarCheck,
  CalendarDays, Check, ChevronRight, CircleHelp, ClipboardCheck,
  FileText, FolderOpen, Headphones, House,
  Layers, LibraryBig, Moon, Play, Plus, Search, Settings, Shuffle, Sparkles, Sun,
  LogOut, Target, Timer, Trophy, Upload, UserRound, X, Zap,
  ChartNoAxesColumnIncreasing
} from 'lucide-react'
import { useAuth } from './auth/useAuth'
import { ForgotPasswordPage, LandingPage, LegalPage, LoginPage, ResetPasswordPage, SignupPage } from './pages/PublicPages'
import { navigateTo, useCurrentPath } from './routing'
import './index.css'

const navItems = [
  { label: 'Home', path: '/home', icon: House, description: 'Your personal learning dashboard.', shell: 'Your learning dashboard is ready whenever you are.' },
  { label: 'My Documents', path: '/documents', icon: FolderOpen, description: 'Organize your study documents and learning materials.', shell: 'Your documents will appear here once document management is available.' },
  { label: 'My Learning', path: '/learning', icon: BookOpen, description: 'Pick up where you left off and explore your learning path.', shell: 'Your learning path will be available here soon.' },
  { label: 'AI Studio', path: '/ai-studio', icon: Sparkles, description: 'Create a more personal way to study with AI tools.', shell: 'AI Studio is coming soon.' },
  { label: 'Flashcards', path: '/flashcards', icon: Layers, description: 'Review key concepts with focused flashcard sessions.', shell: 'Your flashcard decks will appear here soon.' },
  { label: 'Spin & Study', path: '/spin-study', icon: Shuffle, description: 'A new way to choose what to study next.', shell: 'Spin & Study is coming soon.' },
  { label: 'Question of the Day', path: '/question-of-the-day', icon: CircleHelp, description: 'Challenge yourself with a daily question.', shell: 'Your daily question will be available here soon.' },
  { label: 'Practice Zone', path: '/practice-zone', icon: Target, description: 'Build confidence with focused practice sessions.', shell: 'Practice activities are coming soon.' },
  { label: 'Mistake Book', path: '/mistake-book', icon: BookX, description: 'Keep track of concepts you want to revisit.', shell: 'Your reviewed mistakes will be collected here.' },
  { label: 'Focus Room', path: '/focus-room', icon: Headphones, description: 'Settle in for a calm, distraction-free study session.', shell: 'The Focus Room is coming soon.' },
  { label: 'Study Planner', path: '/study-planner', icon: CalendarCheck, description: 'Plan study sessions and stay on top of your goals.', shell: 'Your study plan will appear here soon.' },
  { label: 'Exam Countdown', path: '/exam-countdown', icon: Timer, description: 'Keep upcoming exams and milestones in view.', shell: 'Add an exam to see your countdown here.' },
  { label: 'Progress', path: '/progress', icon: ChartNoAxesColumnIncreasing, description: 'See your learning progress and study habits over time.', shell: 'Your progress details will be available here soon.' },
  { label: 'Achievements', path: '/achievements', icon: Award, description: 'Celebrate milestones from your learning journey.', shell: 'Your achievements will appear here as you reach milestones.' },
  { label: 'Settings', path: '/settings', icon: Settings, description: 'Manage your StudyMate preferences.', shell: 'More account and study preferences are coming soon.' },
]

const publicPaths = ['/', '/login', '/signup', '/forgot-password', '/reset-password']
const signInPaths = ['/login', '/signup']
const validPaths = [...publicPaths, '/privacy', '/terms', ...navItems.map(item => item.path)]
const getPageForPath = pathname => navItems.find(item => item.path === pathname) ?? navItems[0]
const isProtectedPath = pathname => navItems.some(item => item.path === pathname)

const progressSubjects = [
  { label: 'Maths', value: 90, color: '#1769d2' },
  { label: 'Science', value: 75, color: '#347fe6' },
  { label: 'English', value: 70, color: '#45a8de' },
  { label: 'Social', value: 68, color: '#22c8e8' },
]

const initialTasks = [
  { id: 1, label: 'Revise Algebra formulas', done: true },
  { id: 2, label: 'Complete Science notes', done: false },
  { id: 3, label: 'Practice 10 quiz questions', done: false },
  { id: 4, label: 'Upload PDF – Biology', done: false },
]

function App() {
  const { user, session, loading: authLoading, signOut } = useAuth()
  const activePath = useCurrentPath()
  const [theme, setTheme] = useState(() => {
    const saved = localStorage.getItem('studymate-theme')
    return saved || 'light'
  })
  const [mobileNav, setMobileNav] = useState(false)
  const [logoutError, setLogoutError] = useState('')
  const [tasks, setTasks] = useState(initialTasks)
  const [addingTask, setAddingTask] = useState(false)
  const [newTask, setNewTask] = useState('')

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem('studymate-theme', theme)
  }, [theme])

  useEffect(() => {
    if (authLoading) return
    if (!validPaths.includes(activePath)) {
      navigateTo('/', {}, true)
      return
    }
    if (isProtectedPath(activePath) && !session) {
      navigateTo('/login', { returnTo: activePath }, true)
    } else if (signInPaths.includes(activePath) && session) {
      navigateTo('/home', {}, true)
    }
  }, [activePath, authLoading, session])

  const activePage = getPageForPath(activePath)

  const navigate = (event, path, state = {}) => {
    if (event && (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0)) return
    event?.preventDefault()
    const nextPath = validPaths.includes(path) ? path : '/'
    if (nextPath !== activePath) navigateTo(nextPath, state)
    setMobileNav(false)
  }

  const navigatePublic = (path, state) => navigate(null, path, state)
  const logout = async () => {
    setLogoutError('')
    try {
      await signOut()
      navigate(null, '/')
    } catch (error) {
      setLogoutError(error instanceof Error ? error.message : 'Unable to sign out. Please try again.')
    }
  }

  const completedTasks = tasks.filter(task => task.done).length
  const focusPercent = tasks.length ? Math.round(completedTasks / tasks.length * 100) : 0

  const toggleTask = id => {
    setTasks(current => current.map(task => task.id === id ? { ...task, done: !task.done } : task))
  }

  const addTask = event => {
    event.preventDefault()
    const label = newTask.trim()
    if (!label) return
    setTasks(current => [...current, { id: Date.now(), label, done: false }])
    setNewTask('')
    setAddingTask(false)
  }

  if (authLoading || (isProtectedPath(activePath) && !session) || (signInPaths.includes(activePath) && session)) {
    return <div className="session-loading" role="status"><span className="loading-mark"><BrainCircuit size={25} /></span><span>{authLoading ? 'Restoring your StudyMate session...' : 'Taking you to your StudyMate space...'}</span></div>
  }

  if (activePath === '/') return <LandingPage onNavigate={navigatePublic} />
  if (activePath === '/privacy' || activePath === '/terms') return <LegalPage page={activePath} onNavigate={navigatePublic} />
  if (activePath === '/login') return <LoginPage onNavigate={navigatePublic} />
  if (activePath === '/signup') return <SignupPage onNavigate={navigatePublic} />
  if (activePath === '/forgot-password') return <ForgotPasswordPage onNavigate={navigatePublic} />
  if (activePath === '/reset-password') return <ResetPasswordPage onNavigate={navigatePublic} />

  return (
    <div className="app-shell">
      {mobileNav && <button className="nav-backdrop" aria-label="Close navigation" onClick={() => setMobileNav(false)} />}
      <aside className={`sidebar ${mobileNav ? 'open' : ''}`}>
        <div className="brand">
          <div className="brand-mark"><BrainCircuit size={21} /></div>
          <span>Study<span>Mate</span></span>
          <button className="mobile-close" onClick={() => setMobileNav(false)} aria-label="Close navigation"><X size={18} /></button>
        </div>
        <nav className="nav-list" aria-label="Primary navigation">
          {navItems.map(({ label, path, icon: Icon }) => (
            <a
              key={label}
              href={path}
              className={`nav-item ${activePath === path ? 'active' : ''}`}
              aria-current={activePath === path ? 'page' : undefined}
              onClick={event => navigate(event, path)}
            >
              <Icon size={20} strokeWidth={1.9} />
              <span>{label}</span>
            </a>
          ))}
        </nav>
        <div className="sidebar-footer">
          <button className="sidebar-theme" onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')} aria-label="Toggle theme">
            {theme === 'light' ? <Moon size={18} /> : <Sun size={18} />}<span>{theme === 'light' ? 'Dark mode' : 'Light mode'}</span>
          </button>
          <button className="profile-row" onClick={event => navigate(event, '/settings')} aria-label="Open profile">
            <span className="profile-avatar"><UserRound size={18} /></span>
            <span><strong>{user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'Student'}</strong><small>Student</small></span>
          </button>
          <button className="logout-button" onClick={logout} aria-label="Sign out" title="Sign out"><LogOut size={17} /></button>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <button className="menu-button" onClick={() => setMobileNav(true)} aria-label="Open navigation">☰</button>
          <label className="search-box">
            <Search size={19} />
            <input aria-label="Search" placeholder="Search topics, notes, quizzes or anything..." />
          </label>
          <div className="header-actions">
            <button className="icon-button" aria-label="Notifications"><Bell size={20} /><span className="notification-dot" /></button>
            <button className="icon-button theme-button" onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')} aria-label="Toggle theme">
              {theme === 'light' ? <Moon size={19} /> : <Sun size={19} />}
            </button>
            <button className="header-avatar" onClick={event => navigate(event, '/settings')} aria-label="Open profile">{(user?.user_metadata?.full_name || user?.email || 'V').slice(0, 1).toUpperCase()}</button>
          </div>
        </header>

        {logoutError && <p className="auth-global-error" role="alert">{logoutError}</p>}

        {activePath !== '/home' ? (
          <section className="placeholder-page">
            <div className="page-title"><activePage.icon size={25} /><div><h1>{activePage.label}</h1><p>{activePage.description}</p></div></div>
            <div className="coming-soon-card">
              <span className="coming-soon-icon"><activePage.icon size={26} /></span>
              <h2>{activePage.shell}</h2>
              <p>This page has a working route and shared StudyMate layout. Feature functionality will be added in its dedicated implementation.</p>
              <span className="coming-soon-badge">Coming soon</span>
            </div>
          </section>
        ) : (
          <div className="dashboard">
            <section className="hero">
              <div className="hero-copy">
                <p>{user?.user_metadata?.full_name ? `Welcome back, ${user.user_metadata.full_name}!` : 'Welcome back!'}</p>
                <h1>Let’s make learning smarter!</h1>
                <span>Your AI study companion for better, faster and deeper learning.</span>
              </div>
              <div className="hero-wave" />
              <img className="mascot" src="/studymate-mascot.png" alt="StudyMate AI learning companion" />
            </section>

            <section className="quick-actions" aria-label="Quick actions">
              {[
                { label: 'AI Tutor', icon: BrainCircuit, route: '/ai-studio' },
                { label: 'Notes', icon: FileText, route: '/documents' },
                { label: 'Quiz', icon: CircleHelp, route: '/practice-zone' },
                { label: 'Flashcards', icon: Layers, route: '/flashcards' },
                { label: 'Upload PDF', icon: Upload, route: '/documents' },
              ].map(({ label, icon: Icon, route }) => (
                <button key={label} className={label === 'AI Tutor' ? 'quick-card featured' : 'quick-card'} onClick={event => navigate(event, route)}>
                  <span className="quick-icon"><Icon size={27} strokeWidth={1.8} /></span>
                  <strong>{label}</strong>
                </button>
              ))}
            </section>

            <div className="content-grid">
              <div className="left-column">
                <section className="continue-section">
                  <div className="section-heading">
                    <h2><LibraryBig size={21} /> Continue Learning</h2>
                    <button onClick={event => navigate(event, '/learning')}>View All <ChevronRight size={15} /></button>
                  </div>
                  <div className="learning-grid">
                    {[
                      { title: 'Algebra', chapter: 'Continue - Chapter 3', value: 60, theme: 'algebra', symbol: 'x²' },
                      { title: 'Chemical Reactions', chapter: 'Continue - Chapter 2', value: 75, theme: 'chemistry', symbol: '⚗' },
                      { title: 'The Cell', chapter: 'Continue - Chapter 1', value: 68, theme: 'cell', symbol: '◉' },
                    ].map(card => (
                      <article className={`learning-card ${card.theme}`} key={card.title}>
                        <div className="learning-art"><span>{card.symbol}</span></div>
                        <div className="learning-info">
                          <strong>{card.title}</strong>
                          <small>{card.chapter}</small>
                          <div className="learning-bottom">
                            <div className="progress-track"><span style={{ width: `${card.value}%` }} /></div>
                            <b>{card.value}%</b>
                            <button aria-label={`Continue ${card.title}`}><Play size={13} fill="currentColor" /></button>
                          </div>
                        </div>
                      </article>
                    ))}
                  </div>
                </section>

                <section className="stats-grid">
                  {[
                    { icon: LibraryBig, value: 12, label: 'Topics Learned', color: 'blue' },
                    { icon: ClipboardCheck, value: 5, label: 'Quizzes Completed', color: 'indigo' },
                    { icon: Zap, value: 7, label: 'Day Streak', color: 'orange' },
                    { icon: Trophy, value: 3, label: 'Achievements', color: 'yellow' },
                  ].map(({ icon: Icon, value, label, color }) => (
                    <article className="stat-card" key={label}>
                      <Icon size={25} className={color} />
                      <div><strong>{value}</strong><span>{label}</span></div>
                    </article>
                  ))}
                </section>
              </div>

              <aside className="right-column">
                <section className="progress-card">
                  <h2>Your Progress</h2>
                  <div className="progress-overview">
                    <div className="progress-ring" style={{ '--progress': '76%' }}>
                      <div><strong>76%</strong></div>
                    </div>
                    <div className="weekly"><strong>This Week</strong><span><b>↗ +12%</b></span></div>
                  </div>
                  <div className="subject-progress">
                    {progressSubjects.map(subject => (
                      <div className="subject-row" key={subject.label}>
                        <span>{subject.label}</span>
                        <div className="subject-track"><i style={{ width: `${subject.value}%`, background: subject.color }} /></div>
                        <b>{subject.value}%</b>
                      </div>
                    ))}
                  </div>
                </section>

                <section className="focus-card">
                  <div className="focus-heading">
                    <h2><Trophy size={20} /> Today’s Focus</h2>
                    <button aria-label="Open focus calendar"><CalendarDays size={18} /></button>
                  </div>
                  {tasks.length ? (
                    <div className="task-list">
                      {tasks.map(task => (
                        <div className={`task-row ${task.done ? 'done' : ''}`} key={task.id}>
                          <button className="task-check" onClick={() => toggleTask(task.id)} aria-label={`Mark ${task.label} ${task.done ? 'incomplete' : 'complete'}`}>
                            {task.done && <Check size={13} />}
                          </button>
                          <span>{task.label}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="empty-state"><p>No focus tasks for today.</p></div>
                  )}
                  {addingTask ? (
                    <form className="add-task" onSubmit={addTask}>
                      <input autoFocus value={newTask} onChange={event => setNewTask(event.target.value)} placeholder="Add a focus task" />
                      <button type="submit" aria-label="Save task"><Check size={15} /></button>
                    </form>
                  ) : (
                    <button className="add-task-button" onClick={() => setAddingTask(true)}><Plus size={15} /> Add task</button>
                  )}
                  {tasks.length > 0 && <div className="focus-progress"><span style={{ width: `${focusPercent}%` }} /></div>}
                </section>
              </aside>
            </div>
          </div>
        )}
      </main>
    </div>
  )
}

export default App
