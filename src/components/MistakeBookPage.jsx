import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import {
  AlertCircle, ArrowUpWideNarrow, BookOpen, BookX,
  Check, CheckCircle2, ChevronDown, ChevronRight, Clock3,
  Filter, LoaderCircle, Pencil, Plus, RefreshCw, Search, Sparkles,
  Target, Trash2, Trophy, X,
} from 'lucide-react'
import { supabase } from '../auth/supabase'
import { navigateTo } from '../routing'
import { gradePracticeAnswer } from '../services/practiceZone'
import {
  createMistakeBookId, createEmptyMistakeBookData, deleteMistakeBookItem,
  getMistakeAttempts, loadMistakeBookData, markMistakeBookItemMastered,
  MISTAKE_CATEGORIES, MISTAKE_STATUSES, readMistakeBookLocalData,
  recordMistakeBookEvent, setMistakeBookReviewLater,
  updateMistakeBookItem,
} from '../services/mistakeBook'

const MarkdownMessage = lazy(() => import('./AIMessageRenderer'))
const sourceLabels = {
  practice_zone: 'Practice Zone',
  question_of_the_day: 'Question of the Day',
  spin_study: 'Spin & Study',
  ai_studio: 'AI Studio',
  manual: 'Added manually',
}
const statusLabels = Object.fromEntries(MISTAKE_STATUSES.map(status => [status.value, status.label]))

function readableAnswer(question, answer) {
  if (Array.isArray(answer)) {
    return answer.map(value => question?.options?.find(option => option.id === value)?.text || value).join(', ')
  }
  const option = question?.options?.find(value => value.id === answer)
  return option ? `${option.id}. ${option.text}` : String(answer ?? '')
}

function questionForGrading(item, snapshot = item.questionData) {
  if (snapshot?.type === 'multiple_choice') {
    return { ...snapshot, answer: snapshot.answer || snapshot.correctAnswer }
  }
  if (snapshot?.type === 'true_false') {
    return { ...snapshot, answer: snapshot.answer || snapshot.correctAnswer }
  }
  return snapshot || {
    type: 'long_answer',
    prompt: item.question,
    answer: item.correctAnswer,
    gradingCriteria: `${item.correctAnswer}${item.explanation ? `\n${item.explanation}` : ''}`,
    options: [],
    correctAnswers: [],
    acceptableAnswers: [],
  }
}

function answerValueFor(question, value) {
  if (question.type === 'multiple_select') return Array.isArray(value) ? value : []
  return value ?? ''
}

function getSourceDocumentIds(item) {
  const ids = item?.sourceDetails?.documentIds
  return Array.isArray(ids) ? ids.filter(id => typeof id === 'string') : []
}

async function callMistakeAI(action, payload) {
  if (!supabase) throw new Error('The secure StudyMate AI service is not configured.')
  const { data, error } = await supabase.functions.invoke('ai-chat', { body: { action, ...payload } })
  if (error) {
    if (error.context && typeof error.context.clone === 'function') {
      let response
      try {
        response = await error.context.clone().json()
      } catch {
        response = null
      }
      if (typeof response?.error === 'string') throw new Error(response.error)
    }
    throw new Error(error.message || 'The secure StudyMate AI service could not be reached.')
  }
  if (typeof data?.error === 'string') throw new Error(data.error)
  return data
}

function dateLabel(value) {
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? 'Date unavailable'
    : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

function MistakeCard({ item, attempts, layout, onDetails, onRetry, onUnderstand, onSimilar, onEdit, onDelete, onReviewLater, onMaster }) {
  const category = MISTAKE_CATEGORIES.find(option => option.value === item.mistakeCategory)?.label
  const canMaster = item.correctAttemptStreak >= 2 && item.reviewStatus !== 'mastered'
  return (
    <article className={`mb-card ${layout === 'list' ? 'is-list' : ''}`}>
      <header className="mb-card-topline">
        <span className="mb-subject">{item.subject || 'Unspecified subject'}</span>
        <span className={`mb-status is-${item.reviewStatus}`}>{statusLabels[item.reviewStatus] || 'Needs review'}</span>
      </header>
      <h3>{item.question}</h3>
      <div className="mb-card-meta">
        {item.topic && <span>{item.topic}</span>}
        <span>{item.difficulty}</span>
        <span>{sourceLabels[item.sourceActivity] || 'Study activity'}</span>
        {category && <span>{category}</span>}
      </div>
      <div className="mb-answer-pair">
        <p><small>Your answer</small><span>{item.incorrectAnswer}</span></p>
        <p><small>Correct answer</small><span>{item.correctAnswer}</span></p>
      </div>
      <footer className="mb-card-footer">
        <span><Clock3 size={13} /> {dateLabel(item.lastAttemptedAt)} · {attempts.length || item.attemptCount} attempt{(attempts.length || item.attemptCount) === 1 ? '' : 's'}</span>
        <div className="mb-card-actions">
          <button type="button" onClick={() => onDetails(item)} aria-label={`View details for ${item.question}`} title="View details"><ChevronRight size={16} /></button>
          <button type="button" onClick={() => onRetry(item)} aria-label={`Try again: ${item.question}`} title="Try again"><RefreshCw size={15} /></button>
          {item.sourceActivity === 'manual' && <button type="button" onClick={() => onEdit(item)} aria-label={`Edit ${item.question}`} title="Edit"><Pencil size={15} /></button>}
          <button type="button" onClick={() => onUnderstand(item)} aria-label={`Understand ${item.question}`} title="Understand this mistake"><Sparkles size={15} /></button>
          <button type="button" onClick={() => onSimilar(item)} aria-label={`Practise a similar question to ${item.question}`} title="Similar question"><Target size={15} /></button>
          {canMaster && <button type="button" onClick={() => onMaster(item)} aria-label={`Mark ${item.question} mastered`} title="Mark mastered"><Trophy size={15} /></button>}
          {item.reviewStatus !== 'needs_review' && item.reviewStatus !== 'mastered' && <button type="button" onClick={() => onReviewLater(item)} aria-label={`Review ${item.question} later`} title="Review later"><ChevronDown size={15} /></button>}
          <button type="button" onClick={() => onDelete(item)} aria-label={`Delete ${item.question}`} title="Delete"><Trash2 size={15} /></button>
        </div>
      </footer>
    </article>
  )
}

function AnswerControl({ question, value, disabled, onChange }) {
  if (Array.isArray(question?.options) && question.options.length) {
    if (question.type === 'multiple_select') {
      const selected = Array.isArray(value) ? value : []
      return (
        <div className="mb-answer-options">
          {question.options.map(option => (
            <label key={option.id} className={selected.includes(option.id) ? 'is-selected' : ''}>
              <input
                type="checkbox"
                checked={selected.includes(option.id)}
                disabled={disabled}
                onChange={() => onChange(selected.includes(option.id)
                  ? selected.filter(value => value !== option.id)
                  : [...selected, option.id])}
              />
              <span>{option.text}</span>
            </label>
          ))}
        </div>
      )
    }
    return (
      <div className="mb-answer-options">
        {question.options.map(option => (
          <label key={option.id} className={value === option.id ? 'is-selected' : ''}>
            <input type="radio" name="mistake-retry-answer" value={option.id} checked={value === option.id} disabled={disabled} onChange={() => onChange(option.id)} />
            <span>{option.text}</span>
          </label>
        ))}
      </div>
    )
  }
  return (
    <label className="mb-answer-input">
      <span>Your answer</span>
      <textarea rows={4} maxLength={4000} value={value || ''} disabled={disabled} onChange={event => onChange(event.target.value)} />
    </label>
  )
}

function MistakeForm({ initial, onSave, onCancel, saving, error }) {
  const [draft, setDraft] = useState(() => ({
    subject: initial?.subject || '',
    topic: initial?.topic || '',
    question: initial?.question || '',
    incorrectAnswer: initial?.incorrectAnswer || '',
    correctAnswer: initial?.correctAnswer || '',
    explanation: initial?.explanation || '',
    difficulty: initial?.difficulty || 'Medium',
    mistakeCategory: initial?.mistakeCategory || '',
    notes: initial?.notes || '',
  }))
  const change = (field, value) => setDraft(current => ({ ...current, [field]: value }))
  return (
    <form className="mb-form" onSubmit={event => { event.preventDefault(); onSave(draft) }}>
      <label><span>Subject *</span><input maxLength={120} value={draft.subject} onChange={event => change('subject', event.target.value)} required /></label>
      <label><span>Topic</span><input maxLength={200} value={draft.topic} onChange={event => change('topic', event.target.value)} /></label>
      <label className="mb-span-all"><span>Question *</span><textarea rows={3} maxLength={4000} value={draft.question} onChange={event => change('question', event.target.value)} required /></label>
      <label><span>My incorrect answer *</span><textarea rows={2} maxLength={4000} value={draft.incorrectAnswer} onChange={event => change('incorrectAnswer', event.target.value)} required /></label>
      <label><span>Correct answer *</span><textarea rows={2} maxLength={4000} value={draft.correctAnswer} onChange={event => change('correctAnswer', event.target.value)} required /></label>
      <label><span>Difficulty</span><select value={draft.difficulty} onChange={event => change('difficulty', event.target.value)}><option>Easy</option><option>Medium</option><option>Hard</option><option>Mixed</option></select></label>
      <label><span>Mistake category</span><select value={draft.mistakeCategory} onChange={event => change('mistakeCategory', event.target.value)}><option value="">Not specified</option>{MISTAKE_CATEGORIES.map(category => <option key={category.value} value={category.value}>{category.label}</option>)}</select></label>
      <label className="mb-span-all"><span>Explanation</span><textarea rows={3} maxLength={5000} value={draft.explanation} onChange={event => change('explanation', event.target.value)} /></label>
      <label className="mb-span-all"><span>Optional notes</span><textarea rows={2} maxLength={3000} value={draft.notes} onChange={event => change('notes', event.target.value)} /></label>
      {error && <p className="mb-error mb-span-all" role="alert"><AlertCircle size={15} />{error}</p>}
      <footer className="mb-modal-actions mb-span-all">
        <button type="button" className="mb-button mb-button-secondary" onClick={onCancel}>Cancel</button>
        <button type="submit" className="mb-button mb-button-primary" disabled={saving}>{saving ? <LoaderCircle className="mb-spinner" size={16} /> : <Check size={16} />}{saving ? 'Saving…' : initial ? 'Save changes' : 'Save mistake'}</button>
      </footer>
    </form>
  )
}

export default function MistakeBookPage({ user }) {
  const userId = user?.id || ''
  const [now] = useState(() => Date.now())
  const [data, setData] = useState(createEmptyMistakeBookData)
  const [loading, setLoading] = useState(Boolean(userId))
  const [syncError, setSyncError] = useState(() => userId ? '' : 'Sign in to open your private Mistake Book.')
  const [notice, setNotice] = useState('')
  const [search, setSearch] = useState('')
  const [subjectFilter, setSubjectFilter] = useState('')
  const [topicFilter, setTopicFilter] = useState('')
  const [difficultyFilter, setDifficultyFilter] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [sourceFilter, setSourceFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [sortBy, setSortBy] = useState('recent')
  const [layout, setLayout] = useState('grid')
  const [reviewMode, setReviewMode] = useState(false)
  const [formMode, setFormMode] = useState('')
  const [formItem, setFormItem] = useState(null)
  const [formSaving, setFormSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [detailItemId, setDetailItemId] = useState('')
  const [deleteCandidate, setDeleteCandidate] = useState(null)
  const [activeRetryId, setActiveRetryId] = useState('')
  const [retryValue, setRetryValue] = useState('')
  const [retryFeedback, setRetryFeedback] = useState(null)
  const [retryError, setRetryError] = useState('')
  const [retryLoading, setRetryLoading] = useState(false)
  const [similarQuestion, setSimilarQuestion] = useState(null)
  const [similarValue, setSimilarValue] = useState('')
  const [similarFeedback, setSimilarFeedback] = useState(null)
  const [similarLoading, setSimilarLoading] = useState(false)
  const [aiItemId, setAiItemId] = useState('')
  const [aiText, setAiText] = useState('')
  const [aiError, setAiError] = useState('')
  const [aiLoading, setAiLoading] = useState(false)
  const [followUp, setFollowUp] = useState('')
  const [followUpLoading, setFollowUpLoading] = useState(false)

  useEffect(() => {
    let active = true
    async function load() {
      try {
        const result = await loadMistakeBookData(userId)
        if (!active) return
        setData(result.data)
        setSyncError(result.error?.message || '')
      } catch (error) {
        if (!active) return
        setSyncError(error instanceof Error ? error.message : 'Mistake Book data could not be loaded.')
      } finally {
        if (active) setLoading(false)
      }
    }
    if (!userId) {
      return () => { active = false }
    }
    load()
    return () => { active = false }
  }, [userId])

  const items = useMemo(() => data.items || [], [data.items])
  const attempts = useMemo(() => data.attempts || [], [data.attempts])
  const subjects = [...new Set(items.map(item => item.subject).filter(Boolean))].sort((a, b) => a.localeCompare(b))
  const topics = [...new Set(items.map(item => item.topic).filter(Boolean))].sort((a, b) => a.localeCompare(b))
  const repeatedCount = items.filter(item => item.attemptCount > 1).length
  const masteredCount = items.filter(item => item.reviewStatus === 'mastered').length
  const reviewCount = items.length - masteredCount
  const improvement = useMemo(() => {
    const recent = attempts.filter(attempt => now - Date.parse(attempt.createdAt) <= 7 * 86400000)
    const previous = attempts.filter(attempt => {
      const age = now - Date.parse(attempt.createdAt)
      return age > 7 * 86400000 && age <= 14 * 86400000
    })
    if (!recent.length || !previous.length) return null
    return Math.round((recent.filter(attempt => attempt.isCorrect).length / recent.length
      - previous.filter(attempt => attempt.isCorrect).length / previous.length) * 100)
  }, [attempts, now])
  const filteredItems = useMemo(() => {
    const query = search.trim().toLocaleLowerCase()
    const result = items.filter(item => {
      const text = `${item.question} ${item.subject} ${item.topic} ${item.incorrectAnswer} ${item.correctAnswer} ${item.notes}`.toLocaleLowerCase()
      return (!query || text.includes(query))
        && (!subjectFilter || item.subject === subjectFilter)
        && (!topicFilter || item.topic === topicFilter)
        && (!difficultyFilter || item.difficulty === difficultyFilter)
        && (!categoryFilter || item.mistakeCategory === categoryFilter)
        && (!sourceFilter || item.sourceActivity === sourceFilter)
        && (!statusFilter || item.reviewStatus === statusFilter)
        && (!reviewMode || item.reviewStatus !== 'mastered')
    }).sort((left, right) => {
      if (sortBy === 'oldest') return Date.parse(left.firstRecordedAt) - Date.parse(right.firstRecordedAt)
      if (sortBy === 'repeated') return right.attemptCount - left.attemptCount || Date.parse(right.lastAttemptedAt) - Date.parse(left.lastAttemptedAt)
      if (sortBy === 'review') return Number(right.reviewStatus !== 'mastered') - Number(left.reviewStatus !== 'mastered') || Date.parse(right.lastAttemptedAt) - Date.parse(left.lastAttemptedAt)
      if (sortBy === 'mastered') return Number(right.reviewStatus === 'mastered') - Number(left.reviewStatus === 'mastered') || Date.parse(right.lastAttemptedAt) - Date.parse(left.lastAttemptedAt)
      return Date.parse(right.lastAttemptedAt) - Date.parse(left.lastAttemptedAt)
    })
    return result
  }, [items, search, subjectFilter, topicFilter, difficultyFilter, categoryFilter, sourceFilter, statusFilter, sortBy, reviewMode])

  function refreshLocal() {
    const latest = readMistakeBookLocalData(userId)
    setData(latest)
  }

  async function saveManual(draft) {
    const now = new Date().toISOString()
    if (formItem) {
      setFormSaving(true)
      setFormError('')
      try {
        const result = await updateMistakeBookItem(userId, formItem.id, {
          ...draft,
          questionType: 'long_answer',
          questionData: {
            type: 'long_answer',
            prompt: draft.question,
            answer: draft.correctAnswer,
            gradingCriteria: `${draft.correctAnswer}${draft.explanation ? `\n${draft.explanation}` : ''}`,
            options: [],
            correctAnswers: [],
            acceptableAnswers: [],
          },
        })
        refreshLocal()
        if (result.error) setSyncError(`Saved in this browser, but could not sync: ${result.error.message}`)
        else setSyncError('')
        setNotice('Manual mistake updated.')
        setFormMode('')
        setFormItem(null)
      } catch (error) {
        setFormError(error instanceof Error ? error.message : 'The mistake could not be updated.')
      } finally {
        setFormSaving(false)
      }
      return
    }

    setFormSaving(true)
    setFormError('')
    const item = {
      id: createMistakeBookId(),
      sourceActivity: 'manual',
      sourceDetails: {},
      subject: draft.subject.trim(),
      topic: draft.topic.trim(),
      question: draft.question.trim(),
      questionType: 'long_answer',
      questionData: {
        type: 'long_answer',
        prompt: draft.question.trim(),
        answer: draft.correctAnswer.trim(),
        gradingCriteria: `${draft.correctAnswer.trim()}${draft.explanation.trim() ? `\n${draft.explanation.trim()}` : ''}`,
        options: [],
        correctAnswers: [],
        acceptableAnswers: [],
      },
      incorrectAnswer: draft.incorrectAnswer.trim(),
      correctAnswer: draft.correctAnswer.trim(),
      explanation: draft.explanation.trim(),
      difficulty: draft.difficulty,
      mistakeCategory: draft.mistakeCategory,
      notes: draft.notes.trim(),
      firstRecordedAt: now,
      createdAt: now,
    }
    try {
      const result = await recordMistakeBookEvent(userId, item, {
        id: createMistakeBookId(),
        submittedAnswer: item.incorrectAnswer,
        isCorrect: false,
        attemptType: 'original',
        questionSnapshot: item.questionData,
        createdAt: now,
      })
      refreshLocal()
      if (result.error) setSyncError(`Saved in this browser, but could not sync: ${result.error.message}`)
      else setSyncError('')
      setNotice('Mistake added to your personal review list.')
      setFormMode('')
      setFormItem(null)
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'The mistake could not be saved.')
    } finally {
      setFormSaving(false)
    }
  }

  async function submitRetry(item, question = questionForGrading(item), answer = retryValue, attemptType = 'retry') {
    const hasAnswer = Array.isArray(answer) ? answer.length > 0 : Boolean(String(answer ?? '').trim())
    if (!hasAnswer) {
      setRetryError('Enter or select an answer first.')
      return
    }
    setRetryLoading(true)
    setRetryError('')
    setRetryFeedback(null)
    try {
      let isCorrect = gradePracticeAnswer(question, answer)
      let feedback = ''
      if (isCorrect === null) {
        const data = await callMistakeAI('evaluate-study-answer', {
          question: {
            type: 'open_ended',
            prompt: question.prompt || item.question,
            answer: question.answer || item.correctAnswer,
            gradingCriteria: question.gradingCriteria || `${item.correctAnswer}\n${item.explanation}`,
          },
          studentAnswer: String(answer),
        })
        if (typeof data?.isCorrect !== 'boolean') throw new Error('The answer evaluator returned an invalid result.')
        isCorrect = data.isCorrect
        feedback = typeof data.feedback === 'string' ? data.feedback : ''
      } else {
        feedback = isCorrect ? 'That is correct. Keep building on this progress.' : 'Not quite yet. Compare your steps with the solution.'
      }
      const result = await recordMistakeBookEvent(userId, item, {
        id: createMistakeBookId(),
        submittedAnswer: readableAnswer(question, answer),
        isCorrect,
        attemptType,
        feedback,
        questionSnapshot: question,
      })
      refreshLocal()
      if (result.error) setSyncError(`Your attempt is saved in this browser, but could not sync: ${result.error.message}`)
      else setSyncError('')
      setRetryFeedback({ isCorrect, feedback })
      setNotice(isCorrect ? 'Correct retry recorded. Great progress!' : 'Retry recorded. Keep this concept on your review list.')
    } catch (error) {
      setRetryError(error instanceof Error ? error.message : 'The answer could not be checked.')
    } finally {
      setRetryLoading(false)
    }
  }

  async function generateSimilar(item) {
    setActiveRetryId(item.id)
    setSimilarQuestion(null)
    setSimilarValue('')
    setSimilarFeedback(null)
    setRetryError('')
    setSimilarLoading(true)
    try {
      const response = await callMistakeAI('generate-similar-mistake-question', {
        mistake: {
          question: item.question,
          questionData: item.questionData,
          correctAnswer: item.correctAnswer,
          explanation: item.explanation,
          sourceDetails: item.sourceDetails,
          subject: item.subject,
          topic: item.topic,
          difficulty: item.difficulty,
        },
        documentIds: getSourceDocumentIds(item),
      })
      if (!response?.question || typeof response.question.prompt !== 'string') {
        throw new Error('The AI returned an incomplete similar question.')
      }
      setSimilarQuestion({ ...response.question, id: createMistakeBookId() })
    } catch (error) {
      setRetryError(error instanceof Error ? error.message : 'A similar question could not be generated.')
    } finally {
      setSimilarLoading(false)
    }
  }

  async function submitSimilar(item) {
    const question = similarQuestion
    const answer = similarValue
    const hasAnswer = Array.isArray(answer) ? answer.length > 0 : Boolean(String(answer ?? '').trim())
    if (!question || !hasAnswer) {
      setRetryError('Enter or select an answer first.')
      return
    }
    setRetryLoading(true)
    setRetryError('')
    setSimilarFeedback(null)
    try {
      let isCorrect = gradePracticeAnswer(question, answer)
      let feedback = ''
      if (isCorrect === null) {
        const response = await callMistakeAI('evaluate-study-answer', {
          question: {
            type: 'open_ended',
            prompt: question.prompt,
            answer: question.answer,
            gradingCriteria: question.gradingCriteria,
          },
          studentAnswer: String(answer),
        })
        if (typeof response?.isCorrect !== 'boolean') throw new Error('The answer evaluator returned an invalid result.')
        isCorrect = response.isCorrect
        feedback = response.feedback || ''
      } else {
        feedback = isCorrect ? 'Correct. You applied the same concept successfully.' : 'Not quite. Review the original explanation and try again later.'
      }
      const result = await recordMistakeBookEvent(userId, item, {
        id: createMistakeBookId(),
        submittedAnswer: readableAnswer(question, answer),
        isCorrect,
        attemptType: 'similar',
        feedback,
        questionSnapshot: question,
      })
      refreshLocal()
      if (result.error) setSyncError(`Your practice attempt is saved in this browser, but could not sync: ${result.error.message}`)
      else setSyncError('')
      setSimilarFeedback({ isCorrect, feedback })
      setNotice('Similar-question attempt recorded.')
    } catch (error) {
      setRetryError(error instanceof Error ? error.message : 'The similar answer could not be checked.')
    } finally {
      setRetryLoading(false)
    }
  }

  async function openUnderstanding(item, simplify = false, previous = '') {
    setAiItemId(item.id)
    setAiError('')
    setAiLoading(!previous)
    setFollowUpLoading(Boolean(previous))
    try {
      const response = await callMistakeAI('explain-mistake', {
        mistake: {
          question: item.question,
          studentAnswer: item.incorrectAnswer,
          correctAnswer: item.correctAnswer,
          explanation: item.explanation,
          subject: item.subject,
          topic: item.topic,
          difficulty: item.difficulty,
          notes: item.notes,
          sourceDetails: item.sourceDetails,
        },
        explainSimply: simplify,
        previousExplanation: previous,
        followUp: previous ? followUp.trim() : '',
        documentIds: getSourceDocumentIds(item),
      })
      if (typeof response?.text !== 'string' || !response.text.trim()) throw new Error('The explanation service returned an empty response.')
      setAiText(current => previous ? `${current}\n\n---\n\n**Follow-up:** ${followUp.trim()}\n\n${response.text}` : response.text)
      setFollowUp('')
    } catch (error) {
      setAiError(error instanceof Error ? error.message : 'The mistake could not be explained.')
    } finally {
      setAiLoading(false)
      setFollowUpLoading(false)
    }
  }

  async function removeItem(item) {
    try {
      const result = await deleteMistakeBookItem(userId, item.id)
      refreshLocal()
      setDeleteCandidate(null)
      setDetailItemId('')
      setNotice('Mistake deleted from this review list.')
      if (result.error) setSyncError(`Deleted in this browser, but could not sync: ${result.error.message}`)
      else setSyncError('')
    } catch (error) {
      setSyncError(error instanceof Error ? error.message : 'This mistake could not be deleted.')
    }
  }

  async function masterItem(item) {
    if (!window.confirm('You have answered the original question correctly twice in a row. Mark this concept as mastered?')) return
    try {
      const result = await markMistakeBookItemMastered(userId, item.id)
      refreshLocal()
      if (result.error) setSyncError(`Mastery saved in this browser, but could not sync: ${result.error.message}`)
      else setSyncError('')
      setNotice('Concept marked as mastered. Your mistake and attempt history are retained.')
    } catch (error) {
      setSyncError(error instanceof Error ? error.message : 'This concept could not be marked as mastered.')
    }
  }

  async function reviewLater(item) {
    try {
      const result = await setMistakeBookReviewLater(userId, item.id)
      refreshLocal()
      if (result.error) setSyncError(`Review status saved in this browser, but could not sync: ${result.error.message}`)
      else setSyncError('')
      setNotice('Added back to your review queue.')
    } catch (error) {
      setSyncError(error instanceof Error ? error.message : 'Review status could not be changed.')
    }
  }

  function closeOverlays() {
    setFormMode('')
    setFormItem(null)
    setDetailItemId('')
    setActiveRetryId('')
    setRetryFeedback(null)
    setSimilarQuestion(null)
    setAiItemId('')
    setAiText('')
    setAiError('')
  }

  const detailItem = items.find(item => item.id === detailItemId)
  const retryItem = items.find(item => item.id === activeRetryId)
  const aiItem = items.find(item => item.id === aiItemId)
  const selectedHistory = detailItem ? getMistakeAttempts(data, detailItem.id) : []

  return (
    <div className="mistake-book-page">
      <header className="mb-heading">
        <div>
          <span className="mb-eyebrow"><BookX size={15} /> YOUR PERSONAL LEARNING RECORD</span>
          <h1>Mistake Book</h1>
          <p>Every mistake is a step towards mastery.</p>
        </div>
        <div className="mb-heading-actions">
          <button type="button" className="mb-button mb-button-secondary" onClick={() => { setFormMode('add'); setFormItem(null); setFormError('') }}><Plus size={16} /> Add a Mistake</button>
          <button type="button" className="mb-button mb-button-primary" onClick={() => { setReviewMode(true); setStatusFilter(''); document.getElementById('mb-library')?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }) }}><BookOpen size={16} /> Review My Mistakes</button>
        </div>
      </header>

      <section className="mb-hero" aria-label="Mistake Book introduction">
        <div><span className="mb-eyebrow">LEARN FROM EVERY ATTEMPT</span><h2>Learn from your mistakes.<br />Improve with every attempt.</h2><p>Your answers and progress stay private to your account.</p></div>
        <span className="mb-hero-art" aria-hidden="true"><BookOpen size={54} /><CheckCircle2 size={26} /></span>
      </section>

      {syncError && <p className="mb-sync-message" role="status"><AlertCircle size={15} />{syncError}</p>}
      {notice && <p className="mb-notice" role="status"><CheckCircle2 size={15} />{notice}<button type="button" onClick={() => setNotice('')} aria-label="Dismiss message"><X size={14} /></button></p>}

      <section className="mb-stats" aria-label="Mistake Book overview">
        <article><span><BookX size={18} /></span><small>Total mistakes recorded</small><strong>{loading ? '—' : items.length}</strong></article>
        <article><span><Target size={18} /></span><small>Questions to review</small><strong>{loading ? '—' : reviewCount}</strong></article>
        <article><span><Trophy size={18} /></span><small>Questions mastered</small><strong>{loading ? '—' : masteredCount}</strong></article>
        <article><span><RefreshCw size={18} /></span><small>Repeated mistakes</small><strong>{loading ? '—' : repeatedCount}</strong></article>
        <article><span><ArrowUpWideNarrow size={18} /></span><small>Accuracy change · 7 days</small><strong>{loading ? '—' : improvement === null ? '—' : `${improvement > 0 ? '+' : ''}${improvement}%`}</strong></article>
      </section>

      <section className="mb-library" id="mb-library" aria-labelledby="mb-library-title">
        <header className="mb-section-heading">
          <div><span className="mb-eyebrow"><Filter size={14} /> PERSONAL REVIEW LIBRARY</span><h2 id="mb-library-title">{reviewMode ? 'Mistakes to review' : 'Your saved mistakes'}</h2></div>
          <span>{loading ? 'Loading…' : `${filteredItems.length} shown · ${items.length} total`}</span>
        </header>
        <div className="mb-filter-toolbar">
          <label className="mb-search"><Search size={16} /><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search questions, answers, topics…" /><span className="mb-visually-hidden">Search mistakes</span></label>
          <select aria-label="Filter by subject" value={subjectFilter} onChange={event => setSubjectFilter(event.target.value)}><option value="">All subjects</option>{subjects.map(subject => <option key={subject}>{subject}</option>)}</select>
          <select aria-label="Filter by topic" value={topicFilter} onChange={event => setTopicFilter(event.target.value)}><option value="">All topics</option>{topics.map(topic => <option key={topic}>{topic}</option>)}</select>
          <select aria-label="Filter by difficulty" value={difficultyFilter} onChange={event => setDifficultyFilter(event.target.value)}><option value="">All difficulties</option>{['Easy', 'Medium', 'Hard', 'Mixed'].map(value => <option key={value}>{value}</option>)}</select>
          <select aria-label="Filter by category" value={categoryFilter} onChange={event => setCategoryFilter(event.target.value)}><option value="">All categories</option>{MISTAKE_CATEGORIES.map(category => <option key={category.value} value={category.value}>{category.label}</option>)}</select>
          <select aria-label="Filter by source activity" value={sourceFilter} onChange={event => setSourceFilter(event.target.value)}><option value="">All activities</option>{Object.entries(sourceLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
          <select aria-label="Filter by review status" value={statusFilter} onChange={event => setStatusFilter(event.target.value)}><option value="">All statuses</option>{MISTAKE_STATUSES.map(status => <option key={status.value} value={status.value}>{status.label}</option>)}</select>
          <select aria-label="Sort mistakes" value={sortBy} onChange={event => setSortBy(event.target.value)}>
            <option value="recent">Most recent</option><option value="oldest">Oldest</option><option value="repeated">Most repeated</option><option value="review">Needs review</option><option value="mastered">Recently mastered</option>
          </select>
          <div className="mb-view-toggle" role="group" aria-label="Mistake layout">
            <button type="button" aria-pressed={layout === 'grid'} onClick={() => setLayout('grid')}>Grid</button>
            <button type="button" aria-pressed={layout === 'list'} onClick={() => setLayout('list')}>List</button>
          </div>
          {reviewMode && <button type="button" className="mb-text-button" onClick={() => setReviewMode(false)}>Show all mistakes</button>}
        </div>

        {loading ? (
          <div className="mb-card-grid" aria-label="Loading mistakes">{Array.from({ length: 3 }, (_, index) => <div className="mb-skeleton" key={index}><i /><i /><i /><i /></div>)}</div>
        ) : !items.length ? (
          <div className="mb-empty"><span><BookOpen size={25} /></span><h3>No mistakes recorded yet. That's a great start!</h3><p>When you miss an answer in a supported practice activity, it will be added here automatically.</p><div><button type="button" className="mb-button mb-button-primary" onClick={() => navigateTo('/practice-zone')}><Target size={16} /> Go to Practice Zone</button><button type="button" className="mb-button mb-button-secondary" onClick={() => { setFormMode('add'); setFormItem(null) }}><Plus size={16} /> Add a Mistake</button></div></div>
        ) : filteredItems.length ? (
          <div className={`mb-card-grid ${layout === 'list' ? 'is-list' : ''}`}>
            {filteredItems.map(item => (
              <MistakeCard
                key={item.id}
                item={item}
                attempts={getMistakeAttempts(data, item.id)}
                layout={layout}
                onDetails={selected => setDetailItemId(selected.id)}
                onRetry={selected => { setActiveRetryId(selected.id); setRetryValue(''); setRetryFeedback(null); setRetryError(''); setSimilarQuestion(null) }}
                onUnderstand={selected => { setAiItemId(selected.id); setAiText(''); setAiError(''); setFollowUp(''); void openUnderstanding(selected) }}
                onSimilar={selected => { void generateSimilar(selected) }}
                onEdit={selected => { setFormItem(selected); setFormMode('edit'); setFormError('') }}
                onDelete={selected => setDeleteCandidate(selected)}
                onReviewLater={reviewLater}
                onMaster={masterItem}
              />
            ))}
          </div>
        ) : (
          <div className="mb-empty mb-empty-filtered"><span><Search size={22} /></span><h3>No mistakes match these filters</h3><p>Adjust your search or filters to find another question.</p><button type="button" className="mb-button mb-button-secondary" onClick={() => { setSearch(''); setSubjectFilter(''); setTopicFilter(''); setDifficultyFilter(''); setCategoryFilter(''); setSourceFilter(''); setStatusFilter(''); setReviewMode(false) }}>Clear filters</button></div>
        )}
      </section>

      {formMode && (
        <div className="mb-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) closeOverlays() }}>
          <section className="mb-modal" role="dialog" aria-modal="true" aria-labelledby="mb-form-title">
            <header><div><span className="mb-eyebrow">{formItem ? 'EDIT YOUR RECORD' : 'PERSONAL REVIEW'}</span><h2 id="mb-form-title">{formItem ? 'Edit mistake' : 'Add a Mistake'}</h2></div><button type="button" className="mb-close" onClick={closeOverlays} aria-label="Close form"><X size={18} /></button></header>
            <MistakeForm initial={formItem} onSave={saveManual} onCancel={closeOverlays} saving={formSaving} error={formError} />
          </section>
        </div>
      )}

      {detailItem && (
        <div className="mb-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setDetailItemId('') }}>
          <section className="mb-modal mb-detail-modal" role="dialog" aria-modal="true" aria-labelledby="mb-detail-title">
            <header><div><span className="mb-eyebrow">{sourceLabels[detailItem.sourceActivity] || 'Study activity'} · {statusLabels[detailItem.reviewStatus]}</span><h2 id="mb-detail-title">{detailItem.subject || 'Study question'}</h2></div><button type="button" className="mb-close" onClick={() => setDetailItemId('')} aria-label="Close details"><X size={18} /></button></header>
            <div className="mb-detail-content">
              <h3>{detailItem.question}</h3><p><strong>Topic:</strong> {detailItem.topic || 'Not specified'} · <strong>Difficulty:</strong> {detailItem.difficulty}</p>
              <div className="mb-answer-pair"><p><small>Your incorrect answer</small><span>{detailItem.incorrectAnswer}</span></p><p><small>Correct answer</small><span>{detailItem.correctAnswer}</span></p></div>
              {detailItem.explanation && <p><strong>Explanation:</strong> {detailItem.explanation}</p>}
              {detailItem.notes && <p><strong>Your notes:</strong> {detailItem.notes}</p>}
              <div className="mb-history"><strong>Attempt history</strong>{selectedHistory.length ? selectedHistory.map(attempt => <article key={attempt.id}><span className={attempt.isCorrect ? 'is-correct' : 'is-incorrect'}>{attempt.isCorrect ? 'Correct' : 'Review'}</span><small>{dateLabel(attempt.createdAt)} · {attempt.attemptType}</small><p>{attempt.submittedAnswer}</p>{attempt.feedback && <small>{attempt.feedback}</small>}</article>) : <p>No attempts have been recorded.</p>}</div>
            </div>
            <footer className="mb-modal-actions"><button type="button" className="mb-button mb-button-secondary" onClick={() => setDetailItemId('')}>Close</button><button type="button" className="mb-button mb-button-primary" onClick={() => { setDetailItemId(''); setActiveRetryId(detailItem.id); setRetryValue(''); setRetryError(''); setRetryFeedback(null) }}><RefreshCw size={15} /> Try Again</button></footer>
          </section>
        </div>
      )}

      {retryItem && (
        <div className="mb-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setActiveRetryId('') }}>
          <section className="mb-modal mb-action-modal" role="dialog" aria-modal="true" aria-labelledby="mb-retry-title">
            <header><div><span className="mb-eyebrow">REVISIT THIS QUESTION</span><h2 id="mb-retry-title">Try Again</h2></div><button type="button" className="mb-close" onClick={() => setActiveRetryId('')} aria-label="Close retry"><X size={18} /></button></header>
            {!similarQuestion ? (
              <>
                <h3>{retryItem.question}</h3>
                {similarLoading && <p className="mb-loading-inline" role="status"><LoaderCircle className="mb-spinner" size={16} /> Generating a similar question…</p>}
                <AnswerControl question={questionForGrading(retryItem)} value={answerValueFor(questionForGrading(retryItem), retryValue)} disabled={retryLoading || Boolean(retryFeedback)} onChange={setRetryValue} />
                {retryError && <p className="mb-error" role="alert"><AlertCircle size={15} />{retryError}</p>}
                {retryFeedback && <div className={`mb-feedback ${retryFeedback.isCorrect ? 'is-correct' : 'is-incorrect'}`} role="status"><strong>{retryFeedback.isCorrect ? 'Correct — nice progress!' : 'Keep practising this concept.'}</strong><p>{retryFeedback.feedback}</p><p><strong>Correct answer:</strong> {retryItem.correctAnswer}</p><p>{retryItem.explanation}</p></div>}
                <footer className="mb-modal-actions"><button type="button" className="mb-button mb-button-secondary" onClick={() => { void generateSimilar(retryItem) }} disabled={similarLoading}><Sparkles size={15} /> Similar question</button><button type="button" className="mb-button mb-button-primary" onClick={() => { void submitRetry(retryItem) }} disabled={retryLoading || Boolean(retryFeedback)}>{retryLoading ? <LoaderCircle className="mb-spinner" size={16} /> : <Check size={16} />}{retryLoading ? 'Checking…' : 'Submit answer'}</button></footer>
              </>
            ) : (
              <>
                <span className="mb-subject">{retryItem.subject} · {similarQuestion.difficulty || retryItem.difficulty}</span><h3>{similarQuestion.prompt}</h3>
                <AnswerControl question={similarQuestion} value={answerValueFor(similarQuestion, similarValue)} disabled={retryLoading || Boolean(similarFeedback)} onChange={setSimilarValue} />
                {retryError && <p className="mb-error" role="alert"><AlertCircle size={15} />{retryError}</p>}
                {similarFeedback && <div className={`mb-feedback ${similarFeedback.isCorrect ? 'is-correct' : 'is-incorrect'}`} role="status"><strong>{similarFeedback.isCorrect ? 'Correct — concept applied!' : 'Not quite. Review the solution.'}</strong><p>{similarFeedback.feedback}</p><p><strong>Answer:</strong> {readableAnswer(similarQuestion, similarQuestion.type === 'multiple_select' ? similarQuestion.correctAnswers : similarQuestion.answer)}</p><p>{similarQuestion.explanation}</p></div>}
                <footer className="mb-modal-actions"><button type="button" className="mb-button mb-button-secondary" onClick={() => { setSimilarQuestion(null); setSimilarValue(''); setSimilarFeedback(null); setRetryError('') }}>Original question</button><button type="button" className="mb-button mb-button-primary" onClick={() => { void submitSimilar(retryItem) }} disabled={retryLoading || Boolean(similarFeedback)}>{retryLoading ? <LoaderCircle className="mb-spinner" size={16} /> : <Check size={16} />}{retryLoading ? 'Checking…' : 'Submit answer'}</button></footer>
              </>
            )}
          </section>
        </div>
      )}

      {aiItem && (
        <div className="mb-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setAiItemId('') }}>
          <section className="mb-modal mb-ai-modal" role="dialog" aria-modal="true" aria-labelledby="mb-ai-title">
            <header><div><span className="mb-eyebrow"><Sparkles size={14} /> STUDYMATE EXPLANATION</span><h2 id="mb-ai-title">Understand This Mistake</h2></div><button type="button" className="mb-close" onClick={() => setAiItemId('')} aria-label="Close explanation"><X size={18} /></button></header>
            <div className="mb-ai-question"><strong>{aiItem.question}</strong><span>Your answer: {aiItem.incorrectAnswer}</span><span>Correct answer: {aiItem.correctAnswer}</span></div>
            <div className="mb-ai-response">
              {aiLoading && <p className="mb-loading-inline" role="status"><LoaderCircle className="mb-spinner" size={17} /> StudyMate is explaining…</p>}
              {aiError && <p className="mb-error" role="alert"><AlertCircle size={15} />{aiError}<button type="button" onClick={() => { setAiText(''); void openUnderstanding(aiItem) }}>Retry</button></p>}
              {aiText && <Suspense fallback={<p className="mb-loading-inline">Formatting explanation…</p>}><MarkdownMessage content={aiText} /></Suspense>}
            </div>
            <div className="mb-ai-actions"><button type="button" className="mb-button mb-button-secondary" onClick={() => { setAiText(''); void openUnderstanding(aiItem, true) }} disabled={aiLoading || followUpLoading}><Sparkles size={15} /> Explain More Simply</button></div>
            <form className="mb-follow-up" onSubmit={event => { event.preventDefault(); if (followUp.trim()) void openUnderstanding(aiItem, false, aiText) }}>
              <label><span>Ask a follow-up question</span><textarea rows={2} maxLength={1000} value={followUp} onChange={event => setFollowUp(event.target.value)} placeholder="What part would you like explained further?" /></label>
              <button type="submit" className="mb-button mb-button-primary" disabled={!followUp.trim() || aiLoading || followUpLoading}>{followUpLoading ? <LoaderCircle className="mb-spinner" size={15} /> : <ChevronRight size={15} />}Ask</button>
            </form>
          </section>
        </div>
      )}

      {deleteCandidate && (
        <div className="mb-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setDeleteCandidate(null) }}>
          <section className="mb-modal mb-confirm-modal" role="alertdialog" aria-modal="true" aria-labelledby="mb-delete-title">
            <header><div><span className="mb-eyebrow">REMOVE RECORD</span><h2 id="mb-delete-title">Delete this mistake?</h2></div><button type="button" className="mb-close" onClick={() => setDeleteCandidate(null)} aria-label="Cancel delete"><X size={18} /></button></header>
            <p>This will remove the mistake and its attempt history from your Mistake Book. This cannot be undone.</p>
            <footer className="mb-modal-actions"><button type="button" className="mb-button mb-button-secondary" onClick={() => setDeleteCandidate(null)}>Keep mistake</button><button type="button" className="mb-button mb-button-danger" onClick={() => { void removeItem(deleteCandidate) }}><Trash2 size={15} />Delete mistake</button></footer>
          </section>
        </div>
      )}
    </div>
  )
}
