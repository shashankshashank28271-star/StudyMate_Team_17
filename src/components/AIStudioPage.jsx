import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle, BookOpen, Calculator, Check, ChevronDown, Copy, FilePlus2, FileText,
  History, Image, Lightbulb, LoaderCircle, MessageSquareText, Paperclip, Pencil, Plus,
  Save, Search, Send, Sparkles, Trash2, TriangleAlert, Upload, UserRound, X,
} from 'lucide-react'
import { supabase } from '../auth/supabase'
import { createMistakeBookId, recordMistakeBookEvent } from '../services/mistakeBook'
import {
  ACCEPTED_STUDY_DOCUMENTS, MAX_STUDY_DOCUMENT_SIZE, STUDY_DOCUMENT_COLUMNS,
  uploadStudyDocument, validateStudyDocument,
} from '../services/studyDocuments'

const MarkdownMessage = lazy(() => import('./AIMessageRenderer'))
const subjects = ['General Learning', 'Mathematics', 'Physics', 'Chemistry', 'Biology', 'English', 'Computer Science']
const explanationStyles = ['Clear and simple', 'Step by step', 'Use examples', 'Concise summary', 'Exam preparation']
const analyzableTypes = new Set(['application/pdf', 'text/plain', 'image/jpeg', 'image/png'])
const maxAiDocumentSize = 8 * 1024 * 1024
const maxMessageChars = 6000
const maxAttachedDocuments = 3
const conversationColumns = 'id,user_id,title,subject,grade,board,topic,explanation_style,created_at,updated_at'
const responseStyleToLabel = {
  clear: 'Clear and simple',
  'step-by-step': 'Step by step',
  examples: 'Use examples',
  summary: 'Concise summary',
  exam: 'Exam preparation',
}
const defaultExplanationStyle = preferences => responseStyleToLabel[preferences?.responseStyle] || explanationStyles[0]
const getConfiguredAiPreferences = user => {
  const preferences = user?.user_metadata?.studymate_settings?.ai || {}
  const studyPreferences = user?.user_metadata?.studymate_settings?.study || {}
  return {
    explanationLength: ['simple', 'standard', 'detailed', 'exam'].includes(preferences.explanationLength) ? preferences.explanationLength : 'standard',
    explanationDifficulty: ['beginner', 'standard', 'advanced'].includes(preferences.explanationDifficulty) ? preferences.explanationDifficulty : 'standard',
    responseStyle: ['clear', 'step-by-step', 'examples', 'summary', 'exam'].includes(preferences.responseStyle) ? preferences.responseStyle : 'clear',
    includeExamples: preferences.includeExamples !== false,
    stepByStep: preferences.stepByStep !== false,
    showFormulas: preferences.showFormulas !== false,
    learningStyle: ['step-by-step', 'short', 'detailed', 'examples-first', 'visual', 'practice-first'].includes(studyPreferences.learningStyle)
      ? studyPreferences.learningStyle
      : 'step-by-step',
    preferredExplanationStyle: ['step-by-step', 'short', 'detailed', 'examples-first', 'exam-oriented'].includes(studyPreferences.explanationStyle)
      ? studyPreferences.explanationStyle
      : 'step-by-step',
  }
}
const quickPrompts = [
  { title: 'Explain a concept', prompt: 'Explain this concept clearly, then check my understanding.' },
  { title: 'Solve a math problem', prompt: 'Help me solve this problem step by step: ' },
  { title: 'Summarize attached material', prompt: 'Summarize the attached study material, using only what it supports.' },
  { title: 'Create revision notes', prompt: 'Create concise revision notes from the attached study material.' },
  { title: 'Create flashcards', prompt: 'Create concise question-and-answer flashcards from the attached study material.' },
  { title: 'Generate practice questions', prompt: 'Create practice questions from the attached study material and include an answer key.' },
  { title: 'Give me examples', prompt: 'Give me examples that make this topic easier to understand: ' },
]
const studyTools = [
  { id: 'explain-topic', label: 'Explain Topic', icon: Lightbulb, placeholder: 'What topic would you like explained step by step?' },
  { id: 'summarize-notes', label: 'Summarize Notes', icon: FileText, placeholder: 'Paste your notes here, or attach a document to summarize.' },
  { id: 'practice-quiz', label: 'Practice Quiz', icon: Check, placeholder: 'Enter a topic for a 5-question multiple-choice quiz.' },
  { id: 'solve-doubt', label: 'Solve Doubt', icon: Calculator, placeholder: 'Describe a math, science, or coding question.' },
]
const promptTitle = prompt => prompt.trim().replace(/\s+/g, ' ').slice(0, 60) || 'New chat'
const isAnalyzable = document => analyzableTypes.has(document.mime_type)
const getRecentMessages = messages => {
  const recent = messages.slice(-16)
  while (recent[0]?.role === 'assistant') recent.shift()
  return recent
}
const formatSize = bytes => {
  if (!Number.isFinite(Number(bytes)) || Number(bytes) < 0) return '—'
  if (Number(bytes) < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB']
  let size = Number(bytes) / 1024
  let unitIndex = 0
  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024
    unitIndex += 1
  }
  return `${size.toFixed(size < 10 ? 1 : 0)} ${units[unitIndex]}`
}
const formatTime = value => {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
}
function validatePracticeQuiz(data) {
  if (!Array.isArray(data?.questions) || data.questions.length !== 5) {
    throw new Error('The AI did not return five quiz questions. Please try again.')
  }
  for (const question of data.questions) {
    if (
      question?.type !== 'multiple_choice'
      || typeof question.prompt !== 'string'
      || !question.prompt.trim()
      || typeof question.answer !== 'string'
      || typeof question.explanation !== 'string'
      || !Array.isArray(question.options)
      || question.options.length !== 4
      || !question.options.some(option => option.id === question.answer)
      || question.options.some(option => typeof option.id !== 'string' || typeof option.text !== 'string')
    ) {
      throw new Error('The AI returned an incomplete multiple-choice quiz. Please try again.')
    }
  }
  return data.questions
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

function HistoryItem({ conversation, active, renaming, disabled, onOpen, onRename, onDelete, onSaveRename, onCancelRename }) {
  const [title, setTitle] = useState(conversation.title)

  if (renaming) {
    return (
      <form className="ai-history-rename" onSubmit={event => { event.preventDefault(); onSaveRename(title) }}>
        <input
          aria-label="Conversation name"
          value={title}
          maxLength={100}
          autoFocus
          onChange={event => setTitle(event.target.value)}
        />
        <button type="submit" aria-label="Save conversation name"><Check size={15} /></button>
        <button type="button" aria-label="Cancel rename" onClick={onCancelRename}><X size={15} /></button>
      </form>
    )
  }

  return (
    <div className={`ai-history-row ${active ? 'active' : ''}`}>
      <button className="ai-history-open" type="button" disabled={disabled} onClick={onOpen}>
        <MessageSquareText size={15} />
        <span>{conversation.title}</span>
      </button>
      <div className="ai-history-actions">
        <button type="button" disabled={disabled} aria-label={`Rename ${conversation.title}`} title="Rename" onClick={onRename}><Pencil size={13} /></button>
        <button type="button" disabled={disabled} aria-label={`Delete ${conversation.title}`} title="Delete" onClick={onDelete}><Trash2 size={13} /></button>
      </div>
    </div>
  )
}

export default function AIStudioPage({ user }) {
  const aiPreferences = user?.user_metadata?.studymate_settings?.ai || {}
  const studyPreferences = user?.user_metadata?.studymate_settings?.study || {}
  const defaultSubject = (typeof aiPreferences.defaultSubject === 'string' ? aiPreferences.defaultSubject.trim() : '')
    || (Array.isArray(studyPreferences.preferredSubjects) && typeof studyPreferences.preferredSubjects[0] === 'string' ? studyPreferences.preferredSubjects[0] : '')
    || 'General Learning'
  const defaultGrade = typeof aiPreferences.defaultGrade === 'string' ? aiPreferences.defaultGrade.trim() : ''
  const defaultBoard = typeof aiPreferences.defaultBoard === 'string' ? aiPreferences.defaultBoard.trim() : ''
  const defaultDifficulty = ['Easy', 'Medium', 'Hard'].includes(studyPreferences.defaultQuestionDifficulty)
    ? studyPreferences.defaultQuestionDifficulty
    : 'Medium'
  const fileInputRef = useRef(null)
  const composerRef = useRef(null)
  const sendLock = useRef(false)
  const newConversationIds = useRef(new Set())
  const quizAnswerLocks = useRef(new Set())
  const [conversations, setConversations] = useState([])
  const [activeId, setActiveId] = useState(null)
  const [messages, setMessages] = useState([])
  const [attachments, setAttachments] = useState([])
  const [availableDocuments, setAvailableDocuments] = useState([])
  const [selectedDocumentIds, setSelectedDocumentIds] = useState([])
  const [uploadResults, setUploadResults] = useState([])
  const [historySearch, setHistorySearch] = useState('')
  const [documentSearch, setDocumentSearch] = useState('')
  const [documentSubject, setDocumentSubject] = useState('')
  const [draft, setDraft] = useState('')
  const [subject, setSubject] = useState(defaultSubject)
  const [selectedTool, setSelectedTool] = useState('explain-topic')
  const [difficulty, setDifficulty] = useState(defaultDifficulty)
  const [grade, setGrade] = useState(defaultGrade)
  const [board, setBoard] = useState(defaultBoard)
  const [topic, setTopic] = useState('')
  const [explanationStyle, setExplanationStyle] = useState(() => defaultExplanationStyle(aiPreferences))
  const [historyLoading, setHistoryLoading] = useState(true)
  const [historyReady, setHistoryReady] = useState(false)
  const [aiConnected, setAiConnected] = useState(false)
  const [conversationLoading, setConversationLoading] = useState(false)
  const [isSending, setIsSending] = useState(false)
  const [isUploading, setIsUploading] = useState(false)
  const [documentsLoading, setDocumentsLoading] = useState(false)
  const [isAttaching, setIsAttaching] = useState(false)
  const [mobileHistoryOpen, setMobileHistoryOpen] = useState(false)
  const [documentPickerOpen, setDocumentPickerOpen] = useState(false)
  const [renamingId, setRenamingId] = useState(null)
  const [historyError, setHistoryError] = useState('')
  const [requestError, setRequestError] = useState('')
  const [documentError, setDocumentError] = useState('')
  const [copyStatus, setCopyStatus] = useState('')
  const [noteStatus, setNoteStatus] = useState('')
  const [savingNoteId, setSavingNoteId] = useState('')
  const [practiceQuiz, setPracticeQuiz] = useState(null)
  const [quizAnswers, setQuizAnswers] = useState({})
  const [mistakeBookNotice, setMistakeBookNotice] = useState('')
  const [dragging, setDragging] = useState(false)

  const activeConversation = conversations.find(conversation => conversation.id === activeId)
  const filteredConversations = useMemo(() => {
    const query = historySearch.trim().toLowerCase()
    if (!query) return conversations
    return conversations.filter(conversation => conversation.title.toLowerCase().includes(query))
  }, [conversations, historySearch])
  const documentSubjects = useMemo(
    () => [...new Set(availableDocuments.map(document => document.subject).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    [availableDocuments],
  )
  const filteredDocuments = useMemo(() => {
    const query = documentSearch.trim().toLowerCase()
    return availableDocuments.filter(document => (
      (!query || document.name.toLowerCase().includes(query))
      && (!documentSubject || document.subject === documentSubject)
    ))
  }, [availableDocuments, documentSearch, documentSubject])
  const notReadyAttachments = attachments.filter(document => document.status !== 'ready')
  const subjectOptions = [...new Set([...subjects, subject])]

  function updateConversation(id, updates) {
    setConversations(current => {
      const currentConversation = current.find(conversation => conversation.id === id)
      if (!currentConversation) return current
      return [{ ...currentConversation, ...updates }, ...current.filter(conversation => conversation.id !== id)]
    })
  }

  function updateAttachment(id, updates) {
    setAttachments(current => current.map(document => (
      document.id === id ? { ...document, ...updates } : document
    )))
  }

  async function createConversation() {
    if (!user?.id || !supabase) throw new Error('Sign in to save AI conversations.')
    if (!historyReady) throw new Error(historyError || 'AI conversation storage is not ready.')
    const now = new Date().toISOString()
    const { data, error } = await supabase
      .from('ai_conversations')
      .insert({
        user_id: user.id,
        title: 'New chat',
        subject,
        grade,
        board,
        topic,
        explanation_style: explanationStyle,
        updated_at: now,
      })
      .select(conversationColumns)
      .single()
    if (error) throw new Error(`Could not create a conversation: ${error.message}`)

    setConversations(current => [data, ...current])
    newConversationIds.current.add(data.id)
    setActiveId(data.id)
    setMessages([])
    setAttachments([])
    setDraft('')
    setRequestError('')
    setDocumentError('')
    setMobileHistoryOpen(false)
    return data.id
  }

  async function ensureConversation() {
    if (activeId && activeConversation) return activeId
    return createConversation()
  }

  async function processDocumentsForConversation(documents) {
    const processable = documents.filter(isAnalyzable)
    for (const document of documents.filter(item => !isAnalyzable(item))) {
      updateAttachment(document.id, {
        status: 'unsupported',
        error: 'AI analysis supports PDF, TXT, JPG, and PNG only. This file remains available in My Documents.',
      })
    }
    if (!processable.length) return
    processable.forEach(document => updateAttachment(document.id, { status: 'processing', error: '' }))

    try {
      const { data, error } = await supabase.functions.invoke('ai-chat', {
        body: { action: 'process-documents', documentIds: processable.map(document => document.id) },
      })
      if (error) throw new Error(await getFunctionError(error, data, 'The secure document processor is unavailable.'))
      if (!Array.isArray(data?.documents)) throw new Error('The document processor returned an invalid response.')
      const results = new Map(data.documents.map(result => [result.documentId, result]))
      if (data.documents.some(result => result.status === 'ready')) setAiConnected(true)
      for (const document of processable) {
        const result = results.get(document.id)
        updateAttachment(document.id, {
          status: result?.status || 'error',
          error: result?.status === 'ready' ? '' : (result?.error || 'The document could not be processed.'),
        })
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Document processing failed.'
      for (const document of processable) updateAttachment(document.id, { status: 'error', error: message })
    }
  }

  useEffect(() => {
    let active = true
    async function loadHistory() {
      setHistoryLoading(true)
      setHistoryReady(false)
      setHistoryError('')
      setConversations([])
      setActiveId(null)
      setMessages([])
      setAttachments([])
      setAvailableDocuments([])
      setSelectedDocumentIds([])
      setUploadResults([])
      setDraft('')
      setRequestError('')
      setDocumentError('')
      setHistorySearch('')
      setDocumentPickerOpen(false)
      setRenamingId(null)
      setAiConnected(false)
      setSubject(defaultSubject)
      setGrade(defaultGrade)
      setBoard(defaultBoard)
      setTopic('')
      setExplanationStyle(defaultExplanationStyle(aiPreferences))
      if (!user?.id || !supabase) {
        if (active) {
          setHistoryError('Sign in to use persistent AI conversations.')
          setHistoryLoading(false)
        }
        return
      }

      try {
        const { data, error } = await supabase
          .from('ai_conversations')
          .select(conversationColumns)
          .eq('user_id', user.id)
          .order('updated_at', { ascending: false })
        if (!active) return
        if (error) {
          setHistoryError('AI conversation tables are not ready. Apply the migration in supabase/migrations before using saved chat history.')
          setHistoryLoading(false)
          return
        }
        setConversations(data || [])
        const latest = data?.[0]
        setActiveId(latest?.id || null)
        if (latest) {
          setSubject(latest.subject || 'General Learning')
          setGrade(latest.grade || '')
          setBoard(latest.board || '')
          setTopic(latest.topic || '')
          setExplanationStyle(latest.explanation_style || explanationStyles[0])
        }
        setHistoryReady(true)
      } catch (error) {
        if (active) setHistoryError(`Could not load conversation history: ${error instanceof Error ? error.message : 'Unexpected network error.'}`)
      } finally {
        if (active) setHistoryLoading(false)
      }
    }
    loadHistory()
    return () => { active = false }
  }, [user?.id])

  useEffect(() => {
    let active = true
    async function loadConversation() {
      setMessages([])
      setAttachments([])
      setRequestError('')
      setDocumentError('')
      if (!activeId || !user?.id || !supabase) {
        setConversationLoading(false)
        return
      }
      if (newConversationIds.current.delete(activeId)) {
        setConversationLoading(false)
        return
      }
      setConversationLoading(true)
      try {
        const [messageResult, documentLinkResult] = await Promise.all([
          supabase.from('ai_messages')
            .select('id,conversation_id,user_id,role,content,created_at')
            .eq('conversation_id', activeId)
            .eq('user_id', user.id)
            .order('created_at', { ascending: true }),
          supabase.from('ai_conversation_documents')
            .select('document_id')
            .eq('conversation_id', activeId)
            .eq('user_id', user.id),
        ])
        if (!active) return
        if (messageResult.error || documentLinkResult.error) {
          throw new Error(messageResult.error?.message || documentLinkResult.error?.message)
        }
        setMessages(messageResult.data || [])
        const ids = (documentLinkResult.data || []).map(item => item.document_id)
        if (ids.length) {
          const [documentResult, cacheResult] = await Promise.all([
            supabase.from('documents').select(STUDY_DOCUMENT_COLUMNS).eq('user_id', user.id).in('id', ids),
            supabase.from('ai_document_contexts')
              .select('document_id,status,source_updated_at,error_message')
              .eq('user_id', user.id)
              .in('document_id', ids),
          ])
          if (!active) return
          if (documentResult.error || cacheResult.error) {
            throw new Error(documentResult.error?.message || cacheResult.error?.message)
          }
          const cacheById = new Map((cacheResult.data || []).map(item => [item.document_id, item]))
          const loaded = (documentResult.data || []).map(document => {
            const cache = cacheById.get(document.id)
            const cachedVersionIsCurrent = cache?.source_updated_at === document.updated_at
            return {
              ...document,
              status: cache?.status === 'ready' && cachedVersionIsCurrent
                ? 'ready'
                : cache?.status === 'error' && cachedVersionIsCurrent
                  ? 'error'
                  : (isAnalyzable(document) ? 'pending' : 'unsupported'),
              error: cache?.error_message || '',
            }
          })
          setAttachments(loaded)
          const pending = loaded.filter(document => document.status === 'pending')
          if (pending.length) {
            setIsAttaching(true)
            try {
              await processDocumentsForConversation(pending)
            } finally {
              setIsAttaching(false)
            }
          }
        }
      } catch (error) {
        if (active) setDocumentError(`Could not restore this conversation: ${error instanceof Error ? error.message : 'Unexpected network error.'}`)
      } finally {
        if (active) setConversationLoading(false)
      }
    }
    loadConversation()
    return () => { active = false }
  }, [activeId, user?.id])

  async function startNewChat() {
    if (isSending || isUploading || isAttaching || historyLoading) return
    try {
      await createConversation()
    } catch (error) {
      setHistoryError(error instanceof Error ? error.message : 'Could not create a conversation.')
    }
  }

  function selectConversation(conversation) {
    if (isSending) return
    setActiveId(conversation.id)
    setDraft('')
    setRequestError('')
    setSubject(conversation.subject || 'General Learning')
    setGrade(conversation.grade || '')
    setBoard(conversation.board || '')
    setTopic(conversation.topic || '')
    setExplanationStyle(conversation.explanation_style || explanationStyles[0])
    setMobileHistoryOpen(false)
  }

  async function saveRename(id, nextTitle) {
    const title = nextTitle.trim()
    if (!title) return
    try {
      const { error } = await supabase
        .from('ai_conversations')
        .update({ title, updated_at: new Date().toISOString() })
        .eq('id', id)
        .eq('user_id', user.id)
      if (error) {
        setHistoryError(`Could not rename this conversation: ${error.message}`)
        return
      }
      updateConversation(id, { title, updated_at: new Date().toISOString() })
      setRenamingId(null)
    } catch (error) {
      setHistoryError(`Could not rename this conversation: ${error instanceof Error ? error.message : 'Unexpected network error.'}`)
    }
  }

  async function deleteConversation(id) {
    const conversation = conversations.find(item => item.id === id)
    if (!conversation || !window.confirm(`Delete “${conversation.title}” and its saved messages?`)) return
    try {
      const { error } = await supabase
        .from('ai_conversations')
        .delete()
        .eq('id', id)
        .eq('user_id', user.id)
      if (error) {
        setHistoryError(`Could not delete this conversation: ${error.message}`)
        return
      }
    } catch (error) {
      setHistoryError(`Could not delete this conversation: ${error instanceof Error ? error.message : 'Unexpected network error.'}`)
      return
    }
    const remaining = conversations.filter(item => item.id !== id)
    setConversations(remaining)
    if (activeId === id) {
      const next = remaining[0]
      setActiveId(next?.id || null)
      setMessages([])
      setAttachments([])
      if (next) {
        setSubject(next.subject || 'General Learning')
        setGrade(next.grade || '')
        setBoard(next.board || '')
        setTopic(next.topic || '')
        setExplanationStyle(next.explanation_style || explanationStyles[0])
      } else {
        setSubject(defaultSubject)
        setGrade(defaultGrade)
        setBoard(defaultBoard)
        setTopic('')
        setExplanationStyle(defaultExplanationStyle(aiPreferences))
      }
    }
    setRenamingId(null)
  }

  async function getAssistantResponse(conversationId, conversationMessages, documentIds) {
    const { data, error } = await supabase.functions.invoke('ai-chat', {
      body: {
        messages: getRecentMessages(conversationMessages).map(message => ({ role: message.role, content: message.content })),
        documentIds,
        context: {
          subject,
          grade,
          board,
          topic,
          explanationStyle,
          studyMode: selectedTool,
          difficulty,
          learningPreferences: getConfiguredAiPreferences(user),
        },
      },
    })
    if (error) {
      throw new Error(await getFunctionError(
        error,
        data,
        'The secure AI endpoint is unavailable. Deploy the ai-chat Edge Function and configure its GEMINI_API_KEY secret.',
      ))
    }
    if (typeof data?.text !== 'string' || !data.text.trim()) {
      throw new Error('The AI service returned an empty response. Please try again.')
    }
    setAiConnected(true)

    const { data: assistantMessage, error: saveError } = await supabase
      .from('ai_messages')
      .insert({
        conversation_id: conversationId,
        user_id: user.id,
        role: 'assistant',
        content: data.text.trim(),
      })
      .select('id,conversation_id,user_id,role,content,created_at')
      .single()
    if (saveError) throw new Error(`The AI replied, but the response could not be saved: ${saveError.message}`)
    setMessages(current => [...current, assistantMessage])
    return assistantMessage
  }

  async function runWithSending(work) {
    if (sendLock.current || isSending) return
    sendLock.current = true
    setIsSending(true)
    setRequestError('')
    try {
      await work()
    } catch (error) {
      setRequestError(error instanceof Error ? error.message : 'The AI request failed. Please try again.')
    } finally {
      sendLock.current = false
      setIsSending(false)
    }
  }

  async function sendMessage(event, immediatePrompt) {
    event?.preventDefault()
    const content = (immediatePrompt ?? draft).trim()
    if (!content || isSending || isUploading || isAttaching || !supabase || !user?.id) return
    if (!historyReady) {
      setRequestError(historyError || 'AI conversation storage is not ready.')
      return
    }
    if (notReadyAttachments.length) {
      setRequestError('Process or remove every attached file before asking a question about it.')
      return
    }

    if (selectedTool === 'practice-quiz') {
      await runWithSending(async () => {
        const { data, error } = await supabase.functions.invoke('ai-chat', {
          body: {
            action: 'generate-study-challenge',
            challenge: {
              category: 'quick_revision',
              subject,
              grade: grade.trim(),
              topic: content,
              difficulty,
              questionCount: 5,
              questionType: 'multiple_choice',
            },
          },
        })
        if (error) {
          throw new Error(await getFunctionError(error, data, 'Gemini is unavailable. Check the server-side GEMINI_API_KEY and try again.'))
        }
        if (data?.error) throw new Error(data.error)
        const questions = validatePracticeQuiz(data)
        setPracticeQuiz({
          sessionId: createMistakeBookId(),
          title: typeof data.title === 'string' && data.title.trim() ? data.title : `Practice quiz: ${content}`,
          topic: content,
          questions: questions.map(question => ({ ...question, id: createMistakeBookId() })),
        })
        quizAnswerLocks.current.clear()
        setQuizAnswers({})
        setMistakeBookNotice('')
        setDraft('')
        setAiConnected(true)
      })
      return
    }

    await runWithSending(async () => {
      const conversationId = await ensureConversation()
      const now = new Date().toISOString()
      const currentConversation = conversations.find(conversation => conversation.id === conversationId)
      const title = currentConversation?.title && currentConversation.title !== 'New chat'
        ? currentConversation.title
        : promptTitle(content)
      const { error: conversationError } = await supabase
        .from('ai_conversations')
        .update({
          title,
          subject,
          grade,
          board,
          topic,
          explanation_style: explanationStyle,
          updated_at: now,
        })
        .eq('id', conversationId)
        .eq('user_id', user.id)
      if (conversationError) throw new Error(`Could not save conversation context: ${conversationError.message}`)
      updateConversation(conversationId, {
        title, subject, grade, board, topic, explanation_style: explanationStyle, updated_at: now,
      })

      const { data: userMessage, error: messageError } = await supabase
        .from('ai_messages')
        .insert({ conversation_id: conversationId, user_id: user.id, role: 'user', content })
        .select('id,conversation_id,user_id,role,content,created_at')
        .single()
      if (messageError) throw new Error(`Could not save your question: ${messageError.message}`)

      const nextMessages = [...messages, userMessage]
      setMessages(nextMessages)
      setDraft('')
      const documentIds = attachments.filter(document => document.status === 'ready').map(document => document.id)
      await getAssistantResponse(conversationId, nextMessages, documentIds)
    })
  }

  async function retryResponse() {
    if (!activeId || !messages.length || messages.at(-1)?.role !== 'user') return
    await runWithSending(() => getAssistantResponse(
      activeId,
      messages,
      attachments.filter(document => document.status === 'ready').map(document => document.id),
    ))
  }

  async function selectQuizAnswer(index, question, optionId) {
    if (quizAnswerLocks.current.has(index)) return
    quizAnswerLocks.current.add(index)
    setQuizAnswers(current => current[index] !== undefined ? current : { ...current, [index]: optionId })
    if (optionId === question.answer || !user?.id) return
    const selectedOption = question.options.find(option => option.id === optionId)
    const correctOption = question.options.find(option => option.id === question.answer)
    const questionData = {
      type: 'multiple_choice',
      prompt: question.prompt,
      answer: question.answer,
      options: question.options,
      correctAnswers: [],
      acceptableAnswers: [],
      numericTolerance: 0,
      gradingCriteria: `${question.answer}${question.explanation ? `\n${question.explanation}` : ''}`,
      explanation: question.explanation,
      difficulty: question.difficulty || difficulty,
    }
    try {
      const result = await recordMistakeBookEvent(user.id, {
        id: createMistakeBookId(),
        sourceActivity: 'ai_studio',
        sourceSessionId: practiceQuiz?.sessionId || createMistakeBookId(),
        sourceQuestionId: question.id || String(index),
        sourceDetails: { title: practiceQuiz?.title || '', grade, topic: practiceQuiz?.topic || topic },
        subject,
        topic: practiceQuiz?.topic || topic,
        question: question.prompt,
        questionType: 'multiple_choice',
        questionData,
        incorrectAnswer: selectedOption ? `${optionId}. ${selectedOption.text}` : optionId,
        correctAnswer: correctOption ? `${correctOption.id}. ${correctOption.text}` : question.answer,
        explanation: question.explanation || '',
        difficulty: question.difficulty || difficulty,
      }, {
        id: createMistakeBookId(),
        submittedAnswer: selectedOption ? `${optionId}. ${selectedOption.text}` : optionId,
        isCorrect: false,
        attemptType: 'original',
        questionSnapshot: questionData,
      })
      setMistakeBookNotice(result.error
        ? `Incorrect answer recorded in this browser, but could not sync: ${result.error.message}`
        : 'This incorrect quiz answer was added to your Mistake Book.')
    } catch (error) {
      setMistakeBookNotice(`The answer was checked, but its Mistake Book record could not be saved: ${error instanceof Error ? error.message : 'Storage error.'}`)
    }
  }

  async function regenerateResponse() {
    if (!activeId || !messages.length || messages.at(-1)?.role !== 'assistant') return
    const previous = messages.slice(0, -1)
    const last = messages.at(-1)
    await runWithSending(async () => {
      const { error } = await supabase.from('ai_messages').delete().eq('id', last.id).eq('user_id', user.id)
      if (error) throw new Error(`Could not remove the previous response: ${error.message}`)
      setMessages(previous)
      await getAssistantResponse(
        activeId,
        previous,
        attachments.filter(document => document.status === 'ready').map(document => document.id),
      )
    })
  }

  async function copyMessage(content) {
    try {
      await navigator.clipboard.writeText(content)
      setCopyStatus('Response copied.')
      window.setTimeout(() => setCopyStatus(''), 1800)
    } catch {
      setCopyStatus('Clipboard access is unavailable in this browser.')
    }
  }

  async function saveToNotes(message) {
    if (!user?.id || !supabase) {
      setNoteStatus({ message: 'Sign in to save AI responses to My Documents.', error: true })
      return
    }
    setSavingNoteId(message.id)
    setNoteStatus(null)
    try {
      const safeSubject = subject.replace(/[^a-z0-9-]+/gi, '-').replace(/^-|-$/g, '') || 'Study'
      const file = new File([message.content], `StudyMate-${safeSubject}-${Date.now()}.txt`, { type: 'text/plain' })
      const document = await uploadStudyDocument({ userId: user.id, file, subject, category: 'Notes' })
      setAvailableDocuments(current => [document, ...current.filter(item => item.id !== document.id)])
      setNoteStatus({ message: `${document.name} saved to My Documents.`, error: false })
    } catch (error) {
      setNoteStatus({ message: error instanceof Error ? error.message : 'Could not save this response to My Documents.', error: true })
    } finally {
      setSavingNoteId('')
    }
  }

  function handleComposerKeyDown(event) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      sendMessage()
    }
  }

  async function openDocumentPicker() {
    if (!historyReady) {
      setDocumentError(historyError || 'Apply the AI Studio migration before attaching documents.')
      return
    }
    setDocumentPickerOpen(true)
    setDocumentError('')
    setSelectedDocumentIds([])
    setDocumentSearch('')
    setDocumentSubject('')
    if (!user?.id || !supabase) {
      setDocumentError('Sign in to browse your documents.')
      return
    }
    setDocumentsLoading(true)
    try {
      const { data, error } = await supabase
        .from('documents')
        .select(STUDY_DOCUMENT_COLUMNS)
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
      if (error) throw new Error(error.message)
      setAvailableDocuments(data || [])
    } catch (error) {
      setDocumentError(`Could not load My Documents: ${error instanceof Error ? error.message : 'Unexpected network error.'}`)
    } finally {
      setDocumentsLoading(false)
    }
  }

  async function attachDocuments(selected, conversationOverride = null) {
    if (!selected.length || isAttaching) return
    setIsAttaching(true)
    setDocumentError('')
    try {
      const conversationId = conversationOverride || await ensureConversation()
      const existingIds = new Set(attachments.map(document => document.id))
      const newDocuments = selected.filter(document => !existingIds.has(document.id))
      if (!newDocuments.length) {
        setDocumentPickerOpen(false)
        return true
      }
      if (newDocuments.length + attachments.length > maxAttachedDocuments) {
        throw new Error(`Attach up to ${maxAttachedDocuments} documents to one conversation.`)
      }
      const rows = newDocuments.map(document => ({
        conversation_id: conversationId,
        document_id: document.id,
        user_id: user.id,
      }))
      const { error } = await supabase
        .from('ai_conversation_documents')
        .upsert(rows, { onConflict: 'conversation_id,document_id', ignoreDuplicates: true })
      if (error) throw new Error(`Could not attach selected documents: ${error.message}`)

      const attachList = newDocuments.map(document => ({
        ...document,
        status: isAnalyzable(document) ? 'pending' : 'unsupported',
        error: isAnalyzable(document)
          ? ''
          : 'AI analysis supports PDF, TXT, JPG, and PNG only. This file remains available in My Documents.',
      }))
      setAttachments(current => [...current, ...attachList])
      setDocumentPickerOpen(false)
      setMobileHistoryOpen(false)
      await processDocumentsForConversation(attachList)
      return true
    } catch (error) {
      setDocumentError(error instanceof Error ? error.message : 'Could not attach selected documents.')
      return false
    } finally {
      setIsAttaching(false)
    }
  }

  async function removeAttachment(documentId) {
    if (!activeId || !supabase) return
    try {
      const { error } = await supabase
        .from('ai_conversation_documents')
        .delete()
        .eq('conversation_id', activeId)
        .eq('document_id', documentId)
        .eq('user_id', user.id)
      if (error) {
        setDocumentError(`Could not remove this conversation attachment: ${error.message}`)
        return
      }
      setAttachments(current => current.filter(document => document.id !== documentId))
      setDocumentError('')
    } catch (error) {
      setDocumentError(`Could not remove this conversation attachment: ${error instanceof Error ? error.message : 'Unexpected network error.'}`)
    }
  }

  async function retryDocumentProcessing(document) {
    if (!activeId || isAttaching) return
    setIsAttaching(true)
    try {
      await processDocumentsForConversation([document])
    } finally {
      setIsAttaching(false)
    }
  }

  async function uploadFiles(fileList) {
    const files = Array.from(fileList || [])
    if (!files.length || isUploading || isAttaching || isSending) return
    if (!user?.id || !supabase) {
      setDocumentError('Sign in to upload study materials.')
      return
    }
    if (!historyReady) {
      setDocumentError(historyError || 'Apply the AI Studio migration before attaching documents.')
      return
    }
    setIsUploading(true)
    setDocumentError('')
    const results = files.map((file, index) => ({
      id: `${Date.now()}-${index}-${file.name}`,
      name: file.name,
      size: file.size,
      status: 'pending',
      message: 'Waiting to upload',
    }))
    setUploadResults(results)
    let activeConversationId = activeId && activeConversation ? activeId : null
    let attachedCount = attachments.length

    try {
      for (let index = 0; index < files.length; index += 1) {
        const file = files[index]
        const result = results[index]
        const validationError = validateStudyDocument(file)
        if (validationError) {
          setUploadResults(current => current.map(item => item.id === result.id
            ? { ...item, status: 'error', message: validationError }
            : item))
          continue
        }

        setUploadResults(current => current.map(item => item.id === result.id
          ? { ...item, status: 'uploading', message: 'Saving to your private My Documents library…' }
          : item))
        let documentSaved = false
        try {
          const document = await uploadStudyDocument({ userId: user.id, file })
          documentSaved = true
          setAvailableDocuments(current => [document, ...current.filter(item => item.id !== document.id)])
          let wasAttached = false
          if (attachedCount < maxAttachedDocuments) {
            if (!activeConversationId) activeConversationId = await createConversation()
            const attached = await attachDocuments([document], activeConversationId)
            if (!attached) throw new Error('The file is saved in My Documents, but could not be attached to this chat.')
            attachedCount += 1
            wasAttached = true
          }
          const note = !wasAttached
            ? `Saved to My Documents. Attach up to ${maxAttachedDocuments} files per conversation.`
            : document.size_bytes > maxAiDocumentSize
              ? 'Saved and attached; AI processing is limited to 8 MB per file.'
              : 'Saved and attached.'
          setUploadResults(current => current.map(item => item.id === result.id
            ? { ...item, status: 'complete', message: note }
            : item))
        } catch (error) {
          setUploadResults(current => current.map(item => item.id === result.id
            ? {
              ...item,
              status: 'error',
              message: `${documentSaved ? 'Saved to My Documents, but not attached. ' : ''}${error instanceof Error ? error.message : 'Upload failed.'}`,
            }
            : item))
        }
      }
    } finally {
      setIsUploading(false)
    }
  }

  const updateContext = async overrides => {
    if (!activeId || !supabase) return
    const context = {
      subject: overrides?.subject ?? subject,
      grade: overrides?.grade ?? grade,
      board: overrides?.board ?? board,
      topic: overrides?.topic ?? topic,
      explanation_style: overrides?.explanation_style ?? explanationStyle,
      updated_at: new Date().toISOString(),
    }
    try {
      const { error } = await supabase
        .from('ai_conversations')
        .update(context)
        .eq('id', activeId)
        .eq('user_id', user.id)
      if (error) setHistoryError(`Could not save learning preferences: ${error.message}`)
      else updateConversation(activeId, context)
    } catch (error) {
      setHistoryError(`Could not save learning preferences: ${error instanceof Error ? error.message : 'Unexpected network error.'}`)
    }
  }

  const saveContextLater = overrides => {
    if (activeId) void updateContext(overrides)
  }
  const attachedBytes = attachments.reduce((total, document) => total + Number(document.size_bytes || 0), 0)

  return (
    <div className="ai-studio-page">
      {mobileHistoryOpen && <button className="ai-history-backdrop" type="button" aria-label="Close conversation history" onClick={() => setMobileHistoryOpen(false)} />}
      <aside className={`ai-history-panel ${mobileHistoryOpen ? 'is-open' : ''}`} aria-label="Conversation history">
        <div className="ai-history-heading">
          <div><History size={17} /><strong>History</strong></div>
          <button type="button" className="ai-new-chat-button" onClick={startNewChat} disabled={historyLoading || !historyReady || isSending}>
            <Plus size={15} /> New Chat
          </button>
        </div>
        <label className="ai-history-search">
          <span className="visually-hidden">Search saved conversations</span>
          <input value={historySearch} onChange={event => setHistorySearch(event.target.value)} placeholder="Search conversations..." />
        </label>
        <span className="ai-history-scope">SAVED CONVERSATIONS</span>
        <div className="ai-history-list">
          {historyLoading ? (
            <div className="ai-history-empty"><LoaderCircle className="ai-spin" size={18} /><span>Loading your history…</span></div>
          ) : filteredConversations.length ? filteredConversations.map(conversation => (
            <HistoryItem
              key={`${conversation.id}-${renamingId === conversation.id ? 'rename' : 'view'}`}
              conversation={conversation}
              active={conversation.id === activeId}
              renaming={renamingId === conversation.id}
              disabled={isSending}
              onOpen={() => selectConversation(conversation)}
              onRename={() => setRenamingId(conversation.id)}
              onDelete={() => deleteConversation(conversation.id)}
              onSaveRename={title => saveRename(conversation.id, title)}
              onCancelRename={() => setRenamingId(null)}
            />
          )) : (
            <div className="ai-history-empty">
              <MessageSquareText size={19} />
              <span>{historySearch ? 'No conversations match your search.' : 'Your saved conversations will appear here.'}</span>
            </div>
          )}
        </div>
        {historyError && <p className="ai-history-error" role="alert">{historyError}</p>}
      </aside>

      <main className="ai-chat-workspace">
        <header className="ai-studio-heading">
          <div>
            <span className="ai-studio-eyebrow"><Sparkles size={14} /> YOUR STUDY COMPANION</span>
            <h1>AI Studio</h1>
            <p>Your personal AI-powered learning companion.</p>
          </div>
          <div className="ai-heading-actions">
            <span className={`ai-connection-status ${aiConnected ? 'is-connected' : ''}`}><i />{aiConnected ? 'Gemini response verified' : 'Gemini connection not yet verified'}</span>
            <button type="button" className="ai-mobile-history-button" aria-label="Open conversation history" onClick={() => setMobileHistoryOpen(true)}><History size={17} /></button>
          </div>
        </header>

        {historyError && !historyReady && (
          <div className="ai-setup-warning" role="alert">
            <AlertCircle size={16} />
            <span>{historyError}</span>
          </div>
        )}

        <section className="ai-context-bar" aria-label="Learning context">
          <label>
            <span>Subject</span>
            <select disabled={historyLoading || !historyReady} value={subject} onChange={event => { setSubject(event.target.value); saveContextLater({ subject: event.target.value }) }}>
              {subjectOptions.map(option => <option key={option}>{option}</option>)}
            </select>
          </label>
          <label>
            <span>Class / grade <small>Optional</small></span>
            <input disabled={historyLoading || !historyReady} value={grade} onChange={event => setGrade(event.target.value)} onBlur={() => saveContextLater({ grade })} maxLength={40} placeholder="Not specified" />
          </label>
          <label>
            <span>Board <small>Optional</small></span>
            <input disabled={historyLoading || !historyReady} value={board} onChange={event => setBoard(event.target.value)} onBlur={() => saveContextLater({ board })} maxLength={60} placeholder="Not specified" />
          </label>
          <label>
            <span>Topic <small>Optional</small></span>
            <input disabled={historyLoading || !historyReady} value={topic} onChange={event => setTopic(event.target.value)} onBlur={() => saveContextLater({ topic })} maxLength={100} placeholder="Add a topic" />
          </label>
          <label>
            <span>Explanation style</span>
            <select disabled={historyLoading || !historyReady} value={explanationStyle} onChange={event => { setExplanationStyle(event.target.value); saveContextLater({ explanation_style: event.target.value }) }}>
              {explanationStyles.map(option => <option key={option}>{option}</option>)}
            </select>
          </label>
          <label>
            <span>Difficulty</span>
            <select disabled={historyLoading || !historyReady} value={difficulty} onChange={event => setDifficulty(event.target.value)}>
              {['Easy', 'Medium', 'Hard'].map(option => <option key={option}>{option}</option>)}
            </select>
          </label>
        </section>

        <nav className="ai-study-tools" aria-label="AI study tools" role="tablist">
          {studyTools.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`ai-tool-tab-${id}`}
              aria-selected={selectedTool === id}
              aria-controls={`ai-tool-panel-${selectedTool}`}
              className={selectedTool === id ? 'is-active' : ''}
              disabled={!historyReady || isSending}
              onClick={() => { setSelectedTool(id); setRequestError('') }}
            >
              <Icon size={15} /><span>{label}</span>
            </button>
          ))}
        </nav>

        <section
          className="ai-conversation-panel"
          id={`ai-tool-panel-${selectedTool}`}
          role="tabpanel"
          aria-labelledby={`ai-tool-tab-${selectedTool}`}
          aria-label="AI conversation"
        >
          <div className="ai-conversation-topline">
            <div><span className="ai-assistant-mark"><Sparkles size={15} /></span><span>StudyMate Assistant</span></div>
            <span>PDF, TXT, JPG, PNG analysis · Private documents</span>
          </div>

          <div className={`ai-message-scroll ${messages.length ? 'has-messages' : ''}`} aria-live="polite">
            {conversationLoading ? (
              <div className="ai-conversation-loading" role="status"><LoaderCircle className="ai-spin" size={21} /> Restoring this conversation…</div>
            ) : messages.length ? (
              <div className="ai-message-list">
                {messages.map((message, index) => (
                  <article className={`ai-message ${message.role === 'user' ? 'user-message' : 'assistant-message'}`} key={message.id}>
                    <span className="ai-message-avatar">{message.role === 'user' ? <UserRound size={15} /> : <Sparkles size={15} />}</span>
                    <div className="ai-message-content">
                      <span className="ai-message-author">
                        {message.role === 'user' ? 'You' : 'StudyMate'}
                        {message.created_at && <time dateTime={message.created_at}>{formatTime(message.created_at)}</time>}
                      </span>
                      {message.role === 'assistant'
                        ? <Suspense fallback={<p className="ai-rendering-message">Formatting response...</p>}><MarkdownMessage content={message.content} /></Suspense>
                        : <p className="ai-user-text">{message.content}</p>}
                      {message.role === 'assistant' && (
                        <div className="ai-message-actions">
                          <button type="button" aria-label="Copy response" onClick={() => copyMessage(message.content)}><Copy size={14} /> Copy</button>
                          <button type="button" disabled={savingNoteId === message.id} onClick={() => saveToNotes(message)}>
                            {savingNoteId === message.id ? <LoaderCircle className="ai-spin" size={14} /> : <Save size={14} />}
                            {savingNoteId === message.id ? 'Saving' : 'Save to Notes'}
                          </button>
                          {index === messages.length - 1 && <button type="button" disabled={isSending} onClick={regenerateResponse}><Sparkles size={14} /> Regenerate</button>}
                        </div>
                      )}
                    </div>
                  </article>
                ))}
                {isSending && <div className="ai-thinking" role="status"><span /><span /><span /> StudyMate is thinking</div>}
              </div>
            ) : (
              <div className="ai-welcome">
                <span className="ai-welcome-icon"><Sparkles size={22} /></span>
                <h2>What would you like to understand today?</h2>
                <p>Ask a question, explore a tricky idea, or start with a study action.</p>
                <div className="ai-quick-prompts">
                  {quickPrompts.map(({ title, prompt }) => (
                    <button type="button" key={title} disabled={!historyReady || isSending || isUploading || isAttaching} onClick={() => sendMessage(null, prompt)}>
                      <BookOpen size={15} /><span>{title}</span><ChevronDown size={14} />
                    </button>
                  ))}
                </div>
              </div>
            )}
            {practiceQuiz && (
              <section className="ai-practice-quiz" aria-label="Interactive practice quiz">
                <header>
                  <div><span className="ai-assistant-mark"><Check size={15} /></span><div><h2>{practiceQuiz.title}</h2><p>{subject}{grade ? ` · ${grade}` : ''} · {difficulty}</p></div></div>
                  <button type="button" onClick={() => { quizAnswerLocks.current.clear(); setPracticeQuiz(null); setQuizAnswers({}); setDraft('') }}>New quiz</button>
                </header>
                <p className="ai-quiz-progress">
                  {Object.keys(quizAnswers).length} of 5 answered
                  <span>{Object.entries(quizAnswers).filter(([index, choice]) => practiceQuiz.questions[Number(index)].answer === choice).length} correct</span>
                </p>
                {mistakeBookNotice && <p className="ai-quiz-progress" role="status">{mistakeBookNotice}</p>}
                {practiceQuiz.questions.map((question, index) => {
                  const selectedAnswer = quizAnswers[index]
                  const answered = selectedAnswer !== undefined
                  const isCorrect = answered && selectedAnswer === question.answer
                  return (
                    <article className="ai-quiz-question" key={`${index}-${question.prompt}`}>
                      <strong>{index + 1}. {question.prompt}</strong>
                      <div className="ai-quiz-options">
                        {question.options.map(option => (
                          <button
                            key={option.id}
                            type="button"
                            aria-pressed={selectedAnswer === option.id}
                            disabled={answered}
                            className={`${selectedAnswer === option.id ? 'is-selected' : ''} ${answered && option.id === question.answer ? 'is-correct' : ''}`}
                            onClick={() => selectQuizAnswer(index, question, option.id)}
                          >
                            <span>{option.id}</span>{option.text}
                          </button>
                        ))}
                      </div>
                      {answered && (
                        <div className={`ai-quiz-feedback ${isCorrect ? 'is-correct' : 'is-incorrect'}`} role="status">
                          <strong>{isCorrect ? 'Correct!' : `Not quite — the answer is ${question.answer}.`}</strong>
                          <p>{question.explanation}</p>
                        </div>
                      )}
                    </article>
                  )
                })}
              </section>
            )}
          </div>

          <div className="ai-composer-area">
            {requestError && (
              <div className="ai-request-error" role="alert">
                <TriangleAlert size={16} />
                <span>{requestError}</span>
                <button type="button" disabled={isSending || !messages.length || messages.at(-1)?.role !== 'user'} onClick={retryResponse}>Retry</button>
              </div>
            )}
            {documentError && <div className="ai-request-error" role="alert"><AlertCircle size={16} /><span>{documentError}</span></div>}
            {copyStatus && <span className="ai-copy-status" role="status">{copyStatus}</span>}
            {noteStatus && <span className={`ai-copy-status ${noteStatus.error ? 'is-error' : ''}`} role={noteStatus.error ? 'alert' : 'status'}>{noteStatus.message}</span>}

            {attachments.length > 0 && (
              <div className="ai-attachments" aria-label="Documents attached to this conversation">
                <div className="ai-attachments-heading">
                  <span><Paperclip size={14} /> Attached study materials</span>
                  <small>{formatSize(attachedBytes)} total</small>
                </div>
                <div className="ai-attachment-list">
                  {attachments.map(document => (
                    <div className={`ai-attachment-item is-${document.status}`} key={document.id}>
                      {document.mime_type.startsWith('image/') ? <Image size={16} /> : <FileText size={16} />}
                      <span className="ai-attachment-name" title={document.name}>{document.name}</span>
                      <small>{formatSize(document.size_bytes)}</small>
                      <span className="ai-attachment-status">
                        {document.status === 'processing' && <LoaderCircle className="ai-spin" size={13} />}
                        {document.status === 'ready' ? 'Ready' : document.status === 'processing' ? 'Processing' : document.status === 'unsupported' ? 'Stored only' : document.status === 'error' ? 'Needs attention' : 'Queued'}
                      </span>
                      {document.status === 'error' && isAnalyzable(document) && (
                        <button type="button" aria-label={`Retry processing ${document.name}`} disabled={isAttaching} onClick={() => retryDocumentProcessing(document)}>Retry</button>
                      )}
                      <button type="button" aria-label={`Remove ${document.name} from this conversation`} disabled={isAttaching || isSending || isUploading} onClick={() => removeAttachment(document.id)}><X size={14} /></button>
                      {document.error && <small className="ai-attachment-error">{document.error}</small>}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {uploadResults.length > 0 && (
              <div className="ai-upload-results" aria-live="polite">
                {uploadResults.map(result => (
                  <div className={`ai-upload-result is-${result.status}`} key={result.id}>
                    {result.status === 'uploading' ? <LoaderCircle className="ai-spin" size={14} /> :
                      result.status === 'complete' ? <Check size={14} /> : result.status === 'error' ? <AlertCircle size={14} /> : <FileText size={14} />}
                    <span>{result.name}</span><small>{formatSize(result.size)}</small><span>{result.message}</span>
                  </div>
                ))}
              </div>
            )}

            <form
              className={`ai-composer ${dragging ? 'is-dragging' : ''}`}
              onSubmit={sendMessage}
              onDragOver={event => { event.preventDefault(); setDragging(true) }}
              onDragLeave={() => setDragging(false)}
              onDrop={event => {
                event.preventDefault()
                setDragging(false)
                uploadFiles(event.dataTransfer.files)
              }}
            >
              <label className="visually-hidden" htmlFor="ai-chat-input">Ask StudyMate a question</label>
              <textarea
                ref={composerRef}
                id="ai-chat-input"
                value={draft}
                onChange={event => setDraft(event.target.value)}
                onKeyDown={handleComposerKeyDown}
                maxLength={maxMessageChars}
                placeholder={studyTools.find(tool => tool.id === selectedTool)?.placeholder}
                rows={2}
                disabled={isSending || historyLoading || conversationLoading || !historyReady}
              />
              <div className="ai-composer-footer">
                <div className="ai-composer-tools">
                  <button type="button" onClick={() => fileInputRef.current?.click()} disabled={isUploading || isSending || isAttaching || !historyReady} aria-label="Upload a study document">
                    {isUploading ? <LoaderCircle className="ai-spin" size={15} /> : <Upload size={15} />}<span>Upload</span>
                  </button>
                  <button type="button" onClick={openDocumentPicker} disabled={documentsLoading || isSending || isUploading || isAttaching || !historyReady} aria-label="Add from My Documents">
                    <FilePlus2 size={15} /><span>Add from My Documents</span>
                  </button>
                  <input
                    ref={fileInputRef}
                    className="ai-file-input"
                    type="file"
                    accept={ACCEPTED_STUDY_DOCUMENTS}
                    multiple
                    onChange={event => { uploadFiles(event.target.files); event.target.value = '' }}
                    aria-label="Choose files to upload"
                  />
                </div>
                <span>Enter to send · Shift + Enter for a new line · {draft.length}/{maxMessageChars}</span>
                <button type="submit" disabled={!draft.trim() || isSending || historyLoading || conversationLoading || isUploading || !historyReady || notReadyAttachments.length > 0} aria-label={isSending ? 'Sending message' : 'Send message'}>
                  {isSending ? <span className="ai-send-spinner" /> : <Send size={16} />}
                  <span>{isSending ? 'Thinking' : 'Send'}</span>
                </button>
              </div>
            </form>
            <p className="ai-document-limit">PDF, TXT, JPG, PNG can be analyzed (up to 8 MB each); other accepted files are saved but not AI-readable. Upload limit: {formatSize(MAX_STUDY_DOCUMENT_SIZE)}.</p>
            <p className="ai-privacy-note">Only attached files are sent to Gemini for analysis. Extracted text is cached in your owner-protected Supabase account for follow-up questions.</p>
            <p className="ai-disclaimer">AI can make mistakes. Check important information with your course materials.</p>
          </div>
        </section>
      </main>

      {documentPickerOpen && (
        <div className="ai-modal-backdrop" role="presentation" onClick={() => setDocumentPickerOpen(false)}>
          <section
            className="ai-document-picker"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ai-document-picker-title"
            onClick={event => event.stopPropagation()}
          >
            <header>
              <div>
                <span className="ai-studio-eyebrow"><FilePlus2 size={14} /> EXISTING STUDY FILES</span>
                <h2 id="ai-document-picker-title">Add from My Documents</h2>
                <p>Select materials you’ve already uploaded. They won’t be uploaded again.</p>
              </div>
              <button type="button" aria-label="Close document picker" onClick={() => setDocumentPickerOpen(false)}><X size={18} /></button>
            </header>
            <div className="ai-picker-tools">
              <label className="ai-history-search">
                <Search size={15} />
                <span className="visually-hidden">Search documents</span>
                <input value={documentSearch} onChange={event => setDocumentSearch(event.target.value)} placeholder="Search by document name..." />
              </label>
              <select aria-label="Filter documents by subject" value={documentSubject} onChange={event => setDocumentSubject(event.target.value)}>
                <option value="">All subjects</option>
                {documentSubjects.map(value => <option key={value} value={value}>{value}</option>)}
              </select>
            </div>
            <div className="ai-picker-list">
              {documentsLoading ? (
                <div className="ai-picker-empty" role="status"><LoaderCircle className="ai-spin" size={19} /> Loading your documents…</div>
              ) : filteredDocuments.length ? filteredDocuments.map(document => {
                const attached = attachments.some(item => item.id === document.id)
                const checked = selectedDocumentIds.includes(document.id)
                return (
                  <label className={`ai-picker-document ${attached ? 'is-attached' : ''}`} key={document.id}>
                    <input
                      type="checkbox"
                      checked={attached || checked}
                      disabled={attached}
                      onChange={event => setSelectedDocumentIds(current => event.target.checked
                        ? [...current, document.id]
                        : current.filter(id => id !== document.id))}
                    />
                    <span className="ai-picker-file-icon">{document.mime_type.startsWith('image/') ? <Image size={17} /> : <FileText size={17} />}</span>
                    <span className="ai-picker-document-main">
                      <strong>{document.name}</strong>
                      <small>{document.subject || 'Other'} · {document.name.split('.').pop()?.toUpperCase()} · {formatSize(document.size_bytes)}</small>
                    </span>
                    <span className={`ai-picker-support ${isAnalyzable(document) && document.size_bytes <= maxAiDocumentSize ? 'is-supported' : ''}`}>
                      {attached ? 'Attached' : isAnalyzable(document) && document.size_bytes <= maxAiDocumentSize ? 'AI-ready' : 'Stored only'}
                    </span>
                  </label>
                )
              }) : (
                <div className="ai-picker-empty">
                  <FileText size={20} />
                  <span>{availableDocuments.length ? 'No documents match your search.' : 'No documents yet. Upload a study file to My Documents first.'}</span>
                </div>
              )}
            </div>
            {documentError && <p className="ai-picker-error" role="alert"><AlertCircle size={15} />{documentError}</p>}
            <footer>
              <span>Analysis supports PDF, TXT, JPG, and PNG up to 8 MB each.</span>
              <div>
                <button type="button" className="ai-picker-cancel" onClick={() => setDocumentPickerOpen(false)}>Cancel</button>
                <button
                  type="button"
                  className="ai-picker-add"
                  disabled={!selectedDocumentIds.length || isAttaching || documentsLoading}
                  onClick={() => attachDocuments(availableDocuments.filter(document => selectedDocumentIds.includes(document.id)))}
                >
                  {isAttaching ? <LoaderCircle className="ai-spin" size={15} /> : <Paperclip size={15} />}
                  {isAttaching ? 'Attaching…' : `Attach ${selectedDocumentIds.length || ''}`}
                </button>
              </div>
            </footer>
          </section>
        </div>
      )}
    </div>
  )
}
