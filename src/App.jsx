import { lazy, Suspense, useEffect, useState } from 'react'
import {
  Award, BookOpen, BookX, BrainCircuit, CalendarCheck, ChartNoAxesColumnIncreasing,
  CircleHelp, FolderOpen, Headphones, House, Layers, LogOut, Moon,
  Settings, Shuffle, Sparkles, Sun, Target, Timer, UserRound, X,
} from 'lucide-react'
import { useAuth } from './auth/useAuth'
import DashboardHeader from './components/DashboardHeader'
import { getProfileImageUrl } from './services/settings'
import { ForgotPasswordPage, LandingPage, LegalPage, LoginPage, ResetPasswordPage, SignupPage } from './pages/PublicPages'
import { navigateTo, useCurrentPath } from './routing'
import './index.css'
import './styles/dashboard.css'
import './styles/documents.css'
import './styles/learning.css'
import './styles/ai-studio.css'
import './styles/spin-study.css'
import './styles/question-of-day.css'
import './styles/practice-zone.css'
import './styles/focus-room.css'
import './styles/study-planner.css'
import './styles/mistake-book.css'
import './styles/progress.css'
import './styles/flashcards.css'
import './styles/exam-countdown.css'
import './styles/settings.css'

const HomeDashboard = lazy(() => import('./components/HomeDashboard'))
const DocumentsPage = lazy(() => import('./components/DocumentsPage'))
const LearningPage = lazy(() => import('./components/LearningPage'))
const AIStudioPage = lazy(() => import('./components/AIStudioPage'))
const SpinStudyPage = lazy(() => import('./components/SpinStudyPage'))
const QuestionOfDayPage = lazy(() => import('./components/QuestionOfDayPage'))
const PracticeZonePage = lazy(() => import('./components/PracticeZonePage'))
const FocusRoomPage = lazy(() => import('./components/FocusRoomPage'))
const StudyPlannerPage = lazy(() => import('./components/StudyPlannerPage'))
const MistakeBookPage = lazy(() => import('./components/MistakeBookPage'))
const ProgressPage = lazy(() => import('./components/ProgressPage'))
const FlashcardsPage = lazy(() => import('./components/FlashcardsPage'))
const AchievementsPage = lazy(() => import('./components/AchievementsPage'))
const ExamCountdownPage = lazy(() => import('./components/ExamCountdownPage'))
const SettingsPage = lazy(() => import('./components/SettingsPage'))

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

function App() {
  const { user, session, loading: authLoading, signOut } = useAuth()
  const activePath = useCurrentPath()
  const [themeMode, setThemeMode] = useState(() => {
    const saved = localStorage.getItem('studymate-theme')
    return ['light', 'dark', 'system'].includes(saved) ? saved : 'light'
  })
  const [systemTheme, setSystemTheme] = useState(() => window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
  const [appearance, setAppearance] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('studymate-appearance') || '{}')
      return {
        density: saved.density === 'compact' ? 'compact' : 'comfortable',
        reducedMotion: Boolean(saved.reducedMotion),
        largerText: Boolean(saved.largerText),
      }
    } catch {
      return { density: 'comfortable', reducedMotion: false, largerText: false }
    }
  })
  const [mobileNav, setMobileNav] = useState(false)
  const [logoutError, setLogoutError] = useState('')
  const [avatarUrl, setAvatarUrl] = useState('')
  const theme = themeMode === 'system' ? systemTheme : themeMode

  const toggleTheme = () => setThemeMode(current => (current === 'dark' ? 'light' : 'dark'))

  useEffect(() => {
    const media = window.matchMedia?.('(prefers-color-scheme: dark)')
    if (!media) return undefined
    const updateTheme = event => setSystemTheme(event.matches ? 'dark' : 'light')
    updateTheme(media)
    if (media.addEventListener) media.addEventListener('change', updateTheme)
    else media.addListener(updateTheme)
    return () => {
      if (media.removeEventListener) media.removeEventListener('change', updateTheme)
      else media.removeListener(updateTheme)
    }
  }, [])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    document.documentElement.dataset.layoutDensity = appearance.density
    document.documentElement.dataset.reducedMotion = String(appearance.reducedMotion)
    document.documentElement.dataset.largerText = String(appearance.largerText)
    localStorage.setItem('studymate-theme', themeMode)
    localStorage.setItem('studymate-appearance', JSON.stringify(appearance))
  }, [appearance, theme, themeMode])

  useEffect(() => {
    let active = true
    let refreshTimer
    const storagePath = user?.user_metadata?.studymate_avatar_path
    setAvatarUrl('')
    if (!storagePath) return () => { active = false }
    const loadAvatar = async () => {
      try {
        const signedUrl = await getProfileImageUrl(storagePath)
        if (active) setAvatarUrl(signedUrl)
      } catch {
        if (active) setAvatarUrl('')
      }
    }
    loadAvatar()
    refreshTimer = window.setInterval(loadAvatar, 50 * 60 * 1000)
    return () => {
      active = false
      window.clearInterval(refreshTimer)
    }
  }, [user?.id, user?.user_metadata?.studymate_avatar_path])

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

  if (authLoading || (isProtectedPath(activePath) && !session) || (signInPaths.includes(activePath) && session)) {
    return <div className="session-loading" role="status"><span className="loading-mark"><BrainCircuit size={25} /></span><span>{authLoading ? 'Restoring your StudyMate session...' : 'Taking you to your StudyMate space...'}</span></div>
  }

  if (activePath === '/') return <LandingPage onNavigate={navigatePublic} theme={theme} onToggleTheme={toggleTheme} />
  if (activePath === '/privacy' || activePath === '/terms') return <LegalPage page={activePath} onNavigate={navigatePublic} />
  if (activePath === '/login') return <LoginPage onNavigate={navigatePublic} theme={theme} onToggleTheme={toggleTheme} />
  if (activePath === '/signup') return <SignupPage onNavigate={navigatePublic} theme={theme} onToggleTheme={toggleTheme} />
  if (activePath === '/forgot-password') return <ForgotPasswordPage onNavigate={navigatePublic} theme={theme} onToggleTheme={toggleTheme} />
  if (activePath === '/reset-password') return <ResetPasswordPage onNavigate={navigatePublic} theme={theme} onToggleTheme={toggleTheme} />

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
          <button className="sidebar-theme" onClick={toggleTheme} aria-label="Toggle theme">
            {theme === 'light' ? <Moon size={18} /> : <Sun size={18} />}<span>{theme === 'light' ? 'Dark mode' : 'Light mode'}</span>
          </button>
          <button className="profile-row" onClick={event => navigate(event, '/settings')} aria-label="Open profile">
            <span className="profile-avatar">{avatarUrl ? <img src={avatarUrl} alt="" /> : <UserRound size={18} />}</span>
            <span><strong>{user?.user_metadata?.display_name || user?.user_metadata?.full_name || user?.user_metadata?.name || user?.email?.split('@')[0] || 'StudyMate student'}</strong><small>Student</small></span>
          </button>
          <button className="logout-button" onClick={logout} aria-label="Sign out" title="Sign out"><LogOut size={17} /></button>
        </div>
      </aside>

      <main className="main-area">
        <DashboardHeader
          user={user}
          avatarUrl={avatarUrl}
          navItems={navItems}
          onNavigate={navigatePublic}
          onSignOut={logout}
          onOpenNavigation={() => setMobileNav(true)}
          navigationOpen={mobileNav}
        />

        {logoutError && <p className="auth-global-error" role="alert">{logoutError}</p>}

        {activePath === '/settings' ? (
          <Suspense fallback={<div className="settings-loading" role="status">Loading your settings…</div>}>
            <SettingsPage
              key={user?.id || 'anonymous'}
              user={user}
              navItems={navItems}
              onNavigate={navigatePublic}
              themeMode={themeMode}
              onThemeModeChange={setThemeMode}
              appearance={appearance}
              onAppearanceChange={next => setAppearance(current => ({ ...current, ...next }))}
            />
          </Suspense>
        ) : activePath === '/documents' ? (
          <Suspense fallback={<div className="documents-loading" role="status">Loading your document library...</div>}>
            <DocumentsPage user={user} />
          </Suspense>
        ) : activePath === '/flashcards' ? (
          <Suspense fallback={<div className="fc-loading" role="status">Loading your flashcards...</div>}>
            <FlashcardsPage key={user?.id || 'anonymous'} user={user} />
          </Suspense>
        ) : activePath === '/learning' ? (
          <Suspense fallback={(
            <div className="learning-loading" role="status">
              <span className="visually-hidden">Loading your learning space...</span>
              <div className="learning-skeleton" aria-hidden="true">
                <i className="learning-skeleton-heading" />
                <div className="learning-skeleton-metrics">{Array.from({ length: 4 }, (_, index) => <i key={index} />)}</div>
                <i className="learning-skeleton-panel" />
                <i className="learning-skeleton-panel learning-skeleton-large" />
              </div>
            </div>
          )}>
            <LearningPage />
          </Suspense>
        ) : activePath === '/ai-studio' ? (
          <Suspense fallback={<div className="ai-studio-loading" role="status">Loading AI Studio...</div>}>
            <AIStudioPage user={user} />
          </Suspense>
        ) : activePath === '/spin-study' ? (
          <Suspense fallback={<div className="spin-study-loading" role="status">Loading Spin &amp; Study...</div>}>
            <SpinStudyPage user={user} />
          </Suspense>
        ) : activePath === '/question-of-the-day' ? (
          <Suspense fallback={<div className="qotd-loading" role="status">Loading Question of the Day...</div>}>
            <QuestionOfDayPage user={user} />
          </Suspense>
        ) : activePath === '/practice-zone' ? (
          <Suspense fallback={<div className="practice-zone-loading" role="status">Loading Practice Zone...</div>}>
            <PracticeZonePage user={user} />
          </Suspense>
        ) : activePath === '/focus-room' ? (
          <Suspense fallback={<div className="focus-room-loading" role="status">Loading Focus Room...</div>}>
            <FocusRoomPage key={user?.id || 'anonymous'} user={user} />
          </Suspense>
        ) : activePath === '/study-planner' ? (
          <Suspense fallback={<div className="sp-loading" role="status">Loading your Study Planner...</div>}>
            <StudyPlannerPage key={user?.id || 'anonymous'} user={user} />
          </Suspense>
        ) : activePath === '/exam-countdown' ? (
          <Suspense fallback={<div className="ec-loading" role="status">Loading your Exam Countdown...</div>}>
            <ExamCountdownPage key={user?.id || 'anonymous'} user={user} onNavigate={navigatePublic} />
          </Suspense>
        ) : activePath === '/mistake-book' ? (
          <Suspense fallback={<div className="mb-loading" role="status">Loading your Mistake Book...</div>}>
            <MistakeBookPage key={user?.id || 'anonymous'} user={user} />
          </Suspense>
        ) : activePath === '/progress' ? (
          <Suspense fallback={<div className="progress-loading-overlay" role="status">Loading your learning progress...</div>}>
            <ProgressPage key={user?.id || 'anonymous'} user={user} onNavigate={navigatePublic} />
          </Suspense>
        ) : activePath === '/achievements' ? (
          <Suspense fallback={<div className="dashboard-loading" role="status">Loading your achievements...</div>}>
            <AchievementsPage key={user?.id} user={user} onNavigate={navigatePublic} />
          </Suspense>
        ) : activePath !== '/home' ? (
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
          <Suspense fallback={(
            <div className="dashboard-loading" role="status">
              <span className="visually-hidden">Loading your dashboard...</span>
              <div className="dashboard-skeleton" aria-hidden="true">
                <div className="dashboard-skeleton-hero"><i /><i /><i /></div>
                <div className="dashboard-skeleton-actions">{Array.from({ length: 5 }, (_, index) => <i key={index} />)}</div>
                <div className="dashboard-skeleton-content"><i /><i /></div>
              </div>
            </div>
          )}>
            <HomeDashboard key={user?.id} user={user} onNavigate={navigatePublic} />
          </Suspense>
        )}
      </main>
    </div>
  )
}

export default App
