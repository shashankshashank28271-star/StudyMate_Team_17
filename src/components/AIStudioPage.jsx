import { lazy, Suspense, useMemo, useRef, useState } from 'react'
import {
  BookOpen, Check, ChevronDown, Copy, History,
  MessageSquareText, Pencil, Plus, Send, Sparkles, Trash2, TriangleAlert,
  UserRound, X,
} from 'lucide-react'
import { supabase } from '../auth/supabase'

const MarkdownMessage = lazy(() => import('./AIMessageRenderer'))
const subjects = ['General Learning', 'Mathematics', 'Physics', 'Chemistry', 'Biology', 'English', 'Computer Science']
const explanationStyles = ['Clear and simple', 'Step by step', 'Use examples', 'Concise summary']
const quickPrompts = [
  { title: 'Explain a concept', prompt: 'Explain a difficult concept clearly, then check my understanding.' },
  { title: 'Solve a math problem', prompt: 'Help me solve this math problem step by step: ' },
  { title: 'Give me examples', prompt: 'Give me a few useful examples to help me understand this topic: ' },
  { title: 'Summarize a topic', prompt: 'Summarize this topic into the most important ideas: ' },
  { title: 'Prepare revision notes', prompt: 'Help me create concise revision notes about: ' },
  { title: 'Test my knowledge', prompt: 'Quiz me on this topic, one question at a time: ' },
]

const createId = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`
const promptTitle = prompt => prompt.trim().replace(/\s+/g, ' ').slice(0, 38) || 'New chat'

function HistoryItem({ conversation, active, renaming, onOpen, onRename, onDelete, onSaveRename, onCancelRename }) {
  const [title, setTitle] = useState(conversation.title)

  if (renaming) {
    return (
      <form className="ai-history-rename" onSubmit={event => { event.preventDefault(); onSaveRename(title) }}>
        <input
          aria-label="Conversation name"
          value={title}
          maxLength={70}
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
      <button className="ai-history-open" type="button" onClick={onOpen}>
        <MessageSquareText size={15} />
        <span>{conversation.title}</span>
      </button>
      <div className="ai-history-actions">
        <button type="button" aria-label={`Rename ${conversation.title}`} title="Rename" onClick={onRename}><Pencil size={13} /></button>
        <button type="button" aria-label={`Delete ${conversation.title}`} title="Delete" onClick={onDelete}><Trash2 size={13} /></button>
      </div>
    </div>
  )
}

export default function AIStudioPage() {
  const [conversations, setConversations] = useState([])
  const [activeId, setActiveId] = useState(null)
  const [historySearch, setHistorySearch] = useState('')
  const [draft, setDraft] = useState('')
  const [subject, setSubject] = useState('General Learning')
  const [grade, setGrade] = useState('')
  const [board, setBoard] = useState('')
  const [topic, setTopic] = useState('')
  const [explanationStyle, setExplanationStyle] = useState(explanationStyles[0])
  const [isSending, setIsSending] = useState(false)
  const [requestError, setRequestError] = useState('')
  const [copyStatus, setCopyStatus] = useState('')
  const [renamingId, setRenamingId] = useState(null)
  const [mobileHistoryOpen, setMobileHistoryOpen] = useState(false)
  const composerRef = useRef(null)
  const activeConversation = conversations.find(conversation => conversation.id === activeId)
  const messages = activeConversation?.messages || []

  const filteredConversations = useMemo(() => {
    const query = historySearch.trim().toLowerCase()
    if (!query) return conversations
    return conversations.filter(conversation => conversation.title.toLowerCase().includes(query))
  }, [conversations, historySearch])

  const startNewChat = () => {
    const id = createId()
    setConversations(current => [{ id, title: 'New chat', updatedAt: Date.now(), messages: [] }, ...current])
    setActiveId(id)
    setDraft('')
    setRequestError('')
    setMobileHistoryOpen(false)
  }

  const updateConversation = (id, updater) => {
    setConversations(current => current.map(conversation => (
      conversation.id === id ? updater(conversation) : conversation
    )))
  }

  const requestAssistantReply = async (conversationId, conversationMessages, replaceLastAssistant = false) => {
    if (isSending) return
    setIsSending(true)
    setRequestError('')
    try {
      if (!supabase) throw new Error('Supabase is not configured. Configure the existing Supabase client before using AI Studio.')
      const { data, error } = await supabase.functions.invoke('ai-chat', {
        body: {
          messages: conversationMessages.slice(-16).map(message => ({ role: message.role, content: message.content })),
          context: { subject, grade, board, topic, explanationStyle },
        },
      })
      if (error) {
        let responseBody
        if (error.context && typeof error.context.clone === 'function') {
          try {
            responseBody = await error.context.clone().json()
          } catch (responseError) {
            if (!(responseError instanceof SyntaxError)) throw responseError
          }
        }
        if (typeof responseBody?.error === 'string') throw new Error(responseBody.error)
        throw new Error('The secure AI endpoint is unavailable. Deploy the ai-chat Edge Function and configure its GEMINI_API_KEY secret.')
      }
      if (typeof data?.text !== 'string' || !data.text.trim()) {
        throw new Error('The AI service returned an empty response. Please try again.')
      }

      const assistantMessage = { id: createId(), role: 'assistant', content: data.text.trim() }
      updateConversation(conversationId, conversation => {
        const keptMessages = replaceLastAssistant && conversation.messages.at(-1)?.role === 'assistant'
          ? conversation.messages.slice(0, -1)
          : conversation.messages
        return { ...conversation, messages: [...keptMessages, assistantMessage], updatedAt: Date.now() }
      })
    } catch (error) {
      setRequestError(error instanceof Error ? error.message : 'The AI request failed. Please try again.')
    } finally {
      setIsSending(false)
    }
  }

  const sendMessage = async event => {
    event?.preventDefault()
    const content = draft.trim()
    if (!content || isSending) return

    const conversationId = activeId || createId()
    const existing = conversations.find(conversation => conversation.id === conversationId)
    const newMessage = { id: createId(), role: 'user', content }
    const nextMessages = [...(existing?.messages || []), newMessage]
    const nextConversation = {
      id: conversationId,
      title: existing?.title && existing.title !== 'New chat' ? existing.title : promptTitle(content),
      messages: nextMessages,
      updatedAt: Date.now(),
    }
    setConversations(current => [nextConversation, ...current.filter(conversation => conversation.id !== conversationId)])
    setActiveId(conversationId)
    setDraft('')
    setRequestError('')
    await requestAssistantReply(conversationId, nextMessages)
  }

  const retryResponse = () => {
    if (activeConversation?.messages.length) {
      requestAssistantReply(activeConversation.id, activeConversation.messages)
    }
  }

  const regenerateResponse = () => {
    if (activeConversation?.messages.length) {
      requestAssistantReply(activeConversation.id, activeConversation.messages.slice(0, -1), true)
    }
  }

  const selectConversation = id => {
    setActiveId(id)
    setRequestError('')
    setMobileHistoryOpen(false)
  }

  const renameConversation = (id, nextTitle) => {
    const title = nextTitle.trim()
    if (!title) return
    updateConversation(id, conversation => ({ ...conversation, title, updatedAt: Date.now() }))
    setRenamingId(null)
  }

  const deleteConversation = id => {
    const conversation = conversations.find(item => item.id === id)
    if (!conversation || !window.confirm(`Delete “${conversation.title}” from this session?`)) return
    const remaining = conversations.filter(item => item.id !== id)
    setConversations(remaining)
    if (activeId === id) setActiveId(remaining[0]?.id || null)
    setRenamingId(null)
    setRequestError('')
  }

  const fillComposer = prompt => {
    setDraft(prompt)
    composerRef.current?.focus()
  }

  const copyMessage = async content => {
    try {
      await navigator.clipboard.writeText(content)
      setCopyStatus('Response copied.')
      window.setTimeout(() => setCopyStatus(''), 1800)
    } catch {
      setCopyStatus('Clipboard access is unavailable in this browser.')
    }
  }

  const handleComposerKeyDown = event => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      sendMessage()
    }
  }

  return (
    <div className="ai-studio-page">
      {mobileHistoryOpen && <button className="ai-history-backdrop" type="button" aria-label="Close conversation history" onClick={() => setMobileHistoryOpen(false)} />}
      <aside className={`ai-history-panel ${mobileHistoryOpen ? 'is-open' : ''}`} aria-label="Conversation history">
        <div className="ai-history-heading">
          <div><History size={17} /><strong>History</strong></div>
          <button type="button" className="ai-new-chat-button" onClick={startNewChat}><Plus size={15} /> New Chat</button>
        </div>
        <label className="ai-history-search">
          <span className="visually-hidden">Search conversations in this session</span>
          <input value={historySearch} onChange={event => setHistorySearch(event.target.value)} placeholder="Search this session..." />
        </label>
        <span className="ai-history-scope">THIS SESSION ONLY</span>
        <div className="ai-history-list">
          {filteredConversations.length ? filteredConversations.map(conversation => (
            <HistoryItem
              key={`${conversation.id}-${renamingId === conversation.id ? 'rename' : 'view'}`}
              conversation={conversation}
              active={conversation.id === activeId}
              renaming={renamingId === conversation.id}
              onOpen={() => selectConversation(conversation.id)}
              onRename={() => setRenamingId(conversation.id)}
              onDelete={() => deleteConversation(conversation.id)}
              onSaveRename={title => renameConversation(conversation.id, title)}
              onCancelRename={() => setRenamingId(null)}
            />
          )) : (
            <div className="ai-history-empty">
              <MessageSquareText size={19} />
              <span>{historySearch ? 'No session chats match your search.' : 'Your session chats will appear here.'}</span>
            </div>
          )}
        </div>
        <p className="ai-history-note">Chats are kept in memory only. They are cleared when you leave or refresh this page.</p>
      </aside>

      <main className="ai-chat-workspace">
        <header className="ai-studio-heading">
          <div>
            <span className="ai-studio-eyebrow"><Sparkles size={14} /> YOUR STUDY COMPANION</span>
            <h1>AI Studio</h1>
            <p>Your personal AI-powered learning companion.</p>
          </div>
          <div className="ai-heading-actions">
            <span className="ai-connection-status"><i /> Secure AI service not connected</span>
            <button type="button" className="ai-mobile-history-button" aria-label="Open conversation history" onClick={() => setMobileHistoryOpen(true)}><History size={17} /></button>
          </div>
        </header>

        <section className="ai-context-bar" aria-label="Learning context">
          <label>
            <span>Subject</span>
            <select value={subject} onChange={event => setSubject(event.target.value)}>
              {subjects.map(option => <option key={option}>{option}</option>)}
            </select>
          </label>
          <label>
            <span>Class / grade <small>Optional</small></span>
            <input value={grade} onChange={event => setGrade(event.target.value)} maxLength={40} placeholder="Not specified" />
          </label>
          <label>
            <span>Board <small>Optional</small></span>
            <input value={board} onChange={event => setBoard(event.target.value)} maxLength={60} placeholder="Not specified" />
          </label>
          <label>
            <span>Topic <small>Optional</small></span>
            <input value={topic} onChange={event => setTopic(event.target.value)} maxLength={100} placeholder="Add a topic" />
          </label>
          <label>
            <span>Explanation style</span>
            <select value={explanationStyle} onChange={event => setExplanationStyle(event.target.value)}>
              {explanationStyles.map(option => <option key={option}>{option}</option>)}
            </select>
          </label>
        </section>

        <section className="ai-conversation-panel" aria-label="AI conversation">
          <div className="ai-conversation-topline">
            <div><span className="ai-assistant-mark"><Sparkles size={15} /></span><span>StudyMate Assistant</span></div>
            <span>Text chat · Image and document understanding unavailable</span>
          </div>

          <div className={`ai-message-scroll ${messages.length ? 'has-messages' : ''}`} aria-live="polite">
            {messages.length ? (
              <div className="ai-message-list">
                {messages.map((message, index) => (
                  <article className={`ai-message ${message.role === 'user' ? 'user-message' : 'assistant-message'}`} key={message.id}>
                    <span className="ai-message-avatar">{message.role === 'user' ? <UserRound size={15} /> : <Sparkles size={15} />}</span>
                    <div className="ai-message-content">
                      <span className="ai-message-author">{message.role === 'user' ? 'You' : 'StudyMate'}</span>
                      {message.role === 'assistant'
                        ? <Suspense fallback={<p className="ai-rendering-message">Formatting response...</p>}><MarkdownMessage content={message.content} /></Suspense>
                        : <p className="ai-user-text">{message.content}</p>}
                      {message.role === 'assistant' && (
                        <div className="ai-message-actions">
                          <button type="button" aria-label="Copy response" onClick={() => copyMessage(message.content)}><Copy size={14} /> Copy</button>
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
                <p>Ask a question, explore a tricky idea, or choose a prompt to get started.</p>
                <div className="ai-quick-prompts">
                  {quickPrompts.map(({ title, prompt }) => (
                    <button type="button" key={title} onClick={() => fillComposer(prompt)}>
                      <BookOpen size={15} /><span>{title}</span><ChevronDown size={14} />
                    </button>
                  ))}
                </div>
              </div>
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
            {copyStatus && <span className="ai-copy-status" role="status">{copyStatus}</span>}
            <form className="ai-composer" onSubmit={sendMessage}>
              <label className="visually-hidden" htmlFor="ai-chat-input">Ask StudyMate a question</label>
              <textarea
                ref={composerRef}
                id="ai-chat-input"
                value={draft}
                onChange={event => setDraft(event.target.value)}
                onKeyDown={handleComposerKeyDown}
                maxLength={6000}
                placeholder="Ask a question or describe what you’re learning..."
                rows={2}
                disabled={isSending}
              />
              <div className="ai-composer-footer">
                <span>Enter to send · Shift + Enter for a new line · {draft.length}/6000</span>
                <button type="submit" disabled={!draft.trim() || isSending} aria-label={isSending ? 'Sending message' : 'Send message'}>
                  {isSending ? <span className="ai-send-spinner" /> : <Send size={16} />}
                  <span>{isSending ? 'Thinking' : 'Send'}</span>
                </button>
              </div>
            </form>
            <p className="ai-disclaimer">AI can make mistakes. Check important information with your course materials.</p>
          </div>
        </section>
      </main>
    </div>
  )
}
