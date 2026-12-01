import { useEffect, useMemo, useState } from 'react'
import {
  Activity, ArrowRight, BookOpen, CheckCircle2, CircleHelp, Clock3, Flame,
  ListChecks, LoaderCircle, RefreshCw, ShieldAlert, Sparkles, Target, Timer,
  TrendingUp,
} from 'lucide-react'
import { loadProgressData, requestProgressInsight } from '../services/progress'
import {
  buildProgressActivitySeries, calculateProgressSnapshot, formatFocusDuration,
  formatFocusHours, getProgressDayLabel, getProgressSubjects,
  hasProgressActivity, PROGRESS_RANGES,
} from '../services/progressAnalytics'

const EMPTY_DATA = {
  focusRoom: { data: { sessions: [], tasks: [] }, synced: false, error: null },
  planner: { data: { tasks: [], plans: [] }, sessions: [], synced: false, error: null },
  mistakes: { data: { items: [], attempts: [] }, error: null },
  spin: { sessions: [], synced: false, error: null },
  questions: { history: [], stats: null, synced: false, error: null },
}

const SOURCE_LABELS = {
  focus: 'Focus Room',
  planner: 'Study Planner',
  spin: 'Spin & Study',
  questions: 'Question of the Day',
  mistakes: 'Mistake Book',
}

function getSourceCount(data, source) {
  if (source === 'focus') return (data.focusRoom?.data?.sessions || []).length
  if (source === 'planner') return (data.planner?.data?.tasks || []).length
  if (source === 'spin') return (data.spin?.sessions || []).length
  if (source === 'questions') return (data.questions?.history || []).filter(entry => entry.attempt || entry.question?.attempt).length
  return (data.mistakes?.data?.items || []).length
}

function sourceError(data, source) {
  if (source === 'focus') return data.focusRoom?.error
  if (source === 'planner') return data.planner?.error
  if (source === 'spin') return data.spin?.error
  if (source === 'questions') return data.questions?.error
  return data.mistakes?.error
}

function formatSourceError(error) {
  return error instanceof Error ? error.message : error?.message || String(error || 'Sync is unavailable.')
}

function MetricCard({ icon: Icon, label, value, detail, tone }) {
  return (
    <article className={`progress-metric progress-tone-${tone}`}>
      <span className="progress-metric-icon"><Icon size={20} aria-hidden="true" /></span>
      <div className="progress-metric-content">
        <span className="progress-metric-label">{label}</span>
        <strong>{value}</strong>
        <small>{detail}</small>
      </div>
    </article>
  )
}

function EmptyPanel({ icon: Icon = Activity, title, text, action, onAction }) {
  return (
    <div className="progress-empty">
      <span><Icon size={22} aria-hidden="true" /></span>
      <strong>{title}</strong>
      <p>{text}</p>
      {action && <button type="button" className="progress-text-button" onClick={onAction}>{action}<ArrowRight size={15} /></button>}
    </div>
  )
}

function ActivityChart({ data, range, subject }) {
  const series = useMemo(() => buildProgressActivitySeries(data, range, subject), [data, range, subject])
  const hasActivity = series.some(bucket => bucket.focusMinutes > 0 || bucket.questions > 0)
  if (!hasActivity) {
    if (data.focusRoom?.error || data.spin?.error) {
      return <EmptyPanel title="Activity partially unavailable" text="At least one activity source could not be loaded, so this chart may not include all of your saved study activity." />
    }
    return <EmptyPanel title="No activity in this period" text="Focus time and answered Spin & Study questions will appear here once they are saved." />
  }

  return (
    <div className="progress-chart-wrap">
      <div className="progress-chart-legend">
        <span><i className="legend-focus" />Focus time</span>
        <span><i className="legend-practice" />Spin &amp; Study answers</span>
      </div>
      <div className="progress-chart" role="img" aria-label="Saved focus minutes and Spin and Study answers by day or month">
        {series.map(bucket => (
          <div className="progress-chart-column" key={bucket.key} title={`${getProgressDayLabel(bucket, range)}: ${Math.round(bucket.focusMinutes)} focus minutes, ${bucket.questions} Spin & Study answers`}>
            <div className="progress-chart-bars">
              <span className="progress-chart-bar chart-focus" style={{ height: `${bucket.focusHeight}%` }} />
              <span className="progress-chart-bar chart-practice" style={{ height: `${bucket.questionHeight}%` }} />
            </div>
            <small>{bucket.showLabel ? getProgressDayLabel(bucket, range) : ''}</small>
          </div>
        ))}
      </div>
      <p className="progress-chart-note">Each series is scaled independently to show its pattern over time.</p>
    </div>
  )
}

function SourceStatus({ data, source }) {
  const count = getSourceCount(data, source)
  const error = sourceError(data, source)
  const status = error ? (count ? 'local' : 'unavailable') : 'connected'
  const statusText = status === 'connected' ? 'Connected' : status === 'local' ? 'Browser data' : 'Unavailable'
  return (
    <div className={`progress-source progress-source-${status}`}>
      <div className="progress-source-top">
        <strong>{SOURCE_LABELS[source]}</strong>
        <span>{statusText}</span>
      </div>
      <small>{error ? formatSourceError(error) : `${count} saved ${count === 1 ? 'record' : 'records'}`}</small>
    </div>
  )
}

export default function ProgressPage({ user, onNavigate }) {
  const [data, setData] = useState(EMPTY_DATA)
  const [range, setRange] = useState('30')
  const [subject, setSubject] = useState('')
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [aiInsight, setAiInsight] = useState('')
  const [aiInsightError, setAiInsightError] = useState('')
  const [aiInsightLoading, setAiInsightLoading] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let active = true
    async function load() {
      setLoading(true)
      setLoadError('')
      setAiInsight('')
      setAiInsightError('')
      try {
        const result = await loadProgressData(user?.id)
        if (active) setData(result)
      } catch (error) {
        if (active) setLoadError(error instanceof Error ? error.message : 'Your progress could not be loaded.')
      } finally {
        if (active) {
          setLoading(false)
        }
      }
    }
    load()
    return () => { active = false }
  }, [user?.id, reloadKey])

  const subjects = useMemo(() => getProgressSubjects(data), [data])
  const snapshot = useMemo(() => calculateProgressSnapshot(data, range, subject), [data, range, subject])
  const hasActivity = hasProgressActivity(snapshot)
  const isFocusUnavailable = snapshot.status.focus === 'unavailable'
  const isPlannerUnavailable = snapshot.status.planner === 'unavailable'
  const isSpinUnavailable = snapshot.status.spin === 'unavailable'
  const isQuestionsUnavailable = snapshot.status.questions === 'unavailable'
  const isMistakesUnavailable = snapshot.status.mistakes === 'unavailable'
  const studyInsight = useMemo(() => {
    if (snapshot.focusSeconds > 0 && snapshot.completedFocusSessions > 0) {
      return `You logged ${formatFocusDuration(snapshot.focusSeconds)} of focus time and completed ${snapshot.completedFocusSessions} focus ${snapshot.completedFocusSessions === 1 ? 'session' : 'sessions'} in this period.`
    }
    if (snapshot.plannedTasks > 0) {
      return snapshot.completedTasks
        ? `You completed ${snapshot.completedTasks} of ${snapshot.plannedTasks} scheduled study tasks in this period.`
        : `${snapshot.plannedTasks} study ${snapshot.plannedTasks === 1 ? 'task is' : 'tasks are'} planned. Try completing one task and checking back here.`
    }
    if (snapshot.attemptedAnswers > 0) {
      return `Your saved practice history includes ${snapshot.attemptedAnswers} answered ${snapshot.attemptedAnswers === 1 ? 'question' : 'questions'}${snapshot.accuracy === null ? '.' : `, with ${snapshot.accuracy}% recorded accuracy.`}`
    }
    return ''
  }, [snapshot])

  function navigateTo(path) {
    if (onNavigate) onNavigate(path)
  }

  async function generateAiInsight() {
    setAiInsight('')
    setAiInsightError('')
    setAiInsightLoading(true)
    try {
      setAiInsight(await requestProgressInsight(snapshot))
    } catch (error) {
      setAiInsightError(error instanceof Error ? error.message : 'AI could not generate a progress insight.')
    } finally {
      setAiInsightLoading(false)
    }
  }

  return (
    <section className="progress-page" aria-labelledby="progress-title">
      <header className="progress-header">
        <div>
          <p className="progress-eyebrow"><TrendingUp size={15} /> YOUR LEARNING JOURNEY</p>
          <h1 id="progress-title">My Progress</h1>
          <p>Understand your study habits with the activity saved to your account.</p>
        </div>
        <button
          type="button"
          className="progress-refresh"
          onClick={() => {
            setReloadKey(value => value + 1)
          }}
          disabled={loading}
        >
          {loading ? <LoaderCircle size={16} className="progress-spin" /> : <RefreshCw size={16} />}
          Refresh
        </button>
      </header>

      <div className="progress-controls">
        <label>
          <span>Time period</span>
          <select value={range} onChange={event => {
            setRange(event.target.value)
            setAiInsight('')
            setAiInsightError('')
          }}>
            {PROGRESS_RANGES.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </label>
        <label>
          <span>Subject</span>
          <select value={subject} onChange={event => {
            setSubject(event.target.value)
            setAiInsight('')
            setAiInsightError('')
          }}>
            <option value="">All subjects</option>
            {subjects.map(value => <option key={value} value={value}>{value}</option>)}
          </select>
        </label>
        <span className="progress-as-of">Updated {new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(new Date(`${snapshot.bounds.end}T12:00:00`))}</span>
      </div>

      {loadError && <p className="progress-alert" role="alert"><ShieldAlert size={18} />{loadError}</p>}

      <div className="progress-metrics">
        <MetricCard
          icon={Clock3}
          label="Focus time"
          value={isFocusUnavailable ? '—' : formatFocusHours(snapshot.focusSeconds)}
          detail={isFocusUnavailable ? 'Focus Room records unavailable' : `${snapshot.focusSessions} logged sessions`}
          tone="blue"
        />
        <MetricCard
          icon={Flame}
          label="Study streak"
          value={isFocusUnavailable || isSpinUnavailable || isQuestionsUnavailable ? '—' : `${snapshot.streak} ${snapshot.streak === 1 ? 'day' : 'days'}`}
          detail={isFocusUnavailable || isSpinUnavailable || isQuestionsUnavailable ? 'Some activity sources are unavailable' : 'Consecutive days with recorded activity'}
          tone="peach"
        />
        <MetricCard
          icon={ListChecks}
          label="Planner tasks"
          value={isPlannerUnavailable ? '—' : `${snapshot.completedTasks} / ${snapshot.plannedTasks}`}
          detail={isPlannerUnavailable ? 'Study Planner records unavailable' : 'Completed in selected period'}
          tone="sage"
        />
        <MetricCard
          icon={Target}
          label="Answer accuracy"
          value={snapshot.accuracy === null ? '—' : `${snapshot.accuracy}%`}
          detail={isSpinUnavailable && isQuestionsUnavailable
            ? 'Practice records unavailable'
            : isSpinUnavailable || isQuestionsUnavailable
              ? 'Some practice records unavailable'
              : snapshot.attemptedAnswers
                ? `${snapshot.correctAnswers} of ${snapshot.attemptedAnswers} saved answers`
                : 'No saved answers in this period'}
          tone="lavender"
        />
      </div>

      <div className="progress-primary-grid">
        <article className="progress-panel progress-activity-panel">
          <div className="progress-panel-heading">
            <div><h2><Activity size={19} /> Study activity</h2><p>Recorded focus sessions and Spin &amp; Study answers</p></div>
          </div>
          {loading ? <div className="progress-panel-loading"><LoaderCircle className="progress-spin" size={22} />Loading activity…</div>
            : <ActivityChart data={data} range={range} subject={subject} />}
        </article>

        <article className="progress-panel progress-insight-panel">
          <div className="progress-panel-heading">
            <div><h2><Sparkles size={19} /> Study insight</h2><p>Based on your saved activity</p></div>
          </div>
          {loading ? <div className="progress-panel-loading"><LoaderCircle className="progress-spin" size={22} />Reviewing activity…</div>
            : aiInsight
              ? <div className="progress-insight"><span><Sparkles size={22} /></span><p>{aiInsight}</p></div>
              : studyInsight
                ? <div className="progress-insight"><span><TrendingUp size={22} /></span><p>{studyInsight}</p></div>
                : <EmptyPanel title="Your next step starts here" text="Complete a focus session, plan a study task, or answer a practice question to see a personal insight." action="Open Focus Room" onAction={() => navigateTo('/focus-room')} />}
          {aiInsightError && <p className="progress-ai-error" role="alert">{aiInsightError}</p>}
          <button type="button" className="progress-link-button" onClick={generateAiInsight} disabled={loading || aiInsightLoading}>
            {aiInsightLoading ? <LoaderCircle size={15} className="progress-spin" /> : <Sparkles size={15} />}
            {aiInsightLoading ? 'Generating insight…' : aiInsight ? 'Regenerate AI insight' : 'Generate AI insight'}
          </button>
          <button type="button" className="progress-link-button" onClick={() => navigateTo('/ai-studio')}>Open AI Studio <ArrowRight size={15} /></button>
        </article>
      </div>

      <div className="progress-secondary-grid">
        <article className="progress-panel">
          <div className="progress-panel-heading">
            <div><h2><BookOpen size={19} /> Subject activity</h2><p>Focus time and answered questions by subject</p></div>
          </div>
          {loading ? <div className="progress-panel-loading"><LoaderCircle className="progress-spin" size={22} />Loading subjects…</div>
            : snapshot.subjects.length
              ? <div className="progress-subject-list">
                {snapshot.subjects.map((item, index) => {
                  const maxFocus = Math.max(1, ...snapshot.subjects.map(subjectItem => subjectItem.focusSeconds))
                  return (
                    <div className="progress-subject-row" key={item.subject}>
                      <div className="progress-subject-name"><strong>{item.subject}</strong><span>{formatFocusDuration(item.focusSeconds)} focus · {item.answered} answers</span></div>
                      <div className="progress-subject-track"><i className={`subject-accent-${index % 5}`} style={{ width: `${Math.max(3, Math.round((item.focusSeconds / maxFocus) * 100))}%` }} /></div>
                    </div>
                  )
                })}
              </div>
              : isFocusUnavailable || isSpinUnavailable
                ? <EmptyPanel title="Subject activity unavailable" text="Focus and practice records could not all be loaded, so subject activity may be incomplete." />
                : <EmptyPanel title="No subject activity yet" text="Subject breakdowns appear when focus sessions or Spin & Study answers are saved." />}
        </article>

        <article className="progress-panel progress-plan-panel">
          <div className="progress-panel-heading">
            <div><h2><CheckCircle2 size={19} /> Study plan completion</h2><p>Tasks scheduled in the selected period</p></div>
          </div>
          {loading ? <div className="progress-panel-loading"><LoaderCircle className="progress-spin" size={22} />Loading plan…</div>
            : isPlannerUnavailable
              ? <EmptyPanel icon={ListChecks} title="Planner data unavailable" text="Study Planner records are not available in Supabase yet. Your dashboard will include them once the planner tables are installed." action="Open Study Planner" onAction={() => navigateTo('/study-planner')} />
              : snapshot.plannedTasks
                ? <div className="progress-plan-summary">
                  <div className="progress-plan-ring" style={{ '--plan-value': `${snapshot.planCompletion}%` }}>
                    <div><strong>{snapshot.planCompletion}%</strong><span>complete</span></div>
                  </div>
                  <div><strong>{snapshot.completedTasks} of {snapshot.plannedTasks} tasks</strong><p>{snapshot.plannedTasks - snapshot.completedTasks} remaining in this period</p></div>
                </div>
                : <EmptyPanel icon={ListChecks} title="No planned tasks in this period" text="Add study tasks in Study Planner to track your completion rate." action="Open Study Planner" onAction={() => navigateTo('/study-planner')} />}
        </article>

        <article className="progress-panel">
          <div className="progress-panel-heading">
            <div><h2><CircleHelp size={19} /> Practice performance</h2><p>Saved answer attempts only</p></div>
          </div>
          {loading ? <div className="progress-panel-loading"><LoaderCircle className="progress-spin" size={22} />Loading answers…</div>
            : isSpinUnavailable && isQuestionsUnavailable
              ? <EmptyPanel icon={Target} title="Practice history unavailable" text="No saved practice records could be loaded. Try again after the study services are available." />
              : snapshot.attemptedAnswers
                ? <div className="progress-performance">
                  <div className="progress-performance-value">{snapshot.accuracy}%<small>accuracy</small></div>
                  <div className="progress-performance-copy"><strong>{snapshot.correctAnswers} correct</strong><span>{snapshot.attemptedAnswers - snapshot.correctAnswers} incorrect or unanswered</span></div>
                  <div className="progress-performance-track"><i style={{ width: `${snapshot.accuracy}%` }} /></div>
                </div>
                : isSpinUnavailable || isQuestionsUnavailable
                  ? <EmptyPanel icon={Target} title="Practice history partially unavailable" text="Some practice records could not be loaded. Try again after the study services are available." />
                  : <EmptyPanel icon={Target} title="No saved answers yet" text="Answer a question in Spin & Study or Question of the Day to see your accuracy." action="Start practising" onAction={() => navigateTo('/spin-study')} />}
          {(isSpinUnavailable || isQuestionsUnavailable) && snapshot.attemptedAnswers > 0
            && <p className="progress-coverage-note">Accuracy is calculated from available saved practice sources; some history may be missing.</p>}
          {snapshot.qotdLimitReached && <p className="progress-coverage-note">Question of the Day date and subject filters use the recent history returned by the secure service; all-time totals are server-calculated.</p>}
        </article>

        <article className="progress-panel">
          <div className="progress-panel-heading">
            <div><h2><ShieldAlert size={19} /> Mistake Book</h2><p>Recorded mistakes first added in this period</p></div>
          </div>
          {loading ? <div className="progress-panel-loading"><LoaderCircle className="progress-spin" size={22} />Loading review data…</div>
            : isMistakesUnavailable
              ? <EmptyPanel icon={ShieldAlert} title="Review records unavailable" text="Mistake Book activity could not be loaded from your account or this browser." action="Open Mistake Book" onAction={() => navigateTo('/mistake-book')} />
              : snapshot.mistakes
                ? <div className="progress-mistake-stats">
                  <div><strong>{snapshot.reviewMistakes}</strong><span>to review</span></div>
                  <div><strong>{snapshot.masteredMistakes}</strong><span>mastered</span></div>
                  <button type="button" className="progress-text-button" onClick={() => navigateTo('/mistake-book')}>Review mistakes <ArrowRight size={15} /></button>
                </div>
                : <EmptyPanel icon={ShieldAlert} title="No mistakes recorded" text="Questions you get wrong in supported activities can be saved to your Mistake Book for review." action="Open Mistake Book" onAction={() => navigateTo('/mistake-book')} />}
        </article>
      </div>

      {snapshot.questionAttempts > 0 && snapshot.qotdLimitReached && (
        <p className="progress-coverage-note progress-wide-note">
          Question of the Day date and subject breakdowns are based on the most recent records returned by the secure service. Spin &amp; Study and Focus Room history are filtered from saved session records.
        </p>
      )}

      <section className="progress-data-section">
        <div className="progress-panel-heading">
          <div><h2><Timer size={19} /> Data sources</h2><p>Only saved account records contribute to these metrics.</p></div>
        </div>
        <div className="progress-source-grid">
          {['focus', 'planner', 'spin', 'questions', 'mistakes'].map(source => <SourceStatus key={source} data={data} source={source} />)}
        </div>
        <p className="progress-data-footnote">
          Practice Zone quiz results, Flashcard reviews, and Exam Countdown activity are not included because those features do not currently expose persistent analytics records.
        </p>
      </section>

      {!loading && !hasActivity && (
        <div className="progress-get-started">
          <div><span><Sparkles size={20} /></span><div><strong>Build your first progress record</strong><p>Start a focus session or plan a small study goal. Your real activity will appear here automatically.</p></div></div>
          <button type="button" onClick={() => navigateTo('/focus-room')}>Start a focus session <ArrowRight size={16} /></button>
        </div>
      )}

      {loading && <div className="progress-loading-overlay" role="status"><LoaderCircle className="progress-spin" size={18} />Loading your saved learning activity…</div>}
    </section>
  )
}
