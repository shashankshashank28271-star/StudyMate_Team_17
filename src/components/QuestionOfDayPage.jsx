import { useEffect, useMemo, useState } from 'react'
import {
  Activity, Award, BookOpen, Check, ChevronDown, ChevronRight, CircleHelp,
  Flame, Lightbulb, LoaderCircle, RefreshCw, Sparkles, Target, Trophy,
} from 'lucide-react'
import { supabase } from '../auth/supabase'
import {
  buildCompletionCalendar, DAILY_QUESTION_DIFFICULTIES, DAILY_QUESTION_SUBJECTS,
  formatDailyDate, getDailyPoints, getDateKeyForTimeZone, getLocalDateKey,
  getLocalQuestionProgress, readCachedDailyQuestion, saveCachedDailyQuestion,
  saveLocalQuestionAttempts, validateDailyQuestion,
} from '../services/questionOfDay'
import { createMistakeBookId, recordMistakeBookEvent } from '../services/mistakeBook'

async function getFunctionError(error, data, fallback) {
  if (typeof data?.error === 'string') return data.error
  if (error?.context && typeof error.context.clone === 'function') {
    try {
      const body = await error.context.clone().json()
      if (typeof body?.error === 'string') return body.error
    } catch (parseError) {
      if (!(parseError instanceof SyntaxError)) return fallback
    }
  }
  return typeof error?.message === 'string' && error.message ? error.message : fallback
}

async function invokeQuestionAction(action, body) {
  if (!supabase) throw new Error('Supabase is not configured for Question of the Day.')
  const { data, error } = await supabase.functions.invoke('ai-chat', { body: { action, ...body } })
  if (error) {
    const message = await getFunctionError(error, data, 'The secure daily question service is unavailable.')
    throw new Error(message)
  }
  if (data?.error) throw new Error(data.error)
  return data
}

function getUserTimeZone(user) {
  return user?.user_metadata?.timezone
    || user?.user_metadata?.time_zone
    || Intl.DateTimeFormat().resolvedOptions().timeZone
    || 'UTC'
}

function StatCard({ icon: Icon, label, value, note }) {
  return (
    <article className="qotd-stat-card">
      <span className="qotd-stat-icon"><Icon size={18} /></span>
      <div><small>{label}</small><strong>{value}</strong><span>{note}</span></div>
    </article>
  )
}

function AnswerChoice({ option, selected, disabled, correctAnswer, onSelect }) {
  const isCorrect = disabled && option.id === correctAnswer
  const isIncorrectSelection = disabled && selected && !isCorrect
  return (
    <label className={`qotd-option ${selected ? 'is-selected' : ''} ${isCorrect ? 'is-correct' : ''} ${isIncorrectSelection ? 'is-incorrect' : ''}`}>
      <input
        type="radio"
        name="qotd-answer"
        value={option.id}
        checked={selected}
        disabled={disabled}
        onChange={() => onSelect(option.id)}
      />
      <span className="qotd-option-marker">{isCorrect ? <Check size={15} /> : option.id.slice(0, 1).toUpperCase()}</span>
      <span>{option.text}</span>
    </label>
  )
}

function getCorrectAnswerText(question) {
  if (question.type === 'multiple_choice') {
    const option = question.options.find(item => item.id === question.correctAnswer)
    if (option) return `${option.id}. ${option.text}`
  }
  if (question.type === 'true_false') return String(question.correctAnswer).toLowerCase() === 'true' ? 'True' : 'False'
  return question.correctAnswer
}

export default function QuestionOfDayPage({ user }) {
  const [subject, setSubject] = useState(() => {
    try {
      return window.localStorage.getItem(`studymate-qotd-subject-${user?.id}`) || 'Mathematics'
    } catch {
      return 'Mathematics'
    }
  })
  const [grade, setGrade] = useState(() => {
    try {
      return window.localStorage.getItem(`studymate-qotd-grade-${user?.id}`) || ''
    } catch {
      return ''
    }
  })
  const [questionGrade, setQuestionGrade] = useState(() => {
    try {
      return window.localStorage.getItem(`studymate-qotd-grade-${user?.id}`) || ''
    } catch {
      return ''
    }
  })
  const [difficulty, setDifficulty] = useState('Medium')
  const [question, setQuestion] = useState(null)
  const [answer, setAnswer] = useState('')
  const [attempt, setAttempt] = useState(null)
  const [hint, setHint] = useState('')
  const [showHint, setShowHint] = useState(false)
  const [questionLoading, setQuestionLoading] = useState(true)
  const [questionError, setQuestionError] = useState('')
  const [questionNotice, setQuestionNotice] = useState('')
  const [usingCachedQuestion, setUsingCachedQuestion] = useState(false)
  const [history, setHistory] = useState([])
  const [stats, setStats] = useState(null)
  const [calendar, setCalendar] = useState([])
  const [historyLoading, setHistoryLoading] = useState(true)
  const [historyError, setHistoryError] = useState('')
  const [historyNotice, setHistoryNotice] = useState('')
  const [usingLocalProgress, setUsingLocalProgress] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [hintLoading, setHintLoading] = useState(false)
  const [expandedHistoryId, setExpandedHistoryId] = useState('')
  const [reloadQuestion, setReloadQuestion] = useState(0)
  const [reloadStats, setReloadStats] = useState(0)
  const [preferenceNotice, setPreferenceNotice] = useState('')

  const timeZone = getUserTimeZone(user)
  const questionDate = question?.date || getLocalDateKey()
  const hasSubmitted = Boolean(attempt)
  const currentDate = question?.date || getLocalDateKey()

  useEffect(() => {
    let active = true
    async function loadQuestion() {
      setQuestionLoading(true)
      setQuestionError('')
      setQuestionNotice('')
      setUsingCachedQuestion(false)
      setQuestion(null)
      setAttempt(null)
      setAnswer('')
      setHint('')
      setShowHint(false)
      if (!user?.id) {
        setQuestionError('Sign in to receive your daily question.')
        setQuestionLoading(false)
        return
      }
      try {
        const data = await invokeQuestionAction('get-daily-question', {
          question: { subject, grade: questionGrade.trim(), difficulty, timeZone },
        })
        if (!active) return
        const loadedQuestion = validateDailyQuestion(data?.question)
        setQuestion(loadedQuestion)
        setAttempt(loadedQuestion.attempt || null)
        setAnswer(loadedQuestion.attempt?.answer || '')
        setHint(loadedQuestion.hint || '')
        setShowHint(Boolean(loadedQuestion.hint))
        try {
          saveCachedDailyQuestion(user.id, loadedQuestion)
        } catch (storageError) {
          setQuestionNotice(storageError instanceof Error ? storageError.message : 'The question could not be cached in this browser.')
        }
        if (loadedQuestion.attempt) {
          try {
            saveLocalQuestionAttempts(user.id, [{ question: loadedQuestion, attempt: loadedQuestion.attempt }])
            setReloadStats(value => value + 1)
          } catch (storageError) {
            setQuestionNotice(storageError instanceof Error ? storageError.message : 'Your answer could not be saved in this browser.')
          }
        }
      } catch (error) {
        if (!active) return
        const requestError = error instanceof Error ? error.message : 'Today’s question could not be loaded.'
        try {
          const cachedQuestion = readCachedDailyQuestion(
            user.id,
            getDateKeyForTimeZone(timeZone),
            subject,
            difficulty,
            questionGrade.trim(),
          )
          if (cachedQuestion) {
            setQuestion(cachedQuestion)
            setAttempt(cachedQuestion.attempt || null)
            setAnswer(cachedQuestion.attempt?.answer || '')
            setHint(cachedQuestion.hint || '')
            setShowHint(Boolean(cachedQuestion.hint))
            setUsingCachedQuestion(true)
            setQuestionNotice(`Showing this browser’s saved question. Answer checking and fresh questions need the secure study service. Service error: ${requestError.slice(0, 240)}`)
            if (cachedQuestion.attempt) setReloadStats(value => value + 1)
            return
          }
        } catch (storageError) {
          setQuestionError(`${requestError} ${storageError instanceof Error ? storageError.message : 'The saved question could not be read.'}`)
          return
        }
        setQuestionError(requestError)
      } finally {
        if (active) setQuestionLoading(false)
      }
    }
    loadQuestion()
    return () => { active = false }
  }, [user?.id, subject, questionGrade, difficulty, timeZone, reloadQuestion])

  useEffect(() => {
    let active = true
    async function loadHistory() {
      setHistoryLoading(true)
      setHistoryError('')
      setHistoryNotice('')
      setHistory([])
      setStats(null)
      setCalendar([])
      setUsingLocalProgress(false)
      if (!user?.id) {
        setHistoryError('Sign in to load your question history.')
        setHistoryLoading(false)
        return
      }
      let localProgress = null
      let localProgressError = ''
      try {
        localProgress = getLocalQuestionProgress(user.id, getDateKeyForTimeZone(timeZone))
        if (!active) return
        setHistory(localProgress.history)
        setStats(localProgress.stats)
        setCalendar(localProgress.calendar)
        setUsingLocalProgress(true)
      } catch (error) {
        localProgressError = error instanceof Error ? error.message : 'Local question progress could not be loaded.'
      }
      try {
        const data = await invokeQuestionAction('get-daily-question-history', { question: { timeZone } })
        if (!active) return
        const remoteHistory = Array.isArray(data?.history) ? data.history : []
        setHistory(remoteHistory)
        setStats(data?.stats || null)
        setCalendar(Array.isArray(data?.calendar) ? data.calendar : [])
        setUsingLocalProgress(false)
        try {
          saveLocalQuestionAttempts(user.id, remoteHistory.filter(item => item?.attempt))
        } catch (storageError) {
          setHistoryNotice(storageError instanceof Error ? storageError.message : 'Progress loaded, but could not be cached in this browser.')
        }
      } catch (error) {
        if (!active) return
        if (localProgress) {
          setUsingLocalProgress(true)
          setHistoryNotice('Showing saved progress from this browser. It will not sync across devices while the secure service is unavailable.')
        } else {
          setHistoryError(`${error instanceof Error ? error.message : 'Your daily question history could not be loaded.'} ${localProgressError}`)
        }
      } finally {
        if (active) setHistoryLoading(false)
      }
    }
    loadHistory()
    return () => { active = false }
  }, [user?.id, timeZone, reloadStats])

  const completionDates = stats?.completionDates
  const completionCalendar = useMemo(() => (
    calendar.length
      ? calendar
      : completionDates
        ? buildCompletionCalendar(completionDates, currentDate)
        : []
  ), [calendar, completionDates, currentDate])

  function changeSubject(nextSubject) {
    setSubject(nextSubject)
    setPreferenceNotice('')
    try {
      window.localStorage.setItem(`studymate-qotd-subject-${user?.id}`, nextSubject)
    } catch {
      setPreferenceNotice('Your subject preference could not be saved in this browser.')
    }
  }

  function applyGradePreference() {
    const nextGrade = grade.trim()
    setGrade(nextGrade)
    setQuestionGrade(nextGrade)
    setPreferenceNotice('')
    try {
      window.localStorage.setItem(`studymate-qotd-grade-${user?.id}`, nextGrade)
    } catch {
      setPreferenceNotice('Your grade preference could not be saved in this browser.')
    }
  }

  async function submitAnswer(event) {
    event.preventDefault()
    if (!question || hasSubmitted || submitting || !answer.trim()) return
    setSubmitting(true)
    setQuestionError('')
    try {
      const data = await invokeQuestionAction('submit-daily-question-answer', {
        questionId: question.id,
        answer: answer.trim(),
      })
      const submittedQuestion = validateDailyQuestion(data?.question)
      setQuestion(submittedQuestion)
      setAttempt(submittedQuestion.attempt)
      setAnswer(submittedQuestion.attempt?.answer || answer.trim())
      setHint(submittedQuestion.hint || hint)
      setShowHint(false)
      try {
        saveLocalQuestionAttempts(user.id, [{ question: submittedQuestion, attempt: submittedQuestion.attempt }])
      } catch (storageError) {
        setQuestionNotice(storageError instanceof Error ? storageError.message : 'Your answer could not be saved in this browser.')
      }
      if (!submittedQuestion.attempt.isCorrect) {
        const questionType = submittedQuestion.type === 'short_answer' ? 'long_answer' : submittedQuestion.type
        const questionData = {
          type: questionType,
          prompt: submittedQuestion.prompt,
          answer: submittedQuestion.correctAnswer,
          options: submittedQuestion.options || [],
          correctAnswers: [],
          acceptableAnswers: submittedQuestion.retryData?.acceptableAnswers || [],
          numericTolerance: Number(submittedQuestion.retryData?.numericTolerance || 0),
          gradingCriteria: submittedQuestion.retryData?.gradingCriteria || '',
          explanation: submittedQuestion.explanation || '',
          difficulty: submittedQuestion.difficulty,
        }
        try {
          const result = await recordMistakeBookEvent(user.id, {
            id: createMistakeBookId(),
            sourceActivity: 'question_of_the_day',
            sourceSessionId: submittedQuestion.id,
            sourceQuestionId: submittedQuestion.id,
            sourceDetails: {
              date: submittedQuestion.date,
              grade: submittedQuestion.grade || '',
              questionType: submittedQuestion.type,
            },
            subject: submittedQuestion.subject,
            topic: submittedQuestion.topic,
            question: submittedQuestion.prompt,
            questionType,
            questionData,
            incorrectAnswer: submittedQuestion.attempt.answer,
            correctAnswer: getCorrectAnswerText(submittedQuestion),
            explanation: submittedQuestion.explanation || '',
            difficulty: submittedQuestion.difficulty,
          }, {
            id: submittedQuestion.attempt.id || createMistakeBookId(),
            submittedAnswer: submittedQuestion.attempt.answer,
            isCorrect: false,
            attemptType: 'original',
            feedback: submittedQuestion.attempt.feedback || '',
            questionSnapshot: questionData,
            createdAt: submittedQuestion.attempt.submittedAt,
          })
          const captureError = result.error?.message || data?.mistakeBook?.error
          setQuestionNotice(captureError
            ? `Incorrect answer recorded in this browser, but could not sync to your account: ${captureError}`
            : 'This incorrect daily answer was added to your Mistake Book.')
        } catch (captureError) {
          setQuestionNotice(`Your answer was saved, but its Mistake Book record could not be saved: ${captureError instanceof Error ? captureError.message : 'Storage error.'}`)
        }
      }
      setReloadStats(value => value + 1)
    } catch (error) {
      setQuestionError(error instanceof Error ? error.message : 'Your answer could not be submitted.')
    } finally {
      setSubmitting(false)
    }
  }

  async function requestHint() {
    if (!question || hasSubmitted || hintLoading) return
    if (hint) {
      setShowHint(value => !value)
      return
    }
    setHintLoading(true)
    setQuestionError('')
    try {
      const data = await invokeQuestionAction('get-daily-question-hint', { questionId: question.id })
      if (typeof data?.hint !== 'string' || !data.hint.trim()) throw new Error('The hint service returned an empty hint.')
      setHint(data.hint)
      setShowHint(true)
      setQuestion(current => current ? { ...current, hintUsed: true } : current)
    } catch (error) {
      setQuestionError(error instanceof Error ? error.message : 'A hint could not be loaded.')
    } finally {
      setHintLoading(false)
    }
  }

  const statsCards = [
    { icon: Flame, label: 'Current streak', value: stats ? `${stats.currentStreak} days` : '—', note: usingLocalProgress ? 'Saved in this browser' : 'Based on completed daily questions' },
    { icon: Trophy, label: 'Longest streak', value: stats ? `${stats.longestStreak} days` : '—', note: usingLocalProgress ? 'Saved in this browser' : 'Your best run so far' },
    { icon: Target, label: 'Questions attempted', value: stats ? stats.totalAttempted.toLocaleString() : '—', note: usingLocalProgress ? 'Browser-saved submissions' : 'Saved answer submissions' },
    { icon: Award, label: 'Correct answers', value: stats ? stats.totalCorrect.toLocaleString() : '—', note: usingLocalProgress ? 'Browser-saved correct answers' : 'Verified results' },
  ]

  const displayedDate = useMemo(() => formatDailyDate(questionDate), [questionDate])
  const options = question?.type === 'true_false'
    ? [{ id: 'true', text: 'True' }, { id: 'false', text: 'False' }]
    : question?.options || []
  const pointsOnCorrect = question ? getDailyPoints(question.difficulty, true) : 0

  return (
    <div className="qotd-page">
      <header className="qotd-heading">
        <div>
          <span className="qotd-eyebrow"><Sparkles size={14} /> DAILY LEARNING CHALLENGE</span>
          <h1>Question of the Day</h1>
          <p>One question a day. One step closer to mastery.</p>
        </div>
        <div className="qotd-date-streak">
          <span><BookOpen size={16} />{displayedDate}</span>
          <strong><Flame size={16} />{stats ? `${stats.currentStreak}-day streak` : historyLoading ? 'Streak loading' : '— streak'}</strong>
        </div>
      </header>

      <section className="qotd-controls" aria-label="Daily question settings">
        <label>
          <span>Subject</span>
          <select value={subject} onChange={event => changeSubject(event.target.value)} disabled={questionLoading || submitting}>
            {DAILY_QUESTION_SUBJECTS.map(value => <option key={value}>{value}</option>)}
          </select>
        </label>
        <label>
          <span>Class or grade <small>Optional · applied on blur</small></span>
          <input
            value={grade}
            onChange={event => setGrade(event.target.value)}
            onBlur={applyGradePreference}
            onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur() }}
            maxLength={40}
            placeholder="Not specified"
            disabled={submitting}
          />
        </label>
        <label>
          <span>Difficulty</span>
          <select value={difficulty} onChange={event => setDifficulty(event.target.value)} disabled={questionLoading || submitting}>
            {DAILY_QUESTION_DIFFICULTIES.map(value => <option key={value}>{value}</option>)}
          </select>
        </label>
      </section>

      {preferenceNotice && <p className="qotd-notice" role="status">{preferenceNotice}</p>}
      {questionNotice && (
        <div className="qotd-notice" role="status">
          <span>{questionNotice}</span>
          {usingCachedQuestion && (
            <button type="button" onClick={() => setReloadQuestion(value => value + 1)} disabled={questionLoading}>
              <RefreshCw size={14} /> Retry online
            </button>
          )}
        </div>
      )}
      {questionError && (
        <div className="qotd-error" role="alert">
          <CircleHelp size={18} />
          <span>{questionError}</span>
          <button type="button" onClick={() => setReloadQuestion(value => value + 1)} disabled={questionLoading}>
            <RefreshCw size={15} /> Retry
          </button>
        </div>
      )}

      <section className="qotd-question-card" aria-labelledby="qotd-question-title">
        {questionLoading ? (
          <div className="qotd-loading" role="status"><LoaderCircle size={23} className="qotd-spinner" /> Loading today’s question…</div>
        ) : question ? (
          <>
            <div className="qotd-card-header">
              <div>
                <span className="qotd-question-label"><CircleHelp size={15} /> QUESTION OF THE DAY</span>
                <span className={`qotd-status ${hasSubmitted ? 'is-complete' : ''}`}>
                  {hasSubmitted ? <><Check size={14} /> Completed</> : 'Ready when you are'}
                </span>
              </div>
              <span className="qotd-question-id">Daily · {question.date}</span>
            </div>
            <div className="qotd-question-meta">
              <span>{question.subject}</span><span>{question.topic}</span>
              {question.grade && <span>Grade {question.grade}</span>}
              <span className={`qotd-difficulty difficulty-${question.difficulty.toLowerCase()}`}>{question.difficulty}</span>
              <span>{question.points} points</span>
            </div>
            <h2 id="qotd-question-title">{question.prompt}</h2>
            <form onSubmit={submitAnswer}>
              {options.length ? (
                <div className="qotd-options" role="radiogroup" aria-label="Answer choices">
                  {options.map(option => (
                    <AnswerChoice
                      key={option.id}
                      option={option}
                      selected={answer === option.id}
                      disabled={hasSubmitted || submitting}
                      correctAnswer={hasSubmitted ? question.correctAnswer : ''}
                      onSelect={setAnswer}
                    />
                  ))}
                </div>
              ) : question.type === 'short_answer' ? (
                <label className="qotd-answer-field">
                  <span>Your answer</span>
                  <textarea value={answer} onChange={event => setAnswer(event.target.value)} rows={3} maxLength={2000} placeholder="Explain your answer in a few words…" disabled={hasSubmitted || submitting} />
                </label>
              ) : (
                <label className="qotd-answer-field">
                  <span>Your numerical answer</span>
                  <input type="text" inputMode="decimal" value={answer} onChange={event => setAnswer(event.target.value)} maxLength={80} placeholder="Enter a number" disabled={hasSubmitted || submitting} />
                </label>
              )}
              {showHint && hint && (
                <div className="qotd-hint-box" role="status">
                  <Lightbulb size={17} /><div><strong>Hint</strong><p>{hint}</p></div>
                  <button type="button" onClick={() => setShowHint(false)} aria-label="Hide hint"><ChevronDown size={16} /></button>
                </div>
              )}
              {hasSubmitted && (
                <div className={`qotd-feedback ${attempt.isCorrect ? 'is-correct' : 'is-incorrect'}`} role="status">
                  <div className="qotd-feedback-title">
                    <span>{attempt.isCorrect ? <Check size={19} /> : <CircleHelp size={19} />}</span>
                    <div><strong>{attempt.isCorrect ? 'Correct — nicely done!' : 'Good effort. Keep learning!'}</strong><small>{attempt.feedback}</small></div>
                    <b>+{attempt.pointsEarned} pts</b>
                  </div>
                  <p><strong>Correct answer:</strong> {getCorrectAnswerText(question)}</p>
                  <p>{question.explanation}</p>
                </div>
              )}
              <div className="qotd-question-actions">
                {!hasSubmitted && (
                  <button className="qotd-hint-button" type="button" onClick={requestHint} disabled={hintLoading || questionLoading}>
                    {hintLoading ? <LoaderCircle size={16} className="qotd-spinner" /> : <Lightbulb size={16} />}
                    {hintLoading ? 'Getting hint…' : hint ? showHint ? 'Hide hint' : 'Show hint' : 'Get a hint'}
                  </button>
                )}
                {!hasSubmitted && (
                  <button className="qotd-submit-button" type="submit" disabled={!answer.trim() || submitting}>
                    {submitting ? <LoaderCircle size={17} className="qotd-spinner" /> : <Check size={17} />}
                    {submitting ? 'Checking answer…' : 'Submit answer'}
                  </button>
                )}
              </div>
            </form>
            <p className="qotd-scoring-note">A correct {question.difficulty.toLowerCase()} answer earns {pointsOnCorrect} points. Hints do not reduce your score; one submission is allowed per daily question.</p>
          </>
        ) : (
          <div className="qotd-empty" role="status">
            <CircleHelp size={25} /><strong>Today’s question is unavailable</strong>
            <p>We couldn’t load an assigned question. Use Retry to try again; no sample question is being shown.</p>
          </div>
        )}
      </section>

      <section className="qotd-stats-grid" aria-label="Your daily question progress">
        {statsCards.map(stat => <StatCard key={stat.label} {...stat} />)}
      </section>

      <section className="qotd-calendar-panel" aria-labelledby="qotd-calendar-title">
        <header className="qotd-section-heading">
          <div><span className="qotd-eyebrow"><Activity size={14} /> CONSISTENCY BUILDS MASTERY</span><h2 id="qotd-calendar-title">Daily completion</h2></div>
          <span>{stats ? `${stats.totalAttempted} submitted` : historyError ? 'Activity unavailable' : historyLoading ? 'Loading activity…' : 'No activity yet'}</span>
        </header>
        {historyLoading ? (
          <div className="qotd-history-loading" role="status"><LoaderCircle size={17} className="qotd-spinner" /> Loading your streak calendar…</div>
        ) : historyError ? (
          <p className="qotd-history-error" role="alert">Your completion calendar is temporarily unavailable.</p>
        ) : (
          <div className="qotd-calendar" aria-label="Last 14 days of daily question completion">
            {completionCalendar.map(day => (
              <div
                key={day.date}
                className={`qotd-calendar-day ${day.completed ? 'is-complete' : ''} ${day.isToday ? 'is-today' : ''}`}
                title={`${formatDailyDate(day.date)}${day.completed ? ' · completed' : ''}`}
                aria-label={`${formatDailyDate(day.date)}${day.completed ? ', completed' : ', not completed'}`}
              >
                <span>{new Intl.DateTimeFormat(undefined, { weekday: 'short', timeZone: 'UTC' }).format(new Date(`${day.date}T12:00:00Z`))}</span>
                <strong>{day.completed ? <Check size={15} /> : new Date(`${day.date}T12:00:00Z`).getUTCDate()}</strong>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="qotd-history-panel" aria-labelledby="qotd-history-title">
        <header className="qotd-section-heading">
          <div><span className="qotd-eyebrow"><BookOpen size={14} /> YOUR LEARNING RECORD</span><h2 id="qotd-history-title">Question history</h2></div>
          <span>{historyLoading ? 'Loading…' : `${history.length} recent${usingLocalProgress ? ' · this browser' : ''}`}</span>
        </header>
        {historyNotice && <p className="qotd-notice" role="status">{historyNotice}</p>}
        {historyLoading ? (
          <div className="qotd-history-loading" role="status"><LoaderCircle size={17} className="qotd-spinner" /> Loading saved questions…</div>
        ) : historyError ? (
          <p className="qotd-history-error" role="alert">Your saved question history is temporarily unavailable.</p>
        ) : history.length ? (
          <div className="qotd-history-list">
            {history.map(({ question: historicQuestion, attempt: historicAttempt }) => {
              const isExpanded = expandedHistoryId === historicQuestion.id
              return (
                <article className="qotd-history-item" key={historicQuestion.id}>
                  <span className={`qotd-history-result ${historicAttempt?.isCorrect ? 'is-correct' : historicAttempt ? 'is-incorrect' : ''}`}>
                    {historicAttempt ? historicAttempt.isCorrect ? <Check size={17} /> : <CircleHelp size={17} /> : <BookOpen size={17} />}
                  </span>
                  <div className="qotd-history-main">
                    <strong>{historicQuestion.topic}</strong>
                    <span>{historicQuestion.subject} · {formatDailyDate(historicQuestion.date)}</span>
                    <small>{historicAttempt ? historicAttempt.isCorrect ? 'Correct' : 'Submitted' : 'Not submitted'}</small>
                  </div>
                  <span className="qotd-history-points">{historicAttempt ? `${historicAttempt.pointsEarned} pts` : '—'}</span>
                  <button
                    type="button"
                    className="qotd-history-review"
                    aria-expanded={isExpanded}
                    onClick={() => setExpandedHistoryId(isExpanded ? '' : historicQuestion.id)}
                  >
                    {isExpanded ? 'Close' : 'Review'} <ChevronRight size={15} />
                  </button>
                  {isExpanded && (
                    <div className="qotd-history-detail">
                      <p>{historicQuestion.prompt}</p>
                      {historicAttempt && <>
                        <p><strong>Your answer:</strong> {historicAttempt.answer}</p>
                        <p><strong>Correct answer:</strong> {getCorrectAnswerText(historicQuestion)}</p>
                        <p>{historicQuestion.explanation}</p>
                      </>}
                    </div>
                  )}
                </article>
              )
            })}
          </div>
        ) : (
          <div className="qotd-history-empty">
            <span><BookOpen size={22} /></span><strong>No saved questions yet</strong>
            <p>Submit today’s answer and your real question history will show here.</p>
          </div>
        )}
      </section>
    </div>
  )
}
