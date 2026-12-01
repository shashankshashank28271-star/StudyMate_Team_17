const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json',
}

const maxMessageChars = 6000
const maxHistoryChars = 24000
const maxMessages = 16
const geminiModel = 'gemini-2.5-flash'

function respond(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders })
}

function getOptionalContext(context: unknown) {
  if (!context || typeof context !== 'object') return {}
  const values = context as Record<string, unknown>
  const clean = (key: string, limit: number) => (
    typeof values[key] === 'string' ? values[key].trim().slice(0, limit) : ''
  )
  return {
    subject: clean('subject', 80),
    grade: clean('grade', 40),
    board: clean('board', 60),
    topic: clean('topic', 100),
    explanationStyle: clean('explanationStyle', 60),
  }
}

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return respond(405, { error: 'Use POST to send a learning question.' })

  const authorization = request.headers.get('authorization')
  if (!authorization?.startsWith('Bearer ')) return respond(401, { error: 'Sign in to use AI Studio.' })

  const apiKey = Deno.env.get('GEMINI_API_KEY')?.trim()
  if (!apiKey) return respond(503, { error: 'The secure Gemini service is not configured. Add GEMINI_API_KEY as an Edge Function secret.' })

  const contentLength = Number(request.headers.get('content-length') || 0)
  if (contentLength > 32000) return respond(413, { error: 'This conversation is too large. Start a new chat or shorten the question.' })

  let payload: Record<string, unknown>
  try {
    payload = await request.json()
  } catch {
    return respond(400, { error: 'The request body must be valid JSON.' })
  }

  if (!Array.isArray(payload.messages) || payload.messages.length < 1 || payload.messages.length > maxMessages) {
    return respond(400, { error: `Send between 1 and ${maxMessages} recent messages.` })
  }

  const messages: { role: 'user' | 'model'; parts: { text: string }[] }[] = []
  let totalChars = 0
  for (const message of payload.messages) {
    if (!message || typeof message !== 'object') return respond(400, { error: 'A conversation message was invalid.' })
    const item = message as Record<string, unknown>
    if ((item.role !== 'user' && item.role !== 'assistant') || typeof item.content !== 'string') {
      return respond(400, { error: 'Messages must contain a user or assistant role and text content.' })
    }
    const content = item.content.trim()
    if (!content || content.length > maxMessageChars) return respond(400, { error: 'Each message must contain between 1 and 6000 characters.' })
    totalChars += content.length
    const role = item.role === 'assistant' ? 'model' : 'user'
    const previousMessage = messages[messages.length - 1]
    if (previousMessage?.role === role) previousMessage.parts[0].text += `\n${content}`
    else messages.push({ role, parts: [{ text: content }] })
  }

  if (totalChars > maxHistoryChars || messages[messages.length - 1].role !== 'user') {
    return respond(400, { error: 'The conversation is too long or does not end with a student question.' })
  }

  const context = getOptionalContext(payload.context)
  const contextLines = Object.entries(context)
    .filter(([, value]) => value)
    .map(([key, value]) => `${key}: ${value}`)
  const instruction = [
    'You are StudyMate, a patient academic learning assistant.',
    'Explain concepts accurately and clearly. Use steps for problem solving, examples where useful, and concise summaries when requested.',
    'Do not assume the student’s grade, board, or syllabus. Use only learning context explicitly provided below.',
    'If context is missing or a question is ambiguous, ask a concise clarifying question instead of inventing details.',
    'Format responses with readable Markdown. Use LaTeX delimiters for mathematical expressions when useful.',
    'Learning context:',
    contextLines.length ? contextLines.join('\n') : 'No additional learning context was provided.',
  ].join('\n\n')

  let geminiResponse: Response
  try {
    geminiResponse = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${geminiModel}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: instruction }] },
        contents: messages,
        generationConfig: { temperature: 0.4, maxOutputTokens: 2048 },
      }),
    })
  } catch {
    return respond(502, { error: 'StudyMate could not reach the AI service. Please try again.' })
  }

  if (!geminiResponse.ok) {
    if (geminiResponse.status === 429) return respond(429, { error: 'The AI service is busy. Please wait a moment and try again.' })
    if (geminiResponse.status === 401 || geminiResponse.status === 403) {
      return respond(503, { error: 'The Gemini service credentials are not valid. Check the GEMINI_API_KEY Edge Function secret.' })
    }
    return respond(502, { error: 'The AI service could not complete this request. Please try again.' })
  }

  let result: Record<string, unknown>
  try {
    result = await geminiResponse.json()
  } catch {
    return respond(502, { error: 'The AI service returned an unreadable response.' })
  }

  const candidates = Array.isArray(result.candidates) ? result.candidates : []
  const firstCandidate = candidates[0] as Record<string, unknown> | undefined
  const content = firstCandidate?.content as Record<string, unknown> | undefined
  const parts = Array.isArray(content?.parts) ? content.parts : []
  const text = parts
    .map(part => part && typeof part === 'object' ? (part as Record<string, unknown>).text : '')
    .filter((part): part is string => typeof part === 'string')
    .join('')
    .trim()

  if (!text) return respond(502, { error: 'StudyMate could not produce a response. Try rephrasing your question.' })
  return respond(200, { text, model: geminiModel })
})
