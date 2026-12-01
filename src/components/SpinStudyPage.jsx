import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle, ArrowRight, Award, BookOpen, BrainCircuit, Calculator,
  Check, ChevronRight, CircleHelp, Clock3, FlaskConical, History, Layers,
  Lightbulb, LoaderCircle, MessageCircle, RotateCcw, Sparkles, Target, Timer,
  Trophy, X,
} from 'lucide-react'
import { supabase } from '../auth/supabase'
import {
  formatDuration, getChallengePoints, getLocalDateKey, getSecureRandomIndex,
  getSegmentAtPointer, getWheelRotationTarget, LOCAL_SPIN_HISTORY_LIMIT,
  POINTS_BY_DIFFICULTY, readLocalSpinHistory, SPIN_CATEGORIES, writeLocalSpinHistory,
} from '../services/spinStudy'
import { createMistakeBookId, recordMistakeBookEvent } from '../services/mistakeBook'

const subjects = ['General Learning', 'Mathematics', 'Physics', 'Chemistry', 'Biology', 'English', 'Computer Science']
const difficulties = ['Easy', 'Medium', 'Hard', 'Mixed']
const historyColumns = 'id,user_id,category,subject,grade,difficulty,question_count,challenge_title,challenge_prompt,questions_attempted,correct_answers,score,daily_bonus_points,duration_seconds,status,daily_date,created_at,completed_at'
const categoryIcons = {
  mathematics: Calculator,
  science: FlaskConical,
  quick_revision: BookOpen,
  explain_concept: MessageCircle,
  solve_problem: Lightbulb,
  memory_challenge: BrainCircuit,
  flashcard_round: Layers,
  ai_study_challenge: Sparkles,
}
const segmentLines = {
  mathematics: ['Math', 'Challenge'],
  science: ['Science', 'Question'],
  quick_revision: ['Quick', 'Revision'],
  explain_concept: ['Explain a', 'Concept'],
  solve_problem: ['Solve a', 'Problem'],
  memory_challenge: ['Memory', 'Challenge'],
  flashcard_round: ['Flashcard', 'Round'],
  ai_study_challenge: ['AI Study', 'Challenge'],
}

function getPointAt(radius, angle) {
  const radians = (angle * Math.PI) / 180
  return { x: 210 + radius * Math.cos(radians), y: 210 + radius * Math.sin(radians) }
}

function getSegmentPath(index) {
  const start = getPointAt(202, index * 45 - 90)
  const end = getPointAt(202, (index + 1) * 45 - 90)
  return `M 210 210 L ${start.x} ${start.y} A 202 202 0 0 1 ${end.x} ${end.y} Z`
}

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
  if (typeof error?.message === 'string' && error.message) return error.message
  return fallback
}

function formatDate(value) {
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? 'Date unavailable'
    : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

function validateChallenge(data, expectedCount) {
  if (
    typeof data?.title !== 'string'
    || !data.title.trim()
    || !Array.isArray(data.questions)
    || data.questions.length !== expectedCount
  ) {
    throw new Error('The AI returned an incomplete challenge. Please spin again.')
  }
  for (const question of data.questions) {
    if (
      typeof question?.prompt !== 'string'
      || !question.prompt.trim()
      || typeof question.answer !== 'string'
      || typeof question.explanation !== 'string'
      || !['Easy', 'Medium', 'Hard'].includes(question.difficulty)
    ) {
      throw new Error('The AI returned a question that could not be used. Please spin again.')
    }
    if (question.type === 'multiple_choice') {
      if (!Array.isArray(question.options) || question.options.length < 2 || !question.options.some(option => option.id === question.answer)) {
        throw new Error('The AI returned invalid answer choices. Please spin again.')
      }
    } else if (question.type !== 'open_ended' || !question.gradingCriteria) {
      throw new Error('The AI returned an unsupported question format. Please spin again.')
    }
  }
  return data
}

function WheelGraphic({ rotation, spinning, winner, onSpin, canSpin }) {
  return (
    <div className={`spin-wheel-wrap ${spinning ? 'is-spinning' : ''}`}>
      <svg className={`spin-wheel-pointer ${spinning ? 'is-ticking' : ''}`} viewBox="0 0 34 42" aria-hidden="true">
        <path d="M17 40 2 4h30L17 40Z" />
      </svg>
      <svg
        className="spin-wheel-art"
        viewBox="0 0 420 420"
        role="img"
        aria-label="Study category wheel"
        style={{ transform: `rotate(${rotation}deg)` }}
      >
        <circle className="spin-wheel-rim" cx="210" cy="210" r="205" />
        {SPIN_CATEGORIES.map((category, index) => {
          const Icon = categoryIcons[category.id]
          const angle = -90 + (index + 0.5) * 45
          const iconPoint = getPointAt(96, angle)
          const textPoint = getPointAt(144, angle)
          const [firstLine, secondLine] = segmentLines[category.id]
          const tone = index % 4 === 1 ? 'spin-wheel-secondary' : index % 4 === 2 ? 'spin-wheel-primary' : index % 4 === 3 ? 'spin-wheel-cyan' : ''
          return (
            <g key={category.id} className={`spin-wheel-segment ${tone} ${winner === category.id ? 'spin-wheel-winner' : ''}`}>
              <path d={getSegmentPath(index)} />
              <Icon x={iconPoint.x - 9} y={iconPoint.y - 9} size={18} strokeWidth={2.2} />
              <text x={textPoint.x} y={textPoint.y - 4} textAnchor="middle">
                <tspan x={textPoint.x}>{firstLine}</tspan>
                <tspan x={textPoint.x} dy="13">{secondLine}</tspan>
              </text>
            </g>
          )
        })}
        <circle className="spin-wheel-hub" cx="210" cy="210" r="48" />
        <circle className="spin-wheel-hub-outline" cx="210" cy="210" r="48" />
      </svg>
      <button
        type="button"
        className="spin-wheel-button"
        onClick={() => onSpin(false)}
        disabled={!canSpin}
        aria-label={spinning ? 'Study wheel is spinning' : 'Spin the study wheel'}
      >
        {spinning ? <LoaderCircle size={23} className="spin-wheel-loader" /> : <Sparkles size={22} />}
        <span>{spinning ? 'Spinning' : 'SPIN'}</span>
      </button>
    </div>
  )
}

function MetricCard({ icon: Icon, label, value, note }) {
  return (
    <article className="spin-metric-card">
      <span className="spin-metric-icon"><Icon size={18} /></span>
      <div><small>{label}</small><strong>{value}</strong><span>{note}</span></div>
    </article>
  )
}

function SpinConfetti() {
  const colors = ['var(--primary)', 'var(--cyan)', 'var(--border)', 'var(--text)']
  return (
    <div className="spin-confetti" aria-hidden="true">
      {Array.from({ length: 28 }, (_, index) => (
        <i
          key={index}
          style={{
            left: `${4 + ((index * 37) % 92)}%`,
            animationDelay: `${(index % 7) * 55}ms`,
            '--confetti-color': colors[index % colors.length],
            '--confetti-drift': `${((index % 7) - 3) * 12}px`,
            '--confetti-rotate': `${(index % 2 ? 1 : -1) * (180 + index * 19)}deg`,
          }}
        />
      ))}
    </div>
  )
}

export default function SpinStudyPage({ user }) {
  const historyRef = useRef(null)
  const spinTimeoutRef = useRef(null)
  const finishLockRef = useRef(false)
  const finishTimedOutRef = useRef(null)
  const resultsRef = useRef([])
  const [subject, setSubject] = useState('General Learning')
  const [grade, setGrade] = useState('')
  const [topic, setTopic] = useState('')
  const [difficulty, setDifficulty] = useState('Mixed')
  const [questionCount, setQuestionCount] = useState(3)
  const [timeLimit, setTimeLimit] = useState(0)
  const [categoryChoice, setCategoryChoice] = useState('random')
  const [phase, setPhase] = useState('idle')
  const [rotation, setRotation] = useState(0)
  const [winner, setWinner] = useState('')
  const [showLandingReveal, setShowLandingReveal] = useState(false)
  const [challenge, setChallenge] = useState(null)
  const [questionIndex, setQuestionIndex] = useState(0)
  const [answer, setAnswer] = useState('')
  const [questionResults, setQuestionResults] = useState([])
  const [answerFeedback, setAnswerFeedback] = useState(null)
  const [evaluating, setEvaluating] = useState(false)
  const [remainingSeconds, setRemainingSeconds] = useState(null)
  const [history, setHistory] = useState([])
  const [historyCount, setHistoryCount] = useState(null)
  const [historyReady, setHistoryReady] = useState(false)
  const [usingLocalHistory, setUsingLocalHistory] = useState(false)
  const [historyLoading, setHistoryLoading] = useState(true)
  const [historyError, setHistoryError] = useState('')
  const [pageError, setPageError] = useState('')
  const [pageNotice, setPageNotice] = useState('')
  const [dailyClaimed, setDailyClaimed] = useState(false)
  const [finalPoints, setFinalPoints] = useState(null)
  const [finalStatus, setFinalStatus] = useState('')
  const [expandedHistoryId, setExpandedHistoryId] = useState('')
  const [elapsedSeconds, setElapsedSeconds] = useState(0)

  const todayKey = getLocalDateKey()
  const currentQuestion = challenge?.questions?.[questionIndex]
  const canSpin = !['spinning', 'loading', 'active', 'finishing'].includes(phase)
  const todayIsClaimed = history.some(item => item.daily_date === todayKey && item.status === 'completed')
  const totalPoints = historyReady
    ? history.filter(item => item.status === 'completed').reduce((total, item) => total + item.score, 0)
    : null
  const totalSpins = historyReady ? historyCount : null
  const completedChallenges = historyReady ? history.filter(item => item.status === 'completed').length : null
  const correctAnswersTotal = historyReady
    ? history.filter(item => item.status === 'completed').reduce((total, item) => total + item.correct_answers, 0)
    : null
  const totalStudyTime = historyReady
    ? history.filter(item => item.status === 'completed').reduce((total, item) => total + item.duration_seconds, 0)
    : null
  const historyDescription = historyReady
    ? usingLocalHistory
      ? 'Your spins are saved only in this browser and account. This history does not sync across devices.'
      : 'Your completed and attempted spins are saved to your StudyMate account.'
    : 'Study history will be saved after the Spin & Study database migration is applied.'
  const recentStatsNote = usingLocalHistory
    ? `Browser history · up to ${LOCAL_SPIN_HISTORY_LIMIT} sessions`
    : 'From the latest 40 saved sessions'

  const stats = useMemo(() => ([
    { icon: RotateCcw, label: 'Total spins', value: totalSpins === null ? '—' : totalSpins.toLocaleString(), note: usingLocalHistory ? 'Saved in this browser' : 'Saved study sessions' },
    { icon: Trophy, label: 'Study points', value: totalPoints === null ? '—' : totalPoints.toLocaleString(), note: recentStatsNote },
    { icon: Target, label: 'Challenges completed', value: completedChallenges === null ? '—' : completedChallenges.toLocaleString(), note: recentStatsNote },
    { icon: Check, label: 'Correct answers', value: correctAnswersTotal === null ? '—' : correctAnswersTotal.toLocaleString(), note: recentStatsNote },
    { icon: Clock3, label: 'Challenge time', value: totalStudyTime === null ? '—' : formatDuration(totalStudyTime), note: recentStatsNote },
  ]), [completedChallenges, correctAnswersTotal, recentStatsNote, totalPoints, totalSpins, totalStudyTime, usingLocalHistory])

  useEffect(() => {
    let active = true
    async function loadHistory() {
      setHistoryLoading(true)
      setHistoryReady(false)
      setUsingLocalHistory(false)
      if (!user?.id) {
        setHistoryError('Sign in to load your study history.')
        setHistoryLoading(false)
        return
      }
      const loadLocalHistory = () => {
        const snapshot = readLocalSpinHistory(user.id)
        if (snapshot.error) {
          setHistoryError(`Supabase study history is unavailable, and local history could not be loaded: ${snapshot.error.message}`)
          setHistoryReady(false)
          setHistoryLoading(false)
          return
        }
        setHistory(snapshot.sessions)
        setHistoryCount(snapshot.sessions.length)
        setUsingLocalHistory(true)
        setHistoryReady(true)
        setHistoryError('')
        setHistoryLoading(false)
      }
      if (!supabase) {
        loadLocalHistory()
        return
      }
      let result
      try {
        result = await supabase
          .from('spin_study_sessions')
          .select(historyColumns, { count: 'exact' })
          .eq('user_id', user.id)
          .order('created_at', { ascending: false })
          .limit(40)
      } catch {
        if (active) loadLocalHistory()
        return
      }
      if (!active) return
      const { data, count, error } = result
      if (error) {
        loadLocalHistory()
        return
      }
      setHistory(data || [])
      setHistoryCount(count ?? data?.length ?? 0)
      setUsingLocalHistory(false)
      setHistoryReady(true)
      setHistoryError('')
      setHistoryLoading(false)
    }
    loadHistory()
    return () => { active = false }
  }, [user?.id])

  useEffect(() => {
    finishTimedOutRef.current = () => { void finishChallenge('timed_out') }
  })

  useEffect(() => {
    if (phase !== 'active') return undefined
    if (timeLimit === 0 || remainingSeconds === null) return undefined
    if (remainingSeconds === 0) {
      finishTimedOutRef.current?.()
      return undefined
    }
    const timer = window.setTimeout(() => setRemainingSeconds(current => (current === null ? timeLimit : Math.max(0, current - 1))), 1000)
    return () => window.clearTimeout(timer)
  }, [phase, remainingSeconds, timeLimit])

  useEffect(() => () => {
    if (spinTimeoutRef.current) window.clearTimeout(spinTimeoutRef.current)
  }, [])

  async function refreshHistory() {
    if (!user?.id || !historyReady) return
    if (usingLocalHistory) {
      const snapshot = readLocalSpinHistory(user.id)
      if (snapshot.error) {
        setHistoryError(`Could not refresh browser study history: ${snapshot.error.message}`)
        return
      }
      setHistory(snapshot.sessions)
      setHistoryCount(snapshot.sessions.length)
      return
    }
    if (!supabase) return
    const { data, count, error } = await supabase
      .from('spin_study_sessions')
      .select(historyColumns, { count: 'exact' })
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(40)
    if (error) {
      setHistoryError(`Challenge saved, but study history could not refresh: ${error.message}`)
      return
    }
    setHistory(data || [])
    setHistoryCount(count ?? data?.length ?? 0)
  }

  async function createHistoryRow(category) {
    if (!historyReady || !user?.id) return null
    const row = {
      user_id: user.id,
      category,
      subject,
      grade: grade.trim(),
      difficulty,
      question_count: Number(questionCount),
      challenge_title: '',
      challenge_prompt: '',
      questions_attempted: 0,
      correct_answers: 0,
      score: 0,
      duration_seconds: 0,
      status: 'started',
      daily_date: null,
    }
    if (usingLocalHistory) {
      const snapshot = readLocalSpinHistory(user.id)
      if (snapshot.error) {
        setHistoryError(`Could not load browser study history: ${snapshot.error.message}`)
        setHistoryReady(false)
        return null
      }
      const localRow = {
        ...row,
        id: `${Date.now()}-${getSecureRandomIndex(0x100000000)}`,
        created_at: new Date().toISOString(),
        completed_at: null,
      }
      const sessions = [localRow, ...snapshot.sessions].slice(0, LOCAL_SPIN_HISTORY_LIMIT)
      const error = writeLocalSpinHistory(user.id, sessions)
      if (error) {
        setHistoryError(`Could not save browser study history: ${error.message}`)
        setHistoryReady(false)
        return null
      }
      setHistory(sessions)
      setHistoryCount(sessions.length)
      return localRow.id
    }
    if (!supabase) return null
    const { data, error } = await supabase
      .from('spin_study_sessions')
      .insert(row)
      .select('id')
      .single()
    if (error) {
      setHistoryError(`This spin could not be saved: ${error.message}`)
      return null
    }
    setHistoryCount(current => current === null ? null : current + 1)
    return data.id
  }

  async function updateHistoryRow(id, values) {
    if (!id || !user?.id) return null
    if (usingLocalHistory) {
      const snapshot = readLocalSpinHistory(user.id)
      if (snapshot.error) {
        setHistoryError(`Could not load browser study history: ${snapshot.error.message}`)
        setHistoryReady(false)
        return snapshot.error
      }
      const sessions = snapshot.sessions.map(session => session.id === id ? { ...session, ...values } : session)
      if (!sessions.some(session => session.id === id)) {
        const error = new Error('The saved browser study session could not be found.')
        setHistoryError(error.message)
        return error
      }
      const error = writeLocalSpinHistory(user.id, sessions)
      if (error) {
        setHistoryError(`Could not update browser study history: ${error.message}`)
        setHistoryReady(false)
        return error
      }
      setHistory(sessions)
      setHistoryCount(sessions.length)
      setHistoryError('')
      return null
    }
    if (!supabase) return null
    const { data, error } = await supabase
      .from('spin_study_sessions')
      .update(values)
      .eq('id', id)
      .eq('user_id', user.id)
      .select(historyColumns)
      .single()
    if (error) {
      setHistoryError(`Challenge activity could not be saved: ${error.message}`)
      return error
    }
    setHistoryError('')
    setHistory(current => [data, ...current.filter(item => item.id !== data.id)].slice(0, 40))
    return null
  }

  async function callChallengeAction(body, fallback) {
    if (!supabase) throw new Error('StudyMate could not connect to Supabase. Check the app configuration and sign in again.')
    const { data, error } = await supabase.functions.invoke('ai-chat', { body })
    if (error) throw new Error(await getFunctionError(error, data, fallback))
    if (data?.error) throw new Error(data.error)
    return data
  }

  async function prepareChallenge(category, isDaily) {
    setPhase('loading')
    setWinner(category.id)
    let historyId = null
    try {
      historyId = await createHistoryRow(category.id)
      if (category.id === 'flashcard_round') {
        const unavailableText = 'Flashcard Round is unavailable because this project has no flashcard deck table or deck feature connected yet.'
        if (historyId) {
          await updateHistoryRow(historyId, {
            status: 'unavailable',
            challenge_title: 'Flashcard decks are not connected',
            challenge_prompt: unavailableText,
            completed_at: new Date().toISOString(),
          })
        }
        setChallenge({ title: 'Flashcard decks are not connected', questions: [], sessionId: historyId, category, isDaily, startedAt: Date.now() })
        setPageNotice('')
        setPhase('unavailable')
        return
      }

      const data = await callChallengeAction({
        action: 'generate-study-challenge',
        challenge: {
          category: category.id,
          subject,
          grade: grade.trim(),
          topic: topic.trim(),
          difficulty,
          questionCount: Number(questionCount),
        },
      }, 'The secure challenge generator is unavailable. Deploy the ai-chat Edge Function and configure its GEMINI_API_KEY secret.')
      const generated = validateChallenge(data, Number(questionCount))
      const startedAt = Date.now()
      const nextChallenge = {
        ...generated,
        sessionId: historyId,
        sourceSessionId: historyId || createMistakeBookId(),
        category,
        isDaily,
        startedAt,
        durationLimit: timeLimit,
      }
      setChallenge(nextChallenge)
      setQuestionIndex(0)
      setAnswer('')
      setAnswerFeedback(null)
      setQuestionResults([])
      resultsRef.current = []
      setRemainingSeconds(timeLimit || null)
      setElapsedSeconds(0)
      setPageError('')
      setPageNotice('')
      if (historyId) {
        await updateHistoryRow(historyId, {
          challenge_title: generated.title,
          challenge_prompt: generated.questions[0].prompt,
        })
      }
      setPhase('active')
    } catch (error) {
      const message = error instanceof Error ? error.message : 'StudyMate could not create a challenge. Please try again.'
      setPageError(message)
      setPhase('error')
      if (historyId) {
        await updateHistoryRow(historyId, {
          status: 'error',
          challenge_title: category.label,
          challenge_prompt: message.slice(0, 3000),
          completed_at: new Date().toISOString(),
        })
      }
    }
  }

  function spin(isDaily = false) {
    if (!canSpin) return
    const claimedOnCurrentDate = history.some(item => item.daily_date === getLocalDateKey() && item.status === 'completed')
    if (isDaily && claimedOnCurrentDate) {
      setPageNotice('Today’s daily reward has already been claimed. You can still enjoy a regular study spin.')
      return
    }
    setPageError('')
    setPageNotice('')
    setChallenge(null)
    setWinner('')
    setShowLandingReveal(false)
    setQuestionResults([])
    resultsRef.current = []
    setAnswerFeedback(null)
    setDailyClaimed(false)
    setFinalPoints(null)
    setFinalStatus('')

    let selectedIndex
    try {
      selectedIndex = categoryChoice === 'random'
        ? getSecureRandomIndex(SPIN_CATEGORIES.length)
        : SPIN_CATEGORIES.findIndex(category => category.id === categoryChoice)
      if (selectedIndex < 0) throw new Error('Choose a valid study category.')
    } catch (error) {
      setPageError(error instanceof Error ? error.message : 'Secure random selection is unavailable.')
      setPhase('error')
      return
    }

    const category = SPIN_CATEGORIES[selectedIndex]
    const turns = 5 + getSecureRandomIndex(3)
    const nextRotation = getWheelRotationTarget(rotation, selectedIndex, SPIN_CATEGORIES.length, turns)
    if (getSegmentAtPointer(nextRotation) !== selectedIndex) {
      setPageError('The selected wheel segment did not match its rotation. Please try again.')
      setPhase('error')
      return
    }
    setPhase('spinning')
    setRotation(nextRotation)
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const spinDuration = reducedMotion ? 400 : 4200
    spinTimeoutRef.current = window.setTimeout(() => {
      setWinner(category.id)
      setShowLandingReveal(true)
      setPhase('loading')
      void prepareChallenge(category, isDaily)
    }, spinDuration)
  }

  async function submitAnswer(event) {
    event.preventDefault()
    if (phase !== 'active' || !currentQuestion || evaluating || answerFeedback) return
    const response = answer.trim()
    if (!response) return
    setEvaluating(true)
    setPageError('')
    try {
      let evaluation
      if (currentQuestion.type === 'multiple_choice') {
        const isCorrect = response === currentQuestion.answer
        evaluation = {
          isCorrect,
          feedback: isCorrect ? 'That is the correct choice.' : 'That choice is not correct yet.',
        }
      } else {
        evaluation = await callChallengeAction({
          action: 'evaluate-study-answer',
          question: currentQuestion,
          studentAnswer: response,
        }, 'The secure answer evaluator is unavailable. Deploy the ai-chat Edge Function and configure its GEMINI_API_KEY secret.')
        if (typeof evaluation?.isCorrect !== 'boolean' || typeof evaluation?.feedback !== 'string') {
          throw new Error('StudyMate returned an incomplete answer evaluation. Please try again.')
        }
      }
      if (finishLockRef.current || phase !== 'active') return

      const result = {
        questionIndex,
        isCorrect: evaluation.isCorrect,
        feedback: evaluation.feedback,
        difficulty: currentQuestion.difficulty,
      }
      const nextResults = [...resultsRef.current, result]
      resultsRef.current = nextResults
      setQuestionResults(nextResults)
      setAnswerFeedback({
        ...evaluation,
        explanation: currentQuestion.explanation,
      })
      if (!evaluation.isCorrect && user?.id) {
        const selectedOption = currentQuestion.options?.find(option => option.id === response)
        const correctOption = currentQuestion.options?.find(option => option.id === currentQuestion.answer)
        const mistakeQuestion = {
          ...currentQuestion,
          type: currentQuestion.type === 'open_ended' ? 'long_answer' : currentQuestion.type,
          correctAnswers: [],
          acceptableAnswers: [],
          numericTolerance: 0,
          gradingCriteria: currentQuestion.gradingCriteria || '',
        }
        try {
          const result = await recordMistakeBookEvent(user.id, {
            id: createMistakeBookId(),
            sourceActivity: 'spin_study',
            sourceSessionId: challenge.sourceSessionId || challenge.sessionId || createMistakeBookId(),
            sourceQuestionId: String(questionIndex),
            sourceDetails: {
              category: challenge.category?.label || challenge.category?.id || '',
              title: challenge.title,
              grade: challenge.grade || '',
              topic,
            },
            subject: challenge.subject || subject,
            topic: topic || '',
            question: currentQuestion.prompt,
            questionType: mistakeQuestion.type,
            questionData: mistakeQuestion,
            incorrectAnswer: selectedOption ? `${response}. ${selectedOption.text}` : response,
            correctAnswer: correctOption ? `${correctOption.id}. ${correctOption.text}` : currentQuestion.answer,
            explanation: currentQuestion.explanation || '',
            difficulty: currentQuestion.difficulty || difficulty,
          }, {
            id: createMistakeBookId(),
            submittedAnswer: selectedOption ? `${response}. ${selectedOption.text}` : response,
            isCorrect: false,
            attemptType: 'original',
            feedback: evaluation.feedback,
            questionSnapshot: mistakeQuestion,
          })
          setPageNotice(result.error
            ? `Incorrect response saved in this browser, but could not sync to your account: ${result.error.message}`
            : 'This incorrect response was added to your Mistake Book.')
        } catch (error) {
          setPageNotice(`The answer was checked, but its Mistake Book record could not be saved: ${error instanceof Error ? error.message : 'Storage error.'}`)
        }
      }
      if (challenge?.sessionId && user?.id && historyReady) {
        await updateHistoryRow(challenge.sessionId, {
          questions_attempted: nextResults.length,
          correct_answers: nextResults.filter(item => item.isCorrect).length,
        })
      }
    } catch (error) {
      setPageError(error instanceof Error ? error.message : 'The answer could not be evaluated. Please try again.')
    } finally {
      setEvaluating(false)
    }
  }

  async function finishChallenge(status = 'completed') {
    if (finishLockRef.current || !challenge) return
    finishLockRef.current = true
    setPhase('finishing')
    const results = resultsRef.current
    const completed = status === 'completed'
    const basePoints = completed ? getChallengePoints(results) : 0
    const elapsed = Math.max(0, Math.floor((Date.now() - challenge.startedAt) / 1000))
    setElapsedSeconds(elapsed)
    let dailyBonus = 0
    let dailyDate = null
    const completionDateKey = getLocalDateKey()
    let canVerifyDaily = historyReady
    let alreadyClaimedToday = todayIsClaimed
    if (completed && challenge.isDaily && usingLocalHistory && user?.id) {
      const snapshot = readLocalSpinHistory(user.id)
      if (snapshot.error) {
        canVerifyDaily = false
        alreadyClaimedToday = true
        setHistoryError(`Could not verify today's browser reward: ${snapshot.error.message}`)
      } else {
        setHistory(snapshot.sessions)
        setHistoryCount(snapshot.sessions.length)
        alreadyClaimedToday = snapshot.sessions.some(item => item.daily_date === completionDateKey && item.status === 'completed')
      }
    }
    if (completed && challenge.isDaily && canVerifyDaily && !alreadyClaimedToday) {
      dailyBonus = 25
      dailyDate = completionDateKey
    } else if (completed && challenge.isDaily && canVerifyDaily && alreadyClaimedToday) {
      setPageNotice('Today’s daily reward has already been claimed. You still earn points for this challenge.')
    }
    const values = {
      status,
      questions_attempted: results.length,
      correct_answers: results.filter(item => item.isCorrect).length,
      score: basePoints + dailyBonus,
      daily_bonus_points: dailyBonus,
      duration_seconds: elapsed,
      daily_date: dailyDate,
      completed_at: new Date().toISOString(),
    }

    let activitySaved = false
    try {
      if (challenge.sessionId && historyReady) {
        const error = await updateHistoryRow(challenge.sessionId, values)
        activitySaved = !error
        if (error?.code === '23505' && dailyDate) {
          dailyBonus = 0
          dailyDate = null
          const retryError = await updateHistoryRow(challenge.sessionId, { ...values, score: basePoints, daily_bonus_points: 0, daily_date: null })
          activitySaved = !retryError
          if (activitySaved) setPageNotice('Your daily reward was already claimed in another session. Your challenge points are still saved.')
        }
      } else if (completed && challenge.isDaily) {
        setPageNotice('Your challenge is complete, but the daily reward cannot be verified until study history is connected.')
      }
    } catch (error) {
      setHistoryError(`Challenge activity could not be saved: ${error instanceof Error ? error.message : 'Please try again.'}`)
    }

    setDailyClaimed(Boolean(completed && challenge.isDaily && dailyDate && activitySaved))
    setFinalPoints(completed ? basePoints + (activitySaved ? dailyBonus : 0) : 0)
    setFinalStatus(status)
    setPageError(status === 'timed_out' ? 'Time is up. Unfinished challenges do not earn points.' : '')
    setPhase('complete')
    finishLockRef.current = false
    try {
      await refreshHistory()
    } catch (error) {
      setHistoryError(`Challenge completed, but history could not refresh: ${error instanceof Error ? error.message : 'Please try again.'}`)
    }
  }

  function moveToNextQuestion() {
    if (!answerFeedback || phase !== 'active') return
    if (questionIndex + 1 >= challenge.questions.length) {
      void finishChallenge('completed')
      return
    }
    setQuestionIndex(index => index + 1)
    setAnswer('')
    setAnswerFeedback(null)
    setPageError('')
  }

  function endChallenge() {
    if (phase === 'active') void finishChallenge('abandoned')
  }

  function scrollToHistory() {
    historyRef.current?.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      block: 'start',
    })
  }

  const answerOptions = currentQuestion?.type === 'multiple_choice' ? currentQuestion.options : []
  return (
    <div className="spin-study-page">
      <header className="spin-page-heading">
        <div>
          <span className="spin-eyebrow"><Sparkles size={14} /> A LITTLE SURPRISE FOR YOUR STUDY SESSION</span>
          <h1>Spin &amp; Study</h1>
          <p>Give your learning a fun twist!</p>
        </div>
        <button type="button" className="spin-history-shortcut" onClick={scrollToHistory}>
          <History size={17} /> Study history <ArrowRight size={15} />
        </button>
      </header>

      <p className="spin-instructions">Choose your study settings, spin the wheel, then answer the challenge it selects. Points are awarded only when you complete the full challenge.</p>

      {(historyError || usingLocalHistory) && (
        <div className="spin-setup-alert" role={historyError ? 'alert' : 'status'}>
          <AlertCircle size={18} />
          <div>
            <strong>{usingLocalHistory ? 'Using browser-only study history' : 'Study history isn’t connected'}</strong>
            <p>{historyError || 'Supabase history is unavailable, so spins and daily rewards are saved locally on this device.'}</p>
            <small>{usingLocalHistory ? 'This history is private to this browser and will not sync to another device.' : 'History and daily rewards are unavailable until storage can be restored.'}</small>
          </div>
        </div>
      )}
      {pageError && <p className="spin-error-banner" role="alert"><AlertCircle size={16} />{pageError}</p>}
      {pageNotice && <p className="spin-notice-banner" role="status"><Check size={16} />{pageNotice}</p>}

      <section className="spin-metrics-grid" aria-label="Study activity overview">
        {stats.map(item => <MetricCard key={item.label} {...item} />)}
      </section>

      <div className="spin-main-grid">
        <section className="spin-wheel-panel" aria-labelledby="spin-wheel-title">
          <header className="spin-panel-heading">
            <div><span className="spin-section-eyebrow">YOUR NEXT STUDY MOVE</span><h2 id="spin-wheel-title">The study wheel</h2></div>
            <span className="spin-random-badge"><Sparkles size={13} />{categoryChoice === 'random' ? 'Random pick' : 'Selected category'}</span>
          </header>
          <WheelGraphic
            rotation={rotation}
            spinning={phase === 'spinning'}
            winner={winner}
            onSpin={spin}
            canSpin={canSpin}
          />
          <p className="spin-wheel-hint">The selected category matches the segment at the pointer.</p>
          <button
            type="button"
            className="spin-daily-button"
            disabled={!canSpin || !historyReady || todayIsClaimed}
            title={!historyReady ? 'Connect study history to save daily rewards.' : undefined}
            onClick={() => spin(true)}
          >
            {todayIsClaimed ? <Check size={17} /> : <Sparkles size={17} />}
            {!historyReady ? 'Daily Spin needs history' : todayIsClaimed ? 'Daily reward claimed' : 'Daily Spin'}
          </button>
          {todayIsClaimed && <small className="spin-daily-note">You’ve completed today’s daily challenge. Regular spins are still available.</small>}
          {usingLocalHistory && !todayIsClaimed && <small className="spin-daily-note">Daily rewards are saved on this device only.</small>}
        </section>

        <section className="spin-settings-panel" aria-labelledby="spin-settings-title">
          <header className="spin-panel-heading">
            <div><span className="spin-section-eyebrow">MAKE IT YOURS</span><h2 id="spin-settings-title">Challenge settings</h2></div>
            <Target size={19} className="spin-panel-icon" />
          </header>
          <div className="spin-settings-form">
            <label>
              <span>Subject</span>
              <select value={subject} onChange={event => setSubject(event.target.value)} disabled={!canSpin}>
                {subjects.map(value => <option key={value}>{value}</option>)}
              </select>
            </label>
            <label>
              <span>Class or grade <small>Optional</small></span>
              <input value={grade} onChange={event => setGrade(event.target.value)} maxLength={40} placeholder="Only if you want to add it" disabled={!canSpin} />
            </label>
            <label>
              <span>Topic <small>Optional</small></span>
              <input value={topic} onChange={event => setTopic(event.target.value)} maxLength={120} placeholder="e.g. Fractions, ecosystems" disabled={!canSpin} />
            </label>
            <label>
              <span>Difficulty</span>
              <select value={difficulty} onChange={event => setDifficulty(event.target.value)} disabled={!canSpin}>
                {difficulties.map(value => <option key={value}>{value}</option>)}
              </select>
            </label>
            <label>
              <span>Study category</span>
              <select value={categoryChoice} onChange={event => setCategoryChoice(event.target.value)} disabled={!canSpin}>
                <option value="random">Surprise me — any category</option>
                {SPIN_CATEGORIES.map(category => <option key={category.id} value={category.id}>{category.label}</option>)}
              </select>
            </label>
            <div className="spin-settings-row">
              <label>
                <span>Questions</span>
                <select value={questionCount} onChange={event => setQuestionCount(Number(event.target.value))} disabled={!canSpin}>
                  {[1, 2, 3, 4, 5].map(value => <option key={value} value={value}>{value}</option>)}
                </select>
              </label>
              <label>
                <span>Time limit</span>
                <select value={timeLimit} onChange={event => setTimeLimit(Number(event.target.value))} disabled={!canSpin}>
                  <option value={0}>No timer</option>
                  <option value={120}>2 minutes</option>
                  <option value={300}>5 minutes</option>
                  <option value={600}>10 minutes</option>
                </select>
              </label>
            </div>
          </div>
          <div className="spin-scoring-note">
            <Award size={16} />
            <p><strong>Earn points for correct answers:</strong> Easy {POINTS_BY_DIFFICULTY.Easy}, Medium {POINTS_BY_DIFFICULTY.Medium}, Hard {POINTS_BY_DIFFICULTY.Hard}. Complete every question to receive points. Daily Spin adds 25 points once per local day.</p>
          </div>
          {phase !== 'active' && phase !== 'spinning' && phase !== 'loading' && phase !== 'finishing' && (
            <button type="button" className="spin-start-button" onClick={() => spin(false)} disabled={!canSpin}>
              <RotateCcw size={17} /> Spin for a challenge
            </button>
          )}
        </section>
      </div>

      {showLandingReveal && winner && (
        <section className="spin-landed-panel" role="status" aria-live="polite">
          <SpinConfetti />
          <span className="spin-landed-icon"><Sparkles size={22} /></span>
          <div>
            <span className="spin-section-eyebrow">THE WHEEL CHOSE</span>
            <h2>You landed on {SPIN_CATEGORIES.find(category => category.id === winner)?.label}!</h2>
            <p>{phase === 'loading' ? 'Your study challenge is being prepared…' : 'Your selected study category.'}</p>
          </div>
        </section>
      )}

      {(phase === 'loading' || phase === 'finishing') && (
        <section className="spin-challenge-panel spin-loading-panel" role="status">
          <LoaderCircle size={24} className="spin-wheel-loader" />
          <div>
            <strong>{phase === 'finishing' ? 'Saving your challenge result' : `Preparing your ${winner ? SPIN_CATEGORIES.find(item => item.id === winner)?.label.toLowerCase() : 'study'} challenge`}</strong>
            <p>{phase === 'finishing' ? 'Your completion, answers, and points are being saved.' : 'StudyMate is creating questions for your selected subject and difficulty.'}</p>
          </div>
        </section>
      )}

      {phase === 'active' && challenge && currentQuestion && (
        <section className="spin-challenge-panel" aria-labelledby="spin-challenge-title">
          <header className="spin-challenge-header">
            <div className="spin-challenge-category">
              {(() => {
                const Icon = categoryIcons[challenge.category.id]
                return <span><Icon size={19} /></span>
              })()}
              <div><span className="spin-section-eyebrow">{challenge.category.label}</span><h2 id="spin-challenge-title">{challenge.title}</h2></div>
            </div>
            <div className="spin-challenge-tools">
              {challenge.isDaily && <span className="spin-daily-tag"><Sparkles size={13} /> Daily challenge</span>}
              {remainingSeconds !== null && <span className={`spin-timer ${remainingSeconds <= 30 ? 'is-low' : ''}`}><Timer size={15} />{formatDuration(remainingSeconds)}</span>}
              <button type="button" onClick={endChallenge} className="spin-end-button"><X size={15} /> End</button>
            </div>
          </header>
          <div className="spin-question-progress">
            <span>Question {questionIndex + 1} of {challenge.questions.length}</span>
            <div role="progressbar" aria-label="Challenge question progress" aria-valuenow={questionIndex + 1} aria-valuemin={0} aria-valuemax={challenge.questions.length}>
              <span style={{ width: `${((questionIndex + 1) / challenge.questions.length) * 100}%` }} />
            </div>
            <small>{questionResults.filter(item => item.isCorrect).length} correct so far</small>
          </div>
          <div className="spin-question-card">
            <span className="spin-question-topic">{challenge.subject}{grade ? ` · ${grade}` : ''} · {currentQuestion.difficulty}</span>
            <h3>{currentQuestion.prompt}</h3>
            <form onSubmit={submitAnswer}>
              {answerOptions.length ? (
                <div className="spin-answer-options" role="radiogroup" aria-label="Answer choices">
                  {answerOptions.map(option => (
                    <label className={`spin-answer-option ${answer === option.id ? 'selected' : ''}`} key={option.id}>
                      <input type="radio" name="spin-answer" value={option.id} checked={answer === option.id} onChange={event => setAnswer(event.target.value)} disabled={Boolean(answerFeedback) || evaluating} />
                      <span className="spin-option-letter">{option.id}</span><span>{option.text}</span>
                    </label>
                  ))}
                </div>
              ) : (
                <label className="spin-open-answer">
                  <span>Your answer</span>
                  <textarea value={answer} onChange={event => setAnswer(event.target.value)} maxLength={2000} placeholder="Explain your thinking in your own words..." rows={4} disabled={Boolean(answerFeedback) || evaluating} />
                </label>
              )}
              {answerFeedback && (
                <div className={`spin-answer-feedback ${answerFeedback.isCorrect ? 'correct' : 'incorrect'}`} role="status">
                  <strong>{answerFeedback.isCorrect ? 'Correct!' : 'Let’s review that.'}</strong>
                  <p>{answerFeedback.feedback}</p>
                  <small>{answerFeedback.explanation}</small>
                </div>
              )}
              {!answerFeedback ? (
                <button className="spin-submit-answer" type="submit" disabled={!answer.trim() || evaluating}>
                  {evaluating ? <LoaderCircle size={17} className="spin-wheel-loader" /> : <Check size={17} />}
                  {evaluating ? 'Checking answer…' : 'Submit answer'}
                </button>
              ) : (
                <button className="spin-submit-answer" type="button" onClick={moveToNextQuestion}>
                  {questionIndex + 1 === challenge.questions.length ? 'Complete challenge' : 'Next question'} <ChevronRight size={17} />
                </button>
              )}
            </form>
          </div>
        </section>
      )}

      {phase === 'unavailable' && (
        <section className="spin-challenge-panel spin-unavailable-panel" role="status">
          <span className="spin-unavailable-icon"><Layers size={22} /></span>
          <div><span className="spin-section-eyebrow">FLASHCARD ROUND</span><h2>Flashcard decks aren’t connected yet</h2><p>This project does not have a flashcard deck table or working Flashcards feature to draw your cards from. No sample cards were created.</p></div>
          <button type="button" className="spin-start-button" onClick={() => spin(false)} disabled={!canSpin}><RotateCcw size={16} /> Spin again</button>
        </section>
      )}

      {phase === 'error' && (
        <section className="spin-challenge-panel spin-unavailable-panel" role="alert">
          <span className="spin-unavailable-icon"><AlertCircle size={22} /></span>
          <div><span className="spin-section-eyebrow">{winner ? SPIN_CATEGORIES.find(item => item.id === winner)?.label : 'STUDY CHALLENGE'}</span><h2>Your challenge couldn’t be prepared</h2><p>{pageError || 'The secure AI service is unavailable. No questions were fabricated.'}</p></div>
          <button type="button" className="spin-start-button" onClick={() => spin(false)} disabled={!canSpin}><RotateCcw size={16} /> Try another spin</button>
        </section>
      )}

      {phase === 'complete' && challenge && (
        <section className={`spin-challenge-panel spin-result-panel ${finalStatus === 'completed' && questionResults.some(item => item.isCorrect) ? 'has-success' : ''}`} role="status">
          <span className="spin-result-icon">{finalStatus === 'completed' ? <Trophy size={23} /> : <Clock3 size={23} />}</span>
          <div className="spin-result-copy">
            <span className="spin-section-eyebrow">{challenge.isDaily ? 'DAILY STUDY CHALLENGE' : 'CHALLENGE RESULT'}</span>
            <h2>{challenge.title}</h2>
            <p>
              {finalStatus === 'completed'
                ? `You answered ${questionResults.filter(item => item.isCorrect).length} of ${challenge.questions.length} correctly.`
                : finalStatus === 'timed_out'
                  ? `Time ran out. ${questionResults.length} of ${challenge.questions.length} questions were submitted; incomplete challenges earn no points.`
                  : `You ended this challenge early. ${questionResults.length} of ${challenge.questions.length} questions were submitted.`}
            </p>
            <div className="spin-result-stats">
              <span><strong>{finalPoints ?? 0}</strong> points</span>
              <span><strong>{questionResults.filter(item => item.isCorrect).length}/{challenge.questions.length}</strong> correct</span>
              <span><strong>{formatDuration(elapsedSeconds)}</strong> time</span>
              {dailyClaimed && <span><strong>+25</strong> daily bonus</span>}
            </div>
          </div>
          <button type="button" className="spin-start-button" onClick={() => spin(false)} disabled={!canSpin}><RotateCcw size={16} /> Spin again</button>
        </section>
      )}

      <section className="spin-history-panel" ref={historyRef} aria-labelledby="spin-history-title">
        <header className="spin-panel-heading">
          <div><span className="spin-section-eyebrow">YOUR STUDY JOURNEY</span><h2 id="spin-history-title">Study history</h2></div>
          <span className="spin-history-count">{historyLoading ? 'Loading…' : historyReady ? `${historyCount ?? history.length} saved spins` : 'Not connected'}</span>
        </header>
        <p className="spin-history-description">{historyDescription}</p>
        {historyLoading ? (
          <div className="spin-history-loading" role="status"><LoaderCircle size={18} className="spin-wheel-loader" /> Loading your study activity…</div>
        ) : historyReady && history.length ? (
          <div className="spin-history-list">
            {history.slice(0, 40).map(item => {
              const category = SPIN_CATEGORIES.find(value => value.id === item.category)
              const Icon = categoryIcons[item.category] || CircleHelp
              const isExpanded = expandedHistoryId === item.id
              return (
                <article className="spin-history-item" key={item.id}>
                  <span className="spin-history-icon"><Icon size={18} /></span>
                  <div className="spin-history-main">
                    <strong>{item.challenge_title || category?.label || 'Study challenge'}</strong>
                    <span>{category?.label || item.category} · {item.subject} · {formatDate(item.created_at)}</span>
                    <small className={`spin-history-status status-${item.status}`}>{item.status.replace('_', ' ')}</small>
                  </div>
                  <div className="spin-history-score">
                    <strong>{item.score} pts</strong>
                    <span>{item.correct_answers}/{item.questions_attempted} correct · {formatDuration(item.duration_seconds)}</span>
                  </div>
                  <button type="button" className="spin-history-review" aria-expanded={isExpanded} onClick={() => setExpandedHistoryId(isExpanded ? '' : item.id)}>
                    {isExpanded ? 'Close' : 'Review'} <ChevronRight size={15} />
                  </button>
                  {isExpanded && (
                    <div className="spin-history-detail">
                      <strong>{category?.label || 'Study challenge'} · {item.difficulty}</strong>
                      <p>{item.challenge_prompt || 'This spin did not produce a saved question.'}</p>
                      {item.daily_bonus_points > 0 && <small>Includes {item.daily_bonus_points} daily reward points.</small>}
                    </div>
                  )}
                </article>
              )
            })}
          </div>
        ) : historyReady ? (
          <div className="spin-history-empty">
            <span><History size={21} /></span><strong>No spins yet</strong>
            <p>Your completed study challenges and results will appear here.</p>
          </div>
        ) : (
          <div className="spin-history-empty">
            <span><AlertCircle size={21} /></span><strong>History is waiting for setup</strong>
            <p>Apply the proposed Spin &amp; Study migration to save challenge results and track daily rewards.</p>
          </div>
        )}
      </section>
      <p className="spin-footer-note"><Sparkles size={13} /> AI-generated questions are checked for structure and answer keys, but can still contain mistakes. Verify important material with your course resources.</p>
    </div>
  )
}
