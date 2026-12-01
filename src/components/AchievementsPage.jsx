import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Award, BadgeCheck, BookCheck, BookOpen, Brain, BrainCircuit, CalendarCheck,
  CalendarDays, Check, ChevronRight, CircleHelp, ClipboardCheck, Crown,
  Flame, Footprints, GraduationCap, Hourglass, Layers, Library, ListChecks,
  Medal, RefreshCw, RotateCcw, Search, Sparkles, Star, Target, Timer,
  TrendingUp, Trophy,
} from 'lucide-react'
import StudyBuddyMascot from './StudyBuddyMascot'
import {
  ACHIEVEMENT_CATEGORIES,
  acknowledgeAchievementNotice,
  loadAchievements,
} from '../services/achievements'
import { getMetricValue } from '../services/achievementMath'
import '../styles/achievements.css'

const iconByName = {
  Award,
  BadgeCheck,
  BookCheck,
  BookOpen,
  Brain,
  BrainCircuit,
  CalendarCheck,
  CalendarDays,
  CircleHelp,
  ClipboardCheck,
  Crown,
  Flame,
  Footprints,
  GraduationCap,
  Hourglass,
  Layers,
  Library,
  ListChecks,
  Medal,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Star,
  Target,
  Timer,
  TrendingUp,
  Trophy,
}

const statusFilters = [
  { id: 'all', label: 'All' },
  { id: 'unlocked', label: 'Unlocked' },
  { id: 'in-progress', label: 'In Progress' },
  { id: 'locked', label: 'Locked' },
]

function formatDate(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' }).format(date)
}

function formatDuration(seconds) {
  if (!seconds) return '—'
  const minutes = Math.floor(seconds / 60)
  const hours = Math.floor(minutes / 60)
  const remainingMinutes = minutes % 60
  if (hours && remainingMinutes) return `${hours}h ${remainingMinutes}m`
  if (hours) return `${hours}h`
  return `${minutes}m`
}

function getBadgeProgress(definition, stats) {
  if (!definition.tracking_available) return null
  if (definition.award) return Math.min(definition.award.progress, definition.requirement_value)
  const metric = getMetricValue(definition.requirement_metric, stats)
  return metric === null ? null : Math.min(metric, definition.requirement_value)
}

function getBadgeStatus(definition, stats) {
  if (definition.award?.unlocked_at) return 'unlocked'
  if (!definition.tracking_available) return 'locked'
  return getBadgeProgress(definition, stats) > 0 ? 'in-progress' : 'locked'
}

function getPendingNotice(data) {
  if (data.profile.level > data.profile.lastSeenLevel) {
    return { type: 'level', level: data.profile.level }
  }
  const nextBadge = data.definitions
    .filter(definition => definition.award?.unlocked_at && !definition.award.seen_at)
    .sort((left, right) => left.award.unlocked_at.localeCompare(right.award.unlocked_at))[0]
  return nextBadge ? { type: 'badge', definition: nextBadge } : null
}

function noticeKey(notice) {
  return notice?.type === 'level' ? `level:${notice.level}` : `badge:${notice?.definition.id}`
}

function LoadingState() {
  return (
    <div className="achievements-page" aria-busy="true">
      <div className="achievements-skeleton hero-skeleton" />
      <div className="achievements-skeleton stats-skeleton" />
      <div className="achievements-skeleton gallery-skeleton" />
    </div>
  )
}

function BadgeCard({ definition, stats, onOpen }) {
  const Icon = iconByName[definition.icon] || Award
  const status = getBadgeStatus(definition, stats)
  const progress = getBadgeProgress(definition, stats)
  const percent = progress === null
    ? 0
    : Math.min(100, Math.round((progress / definition.requirement_value) * 100))

  return (
    <button
      type="button"
      className={`achievement-badge-card is-${status}`}
      onClick={() => onOpen(definition)}
      aria-label={`${definition.name}, ${status === 'unlocked' ? 'unlocked' : definition.requirement_label}`}
    >
      <span className="achievement-badge-art"><Icon size={24} strokeWidth={1.8} /></span>
      <span className="achievement-badge-copy">
        <strong>{definition.name}</strong>
        <span>{definition.description}</span>
      </span>
      <span className="achievement-badge-reward"><Sparkles size={13} /> {definition.reward_xp} XP</span>
      {status === 'unlocked' ? (
        <span className="achievement-badge-status"><Check size={13} /> Unlocked {formatDate(definition.award.unlocked_at)}</span>
      ) : definition.tracking_available ? (
        <span className="achievement-badge-progress">
          <span className="achievement-progress-track"><i style={{ width: `${percent}%` }} /></span>
          <small>{progress} / {definition.requirement_value} · {definition.requirement_label}</small>
        </span>
      ) : (
        <span className="achievement-badge-status is-unavailable">Activity tracking not connected</span>
      )}
    </button>
  )
}

function ChallengeCard({ challenge, onNavigate }) {
  const percent = Math.min(100, Math.round((challenge.progress / challenge.target) * 100))
  const completed = Boolean(challenge.claimed_at)
  const ChallengeIcon = {
    focus_25: Timer,
    planner_task: ListChecks,
    daily_question: CircleHelp,
    flashcard_reviews: Layers,
  }[challenge.activity] || ListChecks
  const deadline = challenge.period_type === 'daily'
    ? 'Resets at local midnight'
    : `Ends ${formatDate(new Date(`${challenge.period_start}T12:00:00Z`).getTime() + 6 * 86_400_000)}`

  return (
    <article className={`achievement-challenge-card ${completed ? 'is-complete' : ''}`}>
      <div className="achievement-challenge-icon">
        <ChallengeIcon size={19} />
      </div>
      <div className="achievement-challenge-content">
        <div className="achievement-challenge-heading">
          <h3>{challenge.title}</h3>
          <span><Sparkles size={13} /> +{challenge.reward_xp} XP</span>
        </div>
        <p>{challenge.description}</p>
        <div className="achievement-challenge-progress">
          <span className="achievement-progress-track"><i style={{ width: `${percent}%` }} /></span>
          <small>{Math.min(challenge.progress, challenge.target)} / {challenge.target}</small>
        </div>
        <small className="achievement-challenge-deadline">{completed ? `Completed ${formatDate(challenge.completed_at)}` : deadline}</small>
      </div>
      {completed ? (
        <span className="achievement-challenge-done" aria-label="Challenge completed"><Check size={17} /></span>
      ) : (
        <button type="button" className="achievement-challenge-action" onClick={() => onNavigate(challenge.activity_path)}>
          Start <ChevronRight size={15} />
        </button>
      )}
    </article>
  )
}

export default function AchievementsPage({ user, onNavigate }) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [selectedBadge, setSelectedBadge] = useState(null)
  const [dismissedNoticeKey, setDismissedNoticeKey] = useState('')
  const [noticeError, setNoticeError] = useState('')
  const userId = user?.id

  const refresh = useCallback(async () => {
    try {
      const next = await loadAchievements(userId)
      setData(next)
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Achievements could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [userId])

  useEffect(() => {
    void Promise.resolve().then(refresh)
  }, [refresh])

  const filteredDefinitions = useMemo(() => {
    if (!data) return []
    return data.definitions.filter(definition => (
      (categoryFilter === 'all' || definition.category === categoryFilter)
      && (statusFilter === 'all' || getBadgeStatus(definition, data.stats) === statusFilter)
    ))
  }, [categoryFilter, data, statusFilter])

  const unlockedCount = data?.definitions.filter(definition => definition.award?.unlocked_at).length || 0
  const trackedCount = data?.definitions.filter(definition => definition.tracking_available).length || 0
  const progress = data?.profile.levelProgress ?? 0
  const pendingNotice = data ? getPendingNotice(data) : null
  const celebration = pendingNotice && noticeKey(pendingNotice) !== dismissedNoticeKey ? pendingNotice : null

  const refreshFromButton = () => {
    setLoading(true)
    setError('')
    void refresh()
  }

  const dismissCelebration = async () => {
    if (!celebration) return
    setNoticeError('')
    try {
      await acknowledgeAchievementNotice(celebration.type === 'badge'
        ? { achievementId: celebration.definition.id }
        : { level: celebration.level })
      if (celebration.type === 'badge') {
        setData(current => ({
          ...current,
          definitions: current.definitions.map(definition => (
            definition.id === celebration.definition.id
              ? { ...definition, award: { ...definition.award, seen_at: new Date().toISOString() } }
              : definition
          )),
        }))
      } else {
        setData(current => ({
          ...current,
          profile: { ...current.profile, lastSeenLevel: celebration.level },
        }))
      }
      setDismissedNoticeKey(noticeKey(celebration))
    } catch (ackError) {
      setNoticeError(ackError instanceof Error ? ackError.message : 'This celebration could not be dismissed.')
    }
  }

  if (loading && !data) return <LoadingState />

  if (error && !data) {
    return (
      <div className="achievements-page">
        <section className="achievements-error-card" role="alert">
          <span><Award size={22} /></span>
          <h1>Achievements are unavailable</h1>
          <p>{error}</p>
          <button type="button" onClick={refreshFromButton}>Try again</button>
        </section>
      </div>
    )
  }

  if (!data) return null

  const categories = data.definitions.reduce((counts, definition) => {
    counts[definition.category] = (counts[definition.category] || 0) + 1
    return counts
  }, {})
  const unlockedBadges = data.definitions.filter(definition => definition.award?.unlocked_at)
  const recentEvents = [...data.events]
    .sort((left, right) => right.occurred_at.localeCompare(left.occurred_at))
    .slice(0, 8)

  return (
    <div className="achievements-page">
      <header className="achievements-page-heading">
        <div>
          <span className="achievements-eyebrow">YOUR PROGRESS, CELEBRATED</span>
          <h1>Achievements</h1>
          <p>Every effort counts. Celebrate every milestone.</p>
        </div>
        <button type="button" className="achievements-refresh" onClick={refreshFromButton} disabled={loading}>
          <RefreshCw size={16} className={loading ? 'is-spinning' : ''} /> Refresh
        </button>
      </header>

      {error && <p className="achievements-inline-error" role="status">{error}</p>}

      <section className="achievement-hero">
        <div className="achievement-hero-copy">
          <span className="achievements-eyebrow">YOUR LEARNING JOURNEY</span>
          <h2>You&apos;re building something great.</h2>
          <p>Your progress comes from completed activities saved to your StudyMate account.</p>
          <div className="achievement-level-row">
            <div className="achievement-level-medallion" aria-label={`Level ${data.profile.level}`}>
              <Award size={28} />
              <strong>{data.profile.level}</strong>
            </div>
            <div className="achievement-level-details">
              <span>Level {data.profile.level}</span>
              <strong>{data.profile.levelTitle}</strong>
              <div className="achievement-level-progress">
                <span className="achievement-progress-track"><i style={{ width: `${progress}%` }} /></span>
                <small>
                  {data.profile.xpForNextLevel === null
                    ? 'Top level reached'
                    : `${data.profile.totalXp.toLocaleString()} / ${data.profile.xpForNextLevel.toLocaleString()} XP`}
                </small>
              </div>
            </div>
          </div>
        </div>
        <div className="achievement-hero-side">
          <div className="achievement-hero-xp"><Sparkles size={17} /><strong>{data.profile.totalXp.toLocaleString()}</strong><span>total XP</span></div>
          <StudyBuddyMascot mood={unlockedBadges.length ? 'happy' : 'encouraging'} />
          <span className="achievement-mascot-note">
            {unlockedBadges.length ? 'Every milestone is worth celebrating.' : 'Your first milestone starts with a study session.'}
          </span>
        </div>
      </section>

      <section className="achievement-stat-grid" aria-label="Achievement summary">
        <article className="achievement-stat-card"><span className="stat-icon is-blue"><Sparkles size={18} /></span><div><strong>{data.profile.totalXp.toLocaleString()}</strong><small>Total XP</small></div></article>
        <article className="achievement-stat-card"><span className="stat-icon is-violet"><Award size={18} /></span><div><strong>{unlockedCount}<small> / {data.definitions.length}</small></strong><small>Badges unlocked</small></div></article>
        <article className="achievement-stat-card"><span className="stat-icon is-green"><BadgeCheck size={18} /></span><div><strong>{unlockedCount}</strong><small>Achievements completed</small></div></article>
        <article className="achievement-stat-card"><span className="stat-icon is-orange"><Flame size={18} /></span><div><strong>{data.stats.currentStreak}</strong><small>Day study streak</small></div></article>
        <article className="achievement-stat-card"><span className="stat-icon is-green"><Timer size={18} /></span><div><strong>{data.stats.focusSessions}</strong><small>Verified focus sessions</small></div></article>
      </section>

      <section className="achievement-section" aria-labelledby="achievement-challenges-title">
        <div className="achievement-section-heading">
          <div><span className="achievements-eyebrow">SMALL WINS ADD UP</span><h2 id="achievement-challenges-title">Today&apos;s Challenges</h2><p>Progress updates from saved focus, planner, Daily Question and flashcard activity.</p></div>
        </div>
        <div className="achievement-challenge-grid">
          {data.challenges.filter(challenge => challenge.period_type === 'daily').map(challenge => (
            <ChallengeCard challenge={challenge} onNavigate={onNavigate} key={challenge.id} />
          ))}
        </div>
      </section>

      <section className="achievement-section" aria-labelledby="achievement-weekly-title">
        <div className="achievement-section-heading">
          <div><span className="achievements-eyebrow">KEEP YOUR MOMENTUM</span><h2 id="achievement-weekly-title">This Week&apos;s Goals</h2><p>Weekly goals use activity records from your current local week.</p></div>
        </div>
        <div className="achievement-challenge-grid">
          {data.challenges.filter(challenge => challenge.period_type === 'weekly').map(challenge => (
            <ChallengeCard challenge={challenge} onNavigate={onNavigate} key={challenge.id} />
          ))}
        </div>
      </section>

      <section className="achievement-section" aria-labelledby="achievement-gallery-title">
        <div className="achievement-section-heading">
          <div><span className="achievements-eyebrow">A COLLECTION OF YOUR EFFORT</span><h2 id="achievement-gallery-title">Badge collection</h2><p>{unlockedCount} unlocked · {trackedCount} currently connected to saved activities</p></div>
          <span className="achievement-gallery-count">{data.definitions.length} badges</span>
        </div>
        <div className="achievement-filter-row" aria-label="Filter badges by status">
          {statusFilters.map(filter => (
            <button type="button" className={statusFilter === filter.id ? 'is-active' : ''} onClick={() => setStatusFilter(filter.id)} key={filter.id}>
              {filter.label}
              {filter.id === 'unlocked' && <span>{unlockedCount}</span>}
            </button>
          ))}
        </div>
        <div className="achievement-category-row" aria-label="Filter badges by category">
          <button type="button" className={categoryFilter === 'all' ? 'is-active' : ''} onClick={() => setCategoryFilter('all')}>All categories</button>
          {ACHIEVEMENT_CATEGORIES.map(category => (
            <button type="button" className={categoryFilter === category.id ? 'is-active' : ''} onClick={() => setCategoryFilter(category.id)} key={category.id}>
              {category.label}<small>{categories[category.id] || 0}</small>
            </button>
          ))}
        </div>
        {filteredDefinitions.length ? (
          <div className="achievement-badge-grid">
            {filteredDefinitions.map(definition => (
              <BadgeCard definition={definition} stats={data.stats} onOpen={setSelectedBadge} key={definition.id} />
            ))}
          </div>
        ) : (
          <div className="achievement-empty-state">
            <span><Award size={23} /></span>
            <strong>No badges match these filters</strong>
            <p>Try a different status or category to browse your collection.</p>
          </div>
        )}
        {unlockedCount === 0 && (
          <p className="achievement-first-badge-note">Your achievement journey starts here. Complete a learning activity to unlock your first badge!</p>
        )}
      </section>

      <section className="achievement-two-column">
        <article className="achievement-panel">
          <div className="achievement-section-heading compact">
            <div><span className="achievements-eyebrow">RECORDS FROM SAVED ACTIVITY</span><h2>My Personal Bests</h2></div>
          </div>
          <div className="achievement-record-list">
            <div><span><Timer size={16} /></span><small>Longest focus session</small><strong>{formatDuration(data.stats.longestFocusSeconds)}</strong></div>
            <div><span><Hourglass size={16} /></span><small>Total focus time</small><strong>{formatDuration(data.stats.totalFocusSeconds)}</strong></div>
            <div><span><Flame size={16} /></span><small>Longest study streak</small><strong>{data.stats.longestStreak} days</strong></div>
            <div><span><ListChecks size={16} /></span><small>Tasks completed this week</small><strong>{data.stats.mostTasksInWeek}</strong></div>
            <div><span><CircleHelp size={16} /></span><small>Daily Questions answered in a day</small><strong>{data.stats.mostQuestionsInDay || '—'}</strong></div>
            <div><span><Target size={16} /></span><small>Daily Question accuracy</small><strong>{data.stats.practiceQuestions ? `${data.stats.practiceAccuracy}%` : '—'}</strong></div>
            <div><span><BookOpen size={16} /></span><small>Flashcards studied in a day</small><strong>{data.stats.mostFlashcardsInDay || '—'}</strong></div>
            <div><span><ClipboardCheck size={16} /></span><small>Best mock test score</small><strong>{data.stats.mockTests ? `${data.stats.bestMockScore.toFixed(1)}%` : '—'}</strong></div>
          </div>
        </article>

        <article className="achievement-panel">
          <div className="achievement-section-heading compact">
            <div><span className="achievements-eyebrow">A LOOK BACK, NOT A LEADERBOARD</span><h2>Your Learning Journey</h2></div>
          </div>
          <p className="achievement-panel-intro">Your own progress, based only on saved account activity.</p>
          {recentEvents.length ? (
            <ol className="achievement-timeline">
              {recentEvents.map(event => (
                <li key={event.id}>
                  <span className={`achievement-timeline-dot is-${event.event_type}`} />
                  <div><strong>{event.title}</strong><small>{formatDate(event.occurred_at)} · {event.activity.replaceAll('_', ' ')}</small></div>
                  {event.xp_earned > 0 && <b>+{event.xp_earned} XP</b>}
                </li>
              ))}
            </ol>
          ) : (
            <div className="achievement-empty-state compact-empty">
              <span><Sparkles size={21} /></span>
              <strong>Your journey starts with your first verified activity</strong>
              <p>Complete a focus session, planner task, Daily Question or flashcard review and it will appear here.</p>
            </div>
          )}
        </article>
      </section>

      <section className="achievement-week-summary">
        <div><span className="achievements-eyebrow">YOUR OWN PROGRESS RANKING</span><h2>One week at a time</h2><p>No public leaderboard is enabled. Compare your saved activity with the previous week instead.</p></div>
        <div className="achievement-week-summary-stats">
          <span><strong>{data.stats.focusThisWeek} / {data.stats.focusLastWeek}</strong><small>focus sessions · this week / last week</small></span>
          <span><strong>{data.stats.tasksThisWeek} / {data.stats.tasksLastWeek}</strong><small>planner tasks · this week / last week</small></span>
        </div>
      </section>

      {selectedBadge && (
        <div className="achievement-modal-backdrop" onMouseDown={event => {
          if (event.target === event.currentTarget) setSelectedBadge(null)
        }}>
          <section className="achievement-detail-modal" role="dialog" aria-modal="true" aria-labelledby="badge-detail-title">
            <button type="button" className="achievement-modal-close" onClick={() => setSelectedBadge(null)} aria-label="Close badge details">×</button>
            {(() => {
              const Icon = iconByName[selectedBadge.icon] || Award
              const status = getBadgeStatus(selectedBadge, data.stats)
              const progress = getBadgeProgress(selectedBadge, data.stats)
              return (
                <>
                  <span className={`achievement-detail-icon is-${status}`}><Icon size={31} /></span>
                  <span className="achievements-eyebrow">{ACHIEVEMENT_CATEGORIES.find(category => category.id === selectedBadge.category)?.label}</span>
                  <h2 id="badge-detail-title">{selectedBadge.name}</h2>
                  <p>{selectedBadge.description}</p>
                  <div className="achievement-detail-condition"><strong>Unlock condition</strong><span>{selectedBadge.requirement_label}</span></div>
                  <div className="achievement-detail-condition"><strong>Reward</strong><span><Sparkles size={14} /> {selectedBadge.reward_xp} XP</span></div>
                  {selectedBadge.award?.unlocked_at
                    ? <p className="achievement-detail-date">Unlocked {formatDate(selectedBadge.award.unlocked_at)}</p>
                    : selectedBadge.tracking_available
                      ? <p className="achievement-detail-date">Progress: {progress} / {selectedBadge.requirement_value}</p>
                      : <p className="achievement-detail-date">This activity source is not available in the current StudyMate build, so this badge cannot unlock yet.</p>}
                </>
              )
            })()}
          </section>
        </div>
      )}

      {celebration && (
        <div className="achievement-modal-backdrop celebration-backdrop">
          <section className="achievement-celebration-modal" role="dialog" aria-modal="true" aria-labelledby="celebration-title">
            <span className="achievement-celebration-sparkle"><Sparkles size={25} /></span>
            {celebration.type === 'level' ? (
              <>
                <span className="achievement-celebration-art"><Award size={42} /></span>
                <span className="achievements-eyebrow">LEVEL UP</span>
                <h2 id="celebration-title">You reached Level {celebration.level}!</h2>
                <p>{data.profile.levelTitle} · {data.profile.totalXp.toLocaleString()} XP earned through your completed activities.</p>
              </>
            ) : (
              <>
                <span className="achievement-celebration-art">
                  {(() => {
                    const Icon = iconByName[celebration.definition.icon] || Award
                    return <Icon size={42} />
                  })()}
                </span>
                <span className="achievements-eyebrow">NEW BADGE UNLOCKED</span>
                <h2 id="celebration-title">{celebration.definition.name}</h2>
                <p>{celebration.definition.description}</p>
                <strong className="achievement-celebration-reward">+{celebration.definition.reward_xp} XP</strong>
              </>
            )}
            {noticeError && <p className="achievement-inline-error" role="alert">{noticeError}</p>}
            <button type="button" className="achievement-primary-button" onClick={() => void dismissCelebration()}>Continue</button>
          </section>
        </div>
      )}

      <span className="visually-hidden" aria-live="polite">
        {data.profile.levelTitle}, level {data.profile.level}, {data.profile.totalXp} XP, {unlockedCount} badges unlocked.
      </span>
    </div>
  )
}
