export const PRACTICE_FORMATS = [
  { value: 'mixed', label: 'Mixed question paper' },
  { value: 'multiple_choice', label: 'Multiple choice' },
  { value: 'multiple_select', label: 'Multiple select' },
  { value: 'true_false', label: 'True or False' },
  { value: 'fill_blank', label: 'Fill in the blanks' },
  { value: 'short_answer', label: 'Short answer' },
  { value: 'numerical', label: 'Numerical problems' },
  { value: 'long_answer', label: 'Long answer' },
]

export const PRACTICE_DIFFICULTIES = ['Easy', 'Medium', 'Hard', 'Mixed']
export const MAX_PRACTICE_QUESTIONS = 20
export const MAX_PRACTICE_DOCUMENTS = 3
export const MAX_PRACTICE_DOCUMENT_SIZE = 8 * 1024 * 1024

const questionTypes = new Set(PRACTICE_FORMATS.map(format => format.value).filter(type => type !== 'mixed'))

export function validatePracticeSet(result, expectedCount, requestedFormat) {
  if (!Array.isArray(result?.questions) || result.questions.length !== expectedCount) {
    throw new Error(`The AI returned ${Array.isArray(result?.questions) ? result.questions.length : 0} questions; ${expectedCount} were requested. Please regenerate.`)
  }

  for (const [index, question] of result.questions.entries()) {
    if (
      !question
      || typeof question.prompt !== 'string'
      || !question.prompt.trim()
      || typeof question.explanation !== 'string'
      || !question.explanation.trim()
      || !questionTypes.has(question.type)
      || (requestedFormat !== 'mixed' && question.type !== requestedFormat)
      || !['Easy', 'Medium', 'Hard'].includes(question.difficulty)
    ) {
      throw new Error(`Question ${index + 1} was incomplete or did not match the selected format. Please regenerate.`)
    }

    if (!Array.isArray(question.options) || !Array.isArray(question.correctAnswers) || !Array.isArray(question.acceptableAnswers)) {
      throw new Error(`Question ${index + 1} did not include valid answer data. Please regenerate.`)
    }

    if (['multiple_choice', 'multiple_select', 'true_false'].includes(question.type)) {
      if (question.options.length !== (question.type === 'true_false' ? 2 : 4)) {
        throw new Error(`Question ${index + 1} has an invalid number of options. Please regenerate.`)
      }
      const optionIds = question.options.map(option => option?.id)
      if (
        optionIds.some(id => typeof id !== 'string' || !id.trim())
        || new Set(optionIds).size !== optionIds.length
        || question.options.some(option => typeof option.text !== 'string' || !option.text.trim())
      ) {
        throw new Error(`Question ${index + 1} has invalid answer options. Please regenerate.`)
      }
    } else if (question.options.length) {
      throw new Error(`Question ${index + 1} has unexpected options. Please regenerate.`)
    }

    if (question.type === 'multiple_choice' && !question.options.some(option => option.id === question.answer)) {
      throw new Error(`Question ${index + 1} has no valid correct option. Please regenerate.`)
    }
    if (
      question.type === 'multiple_select'
      && (!question.correctAnswers.length
        || question.correctAnswers.some(answer => !question.options.some(option => option.id === answer)))
    ) {
      throw new Error(`Question ${index + 1} has no valid correct selections. Please regenerate.`)
    }
    if (question.type === 'true_false' && !['true', 'false'].includes(String(question.answer).toLowerCase())) {
      throw new Error(`Question ${index + 1} has an invalid True or False answer. Please regenerate.`)
    }
    if (question.type !== 'multiple_select' && (typeof question.answer !== 'string' || !question.answer.trim())) {
      throw new Error(`Question ${index + 1} is missing its answer. Please regenerate.`)
    }
  }

  return result.questions
}

function normalizeAnswer(value) {
  return String(value ?? '').normalize('NFKC').trim().toLocaleLowerCase().replace(/\s+/g, ' ')
}

function parseNumericAnswer(value) {
  let normalized = String(value ?? '').trim().replace(/\s/g, '')
  if (!normalized) return null
  if (normalized.includes(',') && !normalized.includes('.') && /,\d+$/.test(normalized)) {
    normalized = normalized.replace(',', '.')
  } else {
    normalized = normalized.replace(/,/g, '')
  }
  const parsed = Number(normalized)
  return Number.isFinite(parsed) ? parsed : null
}

export function gradePracticeAnswer(question, answer) {
  if (!question || answer === undefined || answer === null || answer === '') return false

  if (question.type === 'multiple_choice') return answer === question.answer
  if (question.type === 'multiple_select') {
    const selected = [...new Set(Array.isArray(answer) ? answer : [])].sort()
    const expected = [...new Set(question.correctAnswers || [])].sort()
    return selected.length === expected.length && selected.every((option, index) => option === expected[index])
  }
  if (question.type === 'true_false') return normalizeAnswer(answer) === normalizeAnswer(question.answer)
  if (question.type === 'numerical') {
    const submitted = parseNumericAnswer(answer)
    const expected = parseNumericAnswer(question.answer)
    return submitted !== null
      && expected !== null
      && Math.abs(submitted - expected) <= Number(question.numericTolerance || 0)
  }
  if (question.type === 'long_answer') return null

  const acceptedAnswers = [question.answer, ...(question.acceptableAnswers || [])]
  return acceptedAnswers.some(expected => normalizeAnswer(answer) === normalizeAnswer(expected))
}
