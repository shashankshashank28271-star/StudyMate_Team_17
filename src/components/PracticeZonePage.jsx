import { useMemo, useRef, useState } from 'react'
import {
  AlertCircle, ArrowLeft, ArrowRight, BookOpen, Check, CheckCircle2, ChevronDown,
  CircleHelp, ClipboardList, FileText, FileUp, LoaderCircle, RefreshCw, Search,
  Sparkles, Target, Trash2, Upload, X,
} from 'lucide-react'
import { supabase } from '../auth/supabase'
import {
  ACCEPTED_STUDY_DOCUMENTS, MAX_STUDY_DOCUMENT_SIZE, STUDY_DOCUMENT_COLUMNS,
  uploadStudyDocument, validateStudyDocument,
} from '../services/studyDocuments'
import {
  MAX_PRACTICE_DOCUMENTS, MAX_PRACTICE_DOCUMENT_SIZE, MAX_PRACTICE_QUESTIONS,
  PRACTICE_DIFFICULTIES, PRACTICE_FORMATS, gradePracticeAnswer, validatePracticeSet,
} from '../services/practiceZone'
import { createMistakeBookId, recordMistakeBookEvent } from '../services/mistakeBook'

const fileTypeLabel = file => file.name.split('.').pop()?.toUpperCase() || 'FILE'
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
  return error?.message || fallback
}

function optionDescription(question) {
  if (question.type === 'multiple_choice') return 'Select one answer.'
  if (question.type === 'multiple_select') return 'Select every correct answer.'
  if (question.type === 'true_false') return 'Choose True or False.'
  if (question.type === 'numerical') return 'Enter a number.'
  if (question.type === 'long_answer') return 'Write a complete response.'
  if (question.type === 'fill_blank') return 'Complete the missing information.'
  return 'Write a concise answer.'
}

export default function PracticeZonePage({ user }) {
  const fileInputRef = useRef(null)
  const [sourceMode, setSourceMode] = useState('subject')
  const [subject, setSubject] = useState('')
  const [topic, setTopic] = useState('')
  const [grade, setGrade] = useState('')
  const [board, setBoard] = useState('')
  const [difficulty, setDifficulty] = useState('Medium')
  const [questionCount, setQuestionCount] = useState(10)
  const [questionFormat, setQuestionFormat] = useState('mixed')
  const [pageRange, setPageRange] = useState('')
  const [instantFeedback, setInstantFeedback] = useState(false)
  const [uploadedFiles, setUploadedFiles] = useState([])
  const [selectedDocuments, setSelectedDocuments] = useState([])
  const [availableDocuments, setAvailableDocuments] = useState([])
  const [pickerOpen, setPickerOpen] = useState(false)
  const [pickerLoading, setPickerLoading] = useState(false)
  const [pickerSearch, setPickerSearch] = useState('')
  const [pickerError, setPickerError] = useState('')
  const [dragging, setDragging] = useState(false)
  const [uploadError, setUploadError] = useState('')
  const [generationError, setGenerationError] = useState('')
  const [generating, setGenerating] = useState(false)
  const [processingIds, setProcessingIds] = useState([])
  const [processingMessage, setProcessingMessage] = useState('')
  const [generated, setGenerated] = useState(null)
  const [regeneratingIndex, setRegeneratingIndex] = useState(null)
  const [phase, setPhase] = useState('setup')
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0)
  const [answers, setAnswers] = useState([])
  const [answerError, setAnswerError] = useState('')
  const [checkingAnswer, setCheckingAnswer] = useState(false)
  const [mistakeBookNotice, setMistakeBookNotice] = useState('')

  const selectedIds = useMemo(() => selectedDocuments.map(document => document.id), [selectedDocuments])
  const filteredDocuments = useMemo(() => {
    const query = pickerSearch.trim().toLocaleLowerCase()
    return availableDocuments.filter(document => !query || document.name.toLocaleLowerCase().includes(query))
  }, [availableDocuments, pickerSearch])
  const currentQuestion = generated?.questions[currentQuestionIndex]
  const currentAnswer = answers[currentQuestionIndex]
  const completedAnswers = answers.filter(answer => answer?.submitted)
  const correctCount = completedAnswers.filter(answer => answer.isCorrect).length
  const allQuestionsAnswered = Boolean(generated?.questions.length) && completedAnswers.length === generated.questions.length

  function updateUploadedFile(id, updates) {
    setUploadedFiles(current => current.map(file => file.id === id ? { ...file, ...updates } : file))
  }

  function removeSelectedDocument(documentId) {
    setSelectedDocuments(current => current.filter(document => document.id !== documentId))
  }

  async function processSelectedDocuments(documents) {
    const ids = [...new Set(documents.map(document => document.id))]
    if (!ids.length || !supabase) return
    setProcessingIds(ids)
    setProcessingMessage(`Reading ${ids.length === 1 ? 'your material' : `${ids.length} materials`} securely…`)
    const { data, error } = await supabase.functions.invoke('ai-chat', {
      body: { action: 'process-documents', documentIds: ids },
    })
    setProcessingIds([])
    setProcessingMessage('')
    if (error) throw new Error(await getFunctionError(error, data, 'The secure document processor is unavailable.'))
    if (!Array.isArray(data?.documents)) throw new Error('The document processor returned an invalid response.')

    const resultsById = new Map(data.documents.map(result => [result.documentId, result]))
    for (const document of documents) {
      const result = resultsById.get(document.id)
      updateUploadedFile(document.id, {
        status: result?.status === 'ready' ? 'ready' : 'error',
        message: result?.status === 'ready'
          ? 'Processed and ready for practice.'
          : (result?.error || 'This file could not be processed.'),
      })
    }
    const failedResult = data.documents.find(result => result.status !== 'ready')
    if (failedResult) {
      throw new Error(`${failedResult.name || 'A selected document'}: ${failedResult.error || 'Could not read this material.'}`)
    }
  }

  async function uploadFiles(fileList) {
    const files = Array.from(fileList || [])
    if (!files.length) return
    if (!user?.id || !supabase) {
      setUploadError('Sign in to upload study materials.')
      return
    }
    if (files.length + selectedDocuments.length > MAX_PRACTICE_DOCUMENTS) {
      setUploadError(`Use up to ${MAX_PRACTICE_DOCUMENTS} documents in one practice set.`)
      return
    }
    setUploadError('')

    const rows = files.map((file, index) => ({
      id: `${Date.now()}-${index}-${globalThis.crypto.randomUUID()}`,
      name: file.name,
      size: file.size,
      progress: 0,
      status: 'queued',
      message: 'Waiting to upload.',
      document: null,
    }))
    setUploadedFiles(current => [...rows, ...current])
    const uploaded = []

    for (let index = 0; index < files.length; index += 1) {
      const file = files[index]
      const row = rows[index]
      const validationError = validateStudyDocument(file)
      if (validationError) {
        updateUploadedFile(row.id, { status: 'error', message: validationError })
        continue
      }
      if (file.size > MAX_PRACTICE_DOCUMENT_SIZE) {
        updateUploadedFile(row.id, {
          status: 'error',
          message: `AI processing is limited to ${formatSize(MAX_PRACTICE_DOCUMENT_SIZE)} per file. Reduce the file size or choose a smaller section.`,
        })
        continue
      }

      updateUploadedFile(row.id, { status: 'uploading', message: 'Uploading to your private My Documents library…' })
      try {
        const document = await uploadStudyDocument({
          userId: user.id,
          file,
          subject: subject.trim() || 'Other',
          category: 'Practice materials',
          onUploadProgress: progress => updateUploadedFile(row.id, { progress: progress.percent }),
        })
        uploaded.push(document)
        setSelectedDocuments(current => [...current.filter(item => item.id !== document.id), document])
        setAvailableDocuments(current => [document, ...current.filter(item => item.id !== document.id)])
        updateUploadedFile(row.id, {
          status: 'processing',
          message: 'Uploaded. Preparing document text for question generation…',
          document,
          progress: 100,
        })
      } catch (error) {
        updateUploadedFile(row.id, {
          status: 'error',
          message: error instanceof Error ? error.message : 'Upload failed.',
        })
      }
    }

    if (uploaded.length) {
      try {
        await processSelectedDocuments(uploaded)
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Document processing failed.'
        for (const document of uploaded) {
          const row = rows.find(item => item.name === document.name)
          if (row) updateUploadedFile(row.id, { status: 'error', message })
        }
      }
    }
  }

  async function openDocumentPicker() {
    if (!user?.id || !supabase) {
      setPickerError('Sign in to browse My Documents.')
      setPickerOpen(true)
      return
    }
    setPickerOpen(true)
    setPickerLoading(true)
    setPickerError('')
    setPickerSearch('')
    try {
      const { data, error } = await supabase
        .from('documents')
        .select(STUDY_DOCUMENT_COLUMNS)
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
      if (error) throw new Error(error.message)
      setAvailableDocuments(data || [])
    } catch (error) {
      setPickerError(`Could not load My Documents: ${error instanceof Error ? error.message : 'Unexpected network error.'}`)
    } finally {
      setPickerLoading(false)
    }
  }

  function toggleDocument(document) {
    setPickerError('')
    setSelectedDocuments(current => {
      const exists = current.some(item => item.id === document.id)
      if (exists) return current.filter(item => item.id !== document.id)
      if (current.length >= MAX_PRACTICE_DOCUMENTS) {
        setPickerError(`Select up to ${MAX_PRACTICE_DOCUMENTS} documents for one practice set.`)
        return current
      }
      return [...current, document]
    })
  }

  function buildRequest(replaceIndex = null) {
    const sourceDocuments = sourceMode === 'materials' ? selectedDocuments : []
    if (sourceMode === 'subject' && !subject.trim()) throw new Error('Enter a subject before generating questions.')
    if (sourceMode === 'materials' && !sourceDocuments.length) throw new Error('Upload a study material or choose one from My Documents.')
    const count = replaceIndex === null ? Number(questionCount) : 1
    if (!Number.isInteger(count) || count < 1 || count > MAX_PRACTICE_QUESTIONS) {
      throw new Error(`Choose between 1 and ${MAX_PRACTICE_QUESTIONS} questions.`)
    }
    if (pageRange.trim() && !/^\d+(?:-\d+)?(?:\s*,\s*\d+(?:-\d+)?)*$/.test(pageRange.trim())) {
      throw new Error('Enter pages like 2-5 or 2,4,6.')
    }
    return {
      sourceDocuments,
      questionCount: count,
      practice: {
        source: sourceMode === 'subject' ? 'subject' : 'documents',
        subject: subject.trim(),
        topic: topic.trim(),
        grade: grade.trim(),
        board: board.trim(),
        difficulty,
        questionCount: count,
        format: questionFormat,
        pageRange: pageRange.trim(),
        avoidQuestions: replaceIndex === null
          ? []
          : generated.questions.filter((_, index) => index !== replaceIndex).map(question => question.prompt),
      },
    }
  }

  async function generateQuestions(replaceIndex = null) {
    setGenerationError('')
    let request
    try {
      request = buildRequest(replaceIndex)
    } catch (error) {
      setGenerationError(error instanceof Error ? error.message : 'Check your practice settings.')
      return
    }
    if (!supabase) {
      setGenerationError('The secure StudyMate AI service is not configured.')
      return
    }

    setGenerating(replaceIndex === null)
    setRegeneratingIndex(replaceIndex)
    if (request.sourceDocuments.length) {
      setProcessingIds(request.sourceDocuments.map(document => document.id))
      setProcessingMessage('Checking and preparing your private study materials…')
    }
    try {
      const { data, error } = await supabase.functions.invoke('ai-chat', {
        body: {
          action: 'generate-practice-set',
          practice: request.practice,
          documentIds: request.sourceDocuments.map(document => document.id),
        },
      })
      if (error) throw new Error(await getFunctionError(error, data, 'The secure AI practice service is unavailable.'))
      if (data?.error) throw new Error(data.error)
      const questions = validatePracticeSet(data, request.questionCount, questionFormat)
        .map(question => ({ ...question, id: createMistakeBookId() }))
      const title = typeof data.title === 'string' && data.title.trim()
        ? data.title.trim()
        : sourceMode === 'subject' ? `${subject.trim()} practice` : 'Study material practice'
      const sourceNames = request.sourceDocuments.map(document => document.name)

      if (replaceIndex !== null && generated) {
        setGenerated(current => ({
          ...current,
          questions: current.questions.map((question, index) => index === replaceIndex ? questions[0] : question),
        }))
      } else {
        setGenerated({
          sessionId: createMistakeBookId(),
          title,
          questions,
          sourceMode,
          subject: subject.trim(),
          topic: topic.trim(),
          grade: grade.trim(),
          board: board.trim(),
          difficulty,
          format: questionFormat,
          sourceNames,
          sourceDocumentIds: request.sourceDocuments.map(document => document.id),
          pageRange: pageRange.trim(),
        })
        setAnswers([])
        setPhase('preview')
      }
      if (request.sourceDocuments.length) {
        setUploadedFiles(current => current.map(file => (
          request.sourceDocuments.some(document => document.id === file.document?.id)
            ? { ...file, status: 'ready', message: 'Processed and used for this practice set.' }
            : file
        )))
      }
    } catch (error) {
      setGenerationError(error instanceof Error ? error.message : 'Question generation failed. Please try again.')
    } finally {
      setGenerating(false)
      setRegeneratingIndex(null)
      setProcessingIds([])
      setProcessingMessage('')
    }
  }

  function updateQuestion(index, updates) {
    setGenerated(current => ({
      ...current,
      questions: current.questions.map((question, questionIndex) => (
        questionIndex === index ? { ...question, ...updates } : question
      )),
    }))
  }

  function removeQuestion(index) {
    setGenerated(current => ({ ...current, questions: current.questions.filter((_, questionIndex) => questionIndex !== index) }))
  }

  function startPractice() {
    if (!generated?.questions.length) {
      setGenerationError('Keep at least one question before starting practice.')
      return
    }
    if (generated.questions.some(question => !question.prompt.trim() || !question.answer?.trim() && question.type !== 'multiple_select')) {
      setGenerationError('Every question needs a prompt and an answer before you start.')
      return
    }
    setAnswers([])
    setCurrentQuestionIndex(0)
    setAnswerError('')
    setPhase('test')
  }

  function setCurrentAnswer(value) {
    setAnswers(current => {
      const updated = [...current]
      updated[currentQuestionIndex] = { ...(updated[currentQuestionIndex] || {}), value, submitted: false }
      return updated
    })
    setAnswerError('')
  }

  function toggleMultipleSelection(optionId) {
    const selected = Array.isArray(currentAnswer?.value) ? currentAnswer.value : []
    setCurrentAnswer(selected.includes(optionId)
      ? selected.filter(value => value !== optionId)
      : [...selected, optionId])
  }

  async function submitAnswer() {
    const answer = currentAnswer?.value
    if (answer === undefined || answer === '' || Array.isArray(answer) && answer.length === 0) {
      setAnswerError('Enter or select an answer first.')
      return
    }
    setCheckingAnswer(true)
    setAnswerError('')
    try {
      let isCorrect = gradePracticeAnswer(currentQuestion, answer)
      let feedback = ''
      if (isCorrect === null) {
        if (!supabase) throw new Error('The secure answer evaluator is not configured.')
        const { data, error } = await supabase.functions.invoke('ai-chat', {
          body: {
            action: 'evaluate-study-answer',
            question: {
              type: 'open_ended',
              prompt: currentQuestion.prompt,
              answer: currentQuestion.answer,
              gradingCriteria: currentQuestion.gradingCriteria,
            },
            studentAnswer: String(answer),
          },
        })
        if (error) throw new Error(await getFunctionError(error, data, 'The answer could not be evaluated securely.'))
        if (typeof data?.isCorrect !== 'boolean') throw new Error('The answer evaluator returned an invalid result.')
        isCorrect = data.isCorrect
        feedback = data.feedback || ''
      }
      setAnswers(current => {
        const updated = [...current]
        updated[currentQuestionIndex] = {
          ...updated[currentQuestionIndex],
          submitted: true,
          isCorrect,
          feedback,
        }
        return updated
      })
      if (!isCorrect && user?.id) {
        const formatAnswer = value => Array.isArray(value)
          ? value.map(id => currentQuestion.options?.find(option => option.id === id)?.text || id).join(', ')
          : currentQuestion.options?.find(option => option.id === value)
            ? `${value}. ${currentQuestion.options.find(option => option.id === value).text}`
            : String(value)
        const submittedAnswer = formatAnswer(answer)
        const expectedAnswer = currentQuestion.type === 'multiple_select'
          ? formatAnswer(currentQuestion.correctAnswers)
          : formatAnswer(currentQuestion.answer)
        try {
          const result = await recordMistakeBookEvent(user.id, {
            id: createMistakeBookId(),
            sourceActivity: 'practice_zone',
            sourceSessionId: generated.sessionId || createMistakeBookId(),
            sourceQuestionId: currentQuestion.id || createMistakeBookId(),
            sourceDetails: {
              mode: generated.sourceMode,
              documents: generated.sourceNames || [],
              documentIds: generated.sourceDocumentIds || [],
              pageRange: generated.pageRange || '',
              grade: generated.grade || '',
              board: generated.board || '',
            },
            subject: generated.subject || currentQuestion.subject || '',
            topic: currentQuestion.topic || generated.topic || currentQuestion.sourceReference || '',
            question: currentQuestion.prompt,
            questionType: currentQuestion.type,
            questionData: currentQuestion,
            incorrectAnswer: submittedAnswer,
            correctAnswer: expectedAnswer,
            explanation: currentQuestion.explanation || '',
            difficulty: currentQuestion.difficulty || generated.difficulty || 'Medium',
          }, {
            id: createMistakeBookId(),
            submittedAnswer,
            isCorrect: false,
            attemptType: 'original',
            feedback,
            questionSnapshot: currentQuestion,
          })
          setMistakeBookNotice(result.error
            ? `Incorrect answer recorded in this browser; it could not sync to your account: ${result.error.message}`
            : 'This incorrect answer was added to your Mistake Book.')
        } catch (error) {
          setMistakeBookNotice(`The answer was checked, but its Mistake Book record could not be saved: ${error instanceof Error ? error.message : 'Storage error.'}`)
        }
      }
    } catch (error) {
      setAnswerError(error instanceof Error ? error.message : 'Could not check this answer.')
    } finally {
      setCheckingAnswer(false)
    }
  }

  function advanceQuestion() {
    if (currentQuestionIndex + 1 >= generated.questions.length) {
      setPhase('results')
      return
    }
    setCurrentQuestionIndex(index => index + 1)
  }

  function resetPractice() {
    setPhase('setup')
    setGenerated(null)
    setAnswers([])
    setAnswerError('')
    setGenerationError('')
  }

  function handleDrop(event) {
    event.preventDefault()
    setDragging(false)
    uploadFiles(event.dataTransfer.files)
  }

  const formatLabel = value => PRACTICE_FORMATS.find(format => format.value === value)?.label || value
  const progressPercent = generated?.questions.length
    ? Math.round((completedAnswers.length / generated.questions.length) * 100)
    : 0

  return (
    <div className="practice-zone-page">
      <header className="practice-zone-heading">
        <div>
          <span className="practice-zone-eyebrow"><Target size={14} /> YOUR PERSONAL PRACTICE SPACE</span>
          <h1>Practice Zone</h1>
          <p>Build a focused practice set from any subject or your own study materials.</p>
        </div>
        {phase !== 'setup' && (
          <button type="button" className="practice-secondary-button" onClick={resetPractice}>
            <ArrowLeft size={16} /> New practice
          </button>
        )}
      </header>

      {phase === 'setup' && (
        <>
          <div className="practice-source-tabs" role="tablist" aria-label="Practice question source">
            <button type="button" role="tab" aria-selected={sourceMode === 'subject'} className={sourceMode === 'subject' ? 'is-active' : ''} onClick={() => { setSourceMode('subject'); setGenerationError('') }}>
              <BookOpen size={17} /><span><strong>Generate by subject</strong><small>Choose any subject and topic</small></span>
            </button>
            <button type="button" role="tab" aria-selected={sourceMode === 'materials'} className={sourceMode === 'materials' ? 'is-active' : ''} onClick={() => { setSourceMode('materials'); setGenerationError('') }}>
              <FileText size={17} /><span><strong>Generate from materials</strong><small>Use your own notes and documents</small></span>
            </button>
          </div>

          <section className="practice-setup-card">
            <header className="practice-section-heading">
              <span className="practice-icon"><Sparkles size={18} /></span>
              <div>
                <h2>{sourceMode === 'subject' ? 'Create a custom practice set' : 'Choose your study materials'}</h2>
                <p>{sourceMode === 'subject' ? 'No subject list. Enter the subject or chapter you want to practise.' : 'Upload new files or select materials already in My Documents.'}</p>
              </div>
            </header>

            {sourceMode === 'subject' ? (
              <div className="practice-form-grid">
                <label className="practice-field practice-field-wide">
                  <span>Subject <b aria-hidden="true">*</b></span>
                  <input value={subject} onChange={event => setSubject(event.target.value)} maxLength={80} placeholder="Any subject, e.g. History, Economics, Astronomy…" required />
                </label>
                <label className="practice-field practice-field-wide">
                  <span>Topic or chapter <small>Optional</small></span>
                  <input value={topic} onChange={event => setTopic(event.target.value)} maxLength={160} placeholder="e.g. World War II, Demand and Supply, Python loops" />
                </label>
                <label className="practice-field">
                  <span>Class / grade <small>Optional</small></span>
                  <input value={grade} onChange={event => setGrade(event.target.value)} maxLength={40} placeholder="e.g. Grade 10" />
                </label>
                <label className="practice-field">
                  <span>Board / syllabus <small>Optional</small></span>
                  <input value={board} onChange={event => setBoard(event.target.value)} maxLength={60} placeholder="e.g. CBSE, AP, IB" />
                </label>
              </div>
            ) : (
              <>
                <div
                  className={`practice-dropzone ${dragging ? 'is-dragging' : ''}`}
                  onDragOver={event => { event.preventDefault(); setDragging(true) }}
                  onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false) }}
                  onDrop={handleDrop}
                >
                  <span className="practice-drop-icon"><FileUp size={21} /></span>
                  <strong>Drop your learning materials here</strong>
                  <span>PDF, DOC, DOCX, PPT, PPTX, TXT, JPG, JPEG, PNG · up to {formatSize(MAX_PRACTICE_DOCUMENT_SIZE)} each for AI processing</span>
                  <button type="button" className="practice-secondary-button" onClick={() => fileInputRef.current?.click()}><Upload size={15} /> Browse files</button>
                  <input
                    ref={fileInputRef}
                    className="practice-hidden-input"
                    type="file"
                    accept={ACCEPTED_STUDY_DOCUMENTS}
                    multiple
                    onChange={event => { uploadFiles(event.target.files); event.target.value = '' }}
                    aria-label="Choose study materials to upload"
                  />
                </div>
                {uploadError && <p className="practice-alert" role="alert"><AlertCircle size={16} />{uploadError}</p>}

                <div className="practice-document-actions">
                  <span>Or use documents you already uploaded</span>
                  <button type="button" className="practice-secondary-button" onClick={openDocumentPicker}><Search size={15} /> Choose from My Documents</button>
                </div>

                {uploadedFiles.length > 0 && (
                  <div className="practice-upload-list" aria-label="Uploaded study materials">
                    {uploadedFiles.map(file => (
                      <article className={`practice-upload-item is-${file.status}`} key={file.id}>
                        <span className="practice-file-icon"><FileText size={17} /></span>
                        <div className="practice-upload-info">
                          <div><strong>{file.name}</strong><span>{fileTypeLabel(file)} · {formatSize(file.size)}</span></div>
                          <small>{file.message}</small>
                          {file.status === 'uploading' && (
                            <progress max="100" value={file.progress} aria-label={`Uploading ${file.name}`} />
                          )}
                        </div>
                        {file.status === 'ready'
                          ? <CheckCircle2 className="practice-upload-status" size={18} />
                          : file.status === 'uploading' || file.status === 'processing'
                            ? <LoaderCircle className="practice-spin practice-upload-status" size={17} />
                            : file.status === 'error'
                              ? <AlertCircle className="practice-upload-status" size={17} />
                              : null}
                        {file.document && (
                          <button type="button" className="practice-icon-button" aria-label={`Remove ${file.name} from this practice`} onClick={() => removeSelectedDocument(file.document.id)}><X size={15} /></button>
                        )}
                      </article>
                    ))}
                  </div>
                )}

                {selectedDocuments.length > 0 && (
                  <div className="practice-selected-documents">
                    <strong>Selected sources ({selectedDocuments.length}/{MAX_PRACTICE_DOCUMENTS})</strong>
                    {selectedDocuments.map(document => (
                      <span key={document.id}>{document.name}<button type="button" aria-label={`Remove ${document.name}`} onClick={() => removeSelectedDocument(document.id)}><X size={13} /></button></span>
                    ))}
                  </div>
                )}

                <div className="practice-form-grid practice-material-context">
                  <label className="practice-field practice-field-wide">
                    <span>Focus topic or chapter <small>Optional</small></span>
                    <input value={topic} onChange={event => setTopic(event.target.value)} maxLength={160} placeholder="Focus the questions on a specific part of the material" />
                  </label>
                  <label className="practice-field">
                    <span>Class / grade <small>Optional</small></span>
                    <input value={grade} onChange={event => setGrade(event.target.value)} maxLength={40} placeholder="e.g. Grade 10" />
                  </label>
                  <label className="practice-field">
                    <span>Board / syllabus <small>Optional</small></span>
                    <input value={board} onChange={event => setBoard(event.target.value)} maxLength={60} placeholder="Optional" />
                  </label>
                  <label className="practice-field">
                    <span>Page range <small>Optional</small></span>
                    <input value={pageRange} onChange={event => setPageRange(event.target.value)} maxLength={40} placeholder="e.g. 3-8 or 2,5" />
                  </label>
                </div>
              </>
            )}

            <div className="practice-form-grid practice-options-grid">
              <label className="practice-field">
                <span>Difficulty</span>
                <select value={difficulty} onChange={event => setDifficulty(event.target.value)}>
                  {PRACTICE_DIFFICULTIES.map(option => <option key={option}>{option}</option>)}
                </select>
              </label>
              <label className="practice-field">
                <span>Number of questions</span>
                <input type="number" min="1" max={MAX_PRACTICE_QUESTIONS} value={questionCount} onChange={event => setQuestionCount(event.target.value)} />
              </label>
              <label className="practice-field">
                <span>Question format</span>
                <select value={questionFormat} onChange={event => setQuestionFormat(event.target.value)}>
                  {PRACTICE_FORMATS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              </label>
              <label className="practice-field practice-feedback-toggle">
                <span>Practice feedback</span>
                <span className="practice-toggle-row">
                  <input type="checkbox" checked={instantFeedback} onChange={event => setInstantFeedback(event.target.checked)} />
                  <span>Show feedback after each answer</span>
                </span>
              </label>
            </div>

            {generationError && <p className="practice-alert" role="alert"><AlertCircle size={16} />{generationError}</p>}
            {processingMessage && <p className="practice-processing-message" role="status"><LoaderCircle className="practice-spin" size={16} />{processingMessage}</p>}
            <div className="practice-generate-row">
              <span>Answers and explanations appear in the preview before the test starts.</span>
              <button
                type="button"
                className="practice-primary-button"
                onClick={() => generateQuestions()}
                disabled={generating || processingIds.length > 0}
              >
                {generating || processingIds.length > 0 ? <LoaderCircle className="practice-spin" size={17} /> : <Sparkles size={17} />}
                {generating ? 'Generating questions…' : processingIds.length ? 'Preparing materials…' : 'Generate questions'}
              </button>
            </div>
          </section>
        </>
      )}

      {phase === 'preview' && generated && (
        <section className="practice-preview">
          <header className="practice-preview-heading">
            <div>
              <span className="practice-zone-eyebrow"><ClipboardList size={14} /> REVIEW BEFORE PRACTICE</span>
              <h2>{generated.title}</h2>
              <p>
                {generated.sourceMode === 'subject'
                  ? [generated.subject, generated.topic].filter(Boolean).join(' · ')
                  : generated.sourceNames.join(', ')}
                {generated.grade ? ` · ${generated.grade}` : ''}
                {generated.board ? ` · ${generated.board}` : ''}
              </p>
            </div>
            <button type="button" className="practice-secondary-button" onClick={() => generateQuestions()} disabled={generating}>
              {generating ? <LoaderCircle className="practice-spin" size={15} /> : <RefreshCw size={15} />} Regenerate set
            </button>
          </header>
          <div className="practice-preview-meta">
            <span>{generated.questions.length} questions</span><span>{generated.difficulty}</span><span>{formatLabel(generated.format)}</span>
            {generated.pageRange && <span>Pages {generated.pageRange}</span>}
            {generated.sourceMode === 'materials' && <span>Based on selected study material</span>}
          </div>
          {generationError && <p className="practice-alert" role="alert"><AlertCircle size={16} />{generationError}</p>}

          <div className="practice-question-list">
            {generated.questions.map((question, index) => (
              <article className="practice-question-card" key={`${index}-${question.type}`}>
                <header className="practice-question-card-heading">
                  <div><span className="practice-question-number">{String(index + 1).padStart(2, '0')}</span><span>{question.type.replaceAll('_', ' ')}</span><span>{question.difficulty}</span></div>
                  <div className="practice-question-actions">
                    <button type="button" aria-label={`Regenerate question ${index + 1}`} disabled={regeneratingIndex !== null || generating} onClick={() => generateQuestions(index)}>
                      {regeneratingIndex === index ? <LoaderCircle className="practice-spin" size={15} /> : <RefreshCw size={15} />}<span>Regenerate</span>
                    </button>
                    <button type="button" aria-label={`Remove question ${index + 1}`} onClick={() => removeQuestion(index)}><Trash2 size={15} /><span>Remove</span></button>
                  </div>
                </header>
                <label className="practice-edit-field">
                  <span>Question</span>
                  <textarea rows="2" value={question.prompt} onChange={event => updateQuestion(index, { prompt: event.target.value })} maxLength={1200} />
                </label>
                {question.options.length > 0 && (
                  <fieldset className="practice-edit-options">
                    <legend>{question.type === 'multiple_select' ? 'Answer options · select all correct' : 'Answer options · mark the correct answer'}</legend>
                    {question.options.map(option => {
                      const correct = question.type === 'multiple_select'
                        ? question.correctAnswers.includes(option.id)
                        : question.answer === option.id
                      return (
                        <div className="practice-edit-option" key={option.id}>
                          <input
                            type={question.type === 'multiple_select' ? 'checkbox' : 'radio'}
                            name={`correct-${index}`}
                            checked={correct}
                            aria-label={`Mark ${option.id} as ${question.type === 'multiple_select' ? 'a' : 'the'} correct answer`}
                            onChange={event => {
                              if (question.type === 'multiple_select') {
                                const next = event.target.checked
                                  ? [...question.correctAnswers, option.id]
                                  : question.correctAnswers.filter(value => value !== option.id)
                                updateQuestion(index, { correctAnswers: next })
                              } else {
                                updateQuestion(index, { answer: option.id })
                              }
                            }}
                          />
                          <b>{option.id}</b>
                          <input value={option.text} onChange={event => updateQuestion(index, {
                            options: question.options.map(item => item.id === option.id ? { ...item, text: event.target.value } : item),
                          })} maxLength={300} aria-label={`Option ${option.id}`} />
                        </div>
                      )
                    })}
                  </fieldset>
                )}
                {!['multiple_select'].includes(question.type) && !question.options.length && (
                  <label className="practice-edit-field">
                    <span>Correct answer</span>
                    <input value={question.answer} onChange={event => updateQuestion(index, { answer: event.target.value })} maxLength={600} />
                  </label>
                )}
                <label className="practice-edit-field">
                  <span>Explanation</span>
                  <textarea rows="2" value={question.explanation} onChange={event => updateQuestion(index, { explanation: event.target.value })} maxLength={1200} />
                </label>
                {question.sourceReference && <small className="practice-source-reference">Source reference: {question.sourceReference}</small>}
              </article>
            ))}
          </div>

          <div className="practice-preview-footer">
            <span>{generated.questions.length} questions ready · correct answers are hidden during the test.</span>
            <button type="button" className="practice-primary-button" disabled={!generated.questions.length} onClick={startPractice}><Target size={17} /> Start practice</button>
          </div>
        </section>
      )}

      {phase === 'test' && generated && currentQuestion && (
        <section className="practice-test-card">
          <header className="practice-test-heading">
            <div>
              <span className="practice-zone-eyebrow"><Target size={14} /> {instantFeedback ? 'INSTANT FEEDBACK' : 'TEST MODE'}</span>
              <h2>{generated.title}</h2>
              <p>Question {currentQuestionIndex + 1} of {generated.questions.length} · {optionDescription(currentQuestion)}</p>
            </div>
            <button type="button" className="practice-secondary-button" onClick={() => setPhase('preview')}><ArrowLeft size={15} /> Back to preview</button>
          </header>
          <div className="practice-progress-track" role="progressbar" aria-label="Practice progress" aria-valuemin="0" aria-valuemax={generated.questions.length} aria-valuenow={completedAnswers.length}>
            <span style={{ width: `${progressPercent}%` }} />
          </div>
          <article className="practice-test-question">
            <span>QUESTION {String(currentQuestionIndex + 1).padStart(2, '0')}</span>
            <h3>{currentQuestion.prompt}</h3>
            {currentQuestion.sourceReference && <small className="practice-source-reference">From {currentQuestion.sourceReference}</small>}
            {currentQuestion.options.length > 0 ? (
              <div className="practice-answer-options">
                {currentQuestion.options.map(option => {
                  const selected = Array.isArray(currentAnswer?.value)
                    ? currentAnswer.value.includes(option.id)
                    : currentAnswer?.value === option.id
                  return (
                    <button
                      type="button"
                      key={option.id}
                      disabled={Boolean(currentAnswer?.submitted)}
                      className={selected ? 'is-selected' : ''}
                      aria-pressed={selected}
                      onClick={() => currentQuestion.type === 'multiple_select'
                        ? toggleMultipleSelection(option.id)
                        : setCurrentAnswer(option.id)}
                    >
                      <b>{option.id}</b><span>{option.text}</span>{selected && <Check size={16} />}
                    </button>
                  )
                })}
              </div>
            ) : currentQuestion.type === 'long_answer' ? (
              <textarea className="practice-test-textarea" rows="6" value={currentAnswer?.value || ''} disabled={Boolean(currentAnswer?.submitted)} onChange={event => setCurrentAnswer(event.target.value)} placeholder="Write your answer…" />
            ) : (
              <input className="practice-test-input" value={currentAnswer?.value || ''} disabled={Boolean(currentAnswer?.submitted)} onChange={event => setCurrentAnswer(event.target.value)} placeholder={currentQuestion.type === 'numerical' ? 'Enter a numerical answer' : 'Type your answer'} />
            )}
            {answerError && <p className="practice-alert" role="alert"><AlertCircle size={15} />{answerError}</p>}
            {mistakeBookNotice && <p className="practice-mistake-notice" role="status">{mistakeBookNotice}</p>}
            {instantFeedback && currentAnswer?.submitted && (
              <div className={`practice-live-feedback ${currentAnswer.isCorrect ? 'is-correct' : 'is-incorrect'}`} role="status">
                <strong>{currentAnswer.isCorrect ? 'Correct — nice work!' : 'Not quite. Review the explanation.'}</strong>
                {currentAnswer.feedback && <p>{currentAnswer.feedback}</p>}
                <p>{currentQuestion.explanation}</p>
                <small>Answer: {currentQuestion.type === 'multiple_select'
                  ? currentQuestion.correctAnswers.map(id => currentQuestion.options.find(option => option.id === id)?.text || id).join(', ')
                  : currentQuestion.type === 'multiple_choice'
                    ? currentQuestion.options.find(option => option.id === currentQuestion.answer)?.text
                    : currentQuestion.answer}</small>
              </div>
            )}
          </article>
          <footer className="practice-test-footer">
            <span>{completedAnswers.length} of {generated.questions.length} submitted</span>
            {!currentAnswer?.submitted ? (
              <button type="button" className="practice-primary-button" disabled={checkingAnswer} onClick={submitAnswer}>
                {checkingAnswer ? <LoaderCircle className="practice-spin" size={16} /> : <Check size={16} />}
                {checkingAnswer ? 'Checking…' : 'Submit answer'}
              </button>
            ) : (
              <button type="button" className="practice-primary-button" onClick={advanceQuestion}>
                {currentQuestionIndex + 1 === generated.questions.length ? 'Finish practice' : 'Next question'}
                {currentQuestionIndex + 1 === generated.questions.length ? <CheckCircle2 size={16} /> : <ArrowRight size={16} />}
              </button>
            )}
          </footer>
        </section>
      )}

      {phase === 'results' && generated && (
        <section className="practice-results-card">
          <span className="practice-results-icon"><CheckCircle2 size={27} /></span>
          <span className="practice-zone-eyebrow">PRACTICE COMPLETE</span>
          <h2>{correctCount} of {generated.questions.length} correct</h2>
          <p>{generated.title} · {Math.round((correctCount / generated.questions.length) * 100)}% score</p>
          <div className="practice-results-list">
            {generated.questions.map((question, index) => (
              <article key={`${index}-${question.prompt}`}>
                <header><span>Question {index + 1}</span><strong className={answers[index]?.isCorrect ? 'is-correct' : 'is-incorrect'}>{answers[index]?.isCorrect ? 'Correct' : 'Review'}</strong></header>
                <p>{question.prompt}</p>
                <small>Your answer: {Array.isArray(answers[index]?.value) ? answers[index].value.join(', ') : answers[index]?.value || '—'}</small>
                <small>Answer: {question.type === 'multiple_choice'
                  ? question.options.find(option => option.id === question.answer)?.text
                  : question.type === 'multiple_select'
                    ? question.correctAnswers.map(id => question.options.find(option => option.id === id)?.text || id).join(', ')
                    : question.answer}</small>
                {answers[index]?.feedback && <small>{answers[index].feedback}</small>}
                <p>{question.explanation}</p>
              </article>
            ))}
          </div>
          <button type="button" className="practice-primary-button" onClick={resetPractice}><RefreshCw size={16} /> Build another practice set</button>
        </section>
      )}

      {pickerOpen && (
        <div className="practice-modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setPickerOpen(false) }}>
          <section className="practice-document-modal" role="dialog" aria-modal="true" aria-labelledby="practice-picker-title">
            <header>
              <div><span className="practice-icon"><FileText size={18} /></span><div><h2 id="practice-picker-title">Choose from My Documents</h2><p>Select up to {MAX_PRACTICE_DOCUMENTS} materials for this practice set.</p></div></div>
              <button type="button" className="practice-icon-button" aria-label="Close document picker" onClick={() => setPickerOpen(false)}><X size={18} /></button>
            </header>
            <label className="practice-picker-search"><Search size={16} /><input value={pickerSearch} onChange={event => setPickerSearch(event.target.value)} placeholder="Search your documents" /><span className="visually-hidden">Search My Documents</span></label>
            {pickerError && <p className="practice-alert" role="alert"><AlertCircle size={15} />{pickerError}</p>}
            <div className="practice-picker-list">
              {pickerLoading ? <p className="practice-picker-empty"><LoaderCircle className="practice-spin" size={17} /> Loading your private documents…</p>
                : filteredDocuments.length ? filteredDocuments.map(document => {
                  const selected = selectedIds.includes(document.id)
                  const tooLarge = Number(document.size_bytes) > MAX_PRACTICE_DOCUMENT_SIZE
                  return (
                    <label className={`practice-picker-row ${selected ? 'is-selected' : ''}`} key={document.id}>
                      <input type="checkbox" checked={selected} disabled={!selected && (selectedDocuments.length >= MAX_PRACTICE_DOCUMENTS || tooLarge)} onChange={() => toggleDocument(document)} />
                      <FileText size={17} />
                      <span><strong>{document.name}</strong><small>{fileTypeLabel(document)} · {formatSize(document.size_bytes)}{tooLarge ? ' · over AI processing limit' : ''}</small></span>
                      {selected && <CheckCircle2 size={16} />}
                    </label>
                  )
                }) : <p className="practice-picker-empty">{availableDocuments.length ? 'No documents match your search.' : 'No documents found. Upload a study material first.'}</p>}
            </div>
            <footer>
              <span>{selectedDocuments.length} selected</span>
              <button type="button" className="practice-primary-button" onClick={() => setPickerOpen(false)}><Check size={15} /> Use selected documents</button>
            </footer>
          </section>
        </div>
      )}
    </div>
  )
}
