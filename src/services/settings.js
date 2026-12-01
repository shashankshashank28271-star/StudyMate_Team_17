import { supabase } from '../auth/supabase'
import { STUDY_DOCUMENTS_BUCKET } from './studyDocuments'

export const MAX_PROFILE_IMAGE_SIZE = 2 * 1024 * 1024
export const SETTINGS_DEFAULTS = {
  focus: { deepFocusDefault: false },
  study: {
    preferredSubjects: [],
    revisionFrequency: 'weekly',
    learningStyle: 'step-by-step',
    defaultQuestionDifficulty: 'Medium',
    explanationStyle: 'step-by-step',
  },
  ai: {
    explanationLength: 'standard',
    explanationDifficulty: 'standard',
    responseStyle: 'clear',
    includeExamples: true,
    stepByStep: true,
    showFormulas: true,
    defaultSubject: '',
    defaultGrade: '',
    defaultBoard: '',
  },
}

function objectValue(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
}

function enumValue(value, options, fallback) {
  return options.includes(value) ? value : fallback
}

function textValue(value, fallback = '', maxLength = 100) {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : fallback
}

export function normalizeSettings(value) {
  const saved = objectValue(value)
  const focus = objectValue(saved.focus)
  const study = objectValue(saved.study)
  const ai = objectValue(saved.ai)
  return {
    focus: {
      deepFocusDefault: focus.deepFocusDefault === true,
    },
    study: {
      preferredSubjects: Array.isArray(study.preferredSubjects)
        ? study.preferredSubjects
          .filter(subject => typeof subject === 'string')
          .map(subject => subject.trim().slice(0, 80))
          .filter(Boolean)
          .slice(0, 20)
        : [],
      revisionFrequency: enumValue(study.revisionFrequency, ['daily', 'weekly', 'biweekly', 'monthly'], SETTINGS_DEFAULTS.study.revisionFrequency),
      learningStyle: enumValue(study.learningStyle, ['step-by-step', 'short', 'detailed', 'examples-first', 'visual', 'practice-first'], SETTINGS_DEFAULTS.study.learningStyle),
      defaultQuestionDifficulty: enumValue(study.defaultQuestionDifficulty, ['Easy', 'Medium', 'Hard', 'Mixed'], SETTINGS_DEFAULTS.study.defaultQuestionDifficulty),
      explanationStyle: enumValue(study.explanationStyle, ['step-by-step', 'short', 'detailed', 'examples-first', 'exam-oriented'], SETTINGS_DEFAULTS.study.explanationStyle),
    },
    ai: {
      explanationLength: enumValue(ai.explanationLength, ['simple', 'standard', 'detailed', 'exam'], SETTINGS_DEFAULTS.ai.explanationLength),
      explanationDifficulty: enumValue(ai.explanationDifficulty, ['beginner', 'standard', 'advanced'], SETTINGS_DEFAULTS.ai.explanationDifficulty),
      responseStyle: enumValue(ai.responseStyle, ['clear', 'step-by-step', 'examples', 'summary', 'exam'], SETTINGS_DEFAULTS.ai.responseStyle),
      includeExamples: typeof ai.includeExamples === 'boolean' ? ai.includeExamples : SETTINGS_DEFAULTS.ai.includeExamples,
      stepByStep: typeof ai.stepByStep === 'boolean' ? ai.stepByStep : SETTINGS_DEFAULTS.ai.stepByStep,
      showFormulas: typeof ai.showFormulas === 'boolean' ? ai.showFormulas : SETTINGS_DEFAULTS.ai.showFormulas,
      defaultSubject: textValue(ai.defaultSubject, '', 80),
      defaultGrade: textValue(ai.defaultGrade, '', 40),
      defaultBoard: textValue(ai.defaultBoard, '', 60),
    },
  }
}

function requireSupabase() {
  if (!supabase) throw new Error('Supabase is not configured. Sign-in settings are unavailable.')
  return supabase
}

async function getCurrentUser(user) {
  const client = requireSupabase()
  if (!user?.id) throw new Error('Sign in before saving account settings.')
  const { data: current, error: currentError } = await client.auth.getUser()
  if (currentError) throw new Error(`Could not verify your account: ${currentError.message}`)
  if (!current.user || current.user.id !== user.id) throw new Error('Your sign-in session changed. Refresh Settings and try again.')
  return current.user
}

async function updateUserMetadata(user, patch) {
  const client = requireSupabase()
  const currentUser = await getCurrentUser(user)
  const { data, error } = await client.auth.updateUser({
    data: { ...(currentUser.user_metadata || {}), ...patch },
  })
  if (error) throw new Error(error.message)
  return data.user
}

export async function saveUserSettings(user, patch) {
  if (!user?.id) throw new Error('Sign in before saving settings.')
  const client = requireSupabase()
  const currentUser = await getCurrentUser(user)
  const current = normalizeSettings(currentUser.user_metadata?.studymate_settings)
  const next = {
    ...current,
    ...patch,
    ...(patch.focus ? { focus: { ...current.focus, ...patch.focus } } : {}),
    ...(patch.study ? { study: { ...current.study, ...patch.study } } : {}),
    ...(patch.ai ? { ai: { ...current.ai, ...patch.ai } } : {}),
  }
  const { data, error } = await client.auth.updateUser({
    data: {
      ...(currentUser.user_metadata || {}),
      studymate_settings: next,
    },
  })
  if (error) throw new Error(`Could not save your account preferences: ${error.message}`)
  return { user: data.user, settings: normalizeSettings(data.user?.user_metadata?.studymate_settings || next) }
}

export async function saveUserProfile(user, profile) {
  if (!profile.fullName.trim()) throw new Error('Enter your full name.')
  if (profile.fullName.trim().length > 100) throw new Error('Full name must be 100 characters or fewer.')
  if (profile.displayName.trim().length > 60) throw new Error('Display name must be 60 characters or fewer.')
  if (profile.phone && !/^[+()\d.\-\s]{6,30}$/.test(profile.phone.trim())) throw new Error('Enter a valid phone number or leave it blank.')
  if (profile.timeZone) {
    try {
      new Intl.DateTimeFormat(undefined, { timeZone: profile.timeZone }).format()
    } catch {
      throw new Error('Enter a valid IANA timezone, such as Asia/Kolkata.')
    }
  }
  try {
    return await updateUserMetadata(user, {
      full_name: profile.fullName.trim(),
      display_name: profile.displayName.trim() || profile.fullName.trim(),
      phone: profile.phone.trim(),
      grade: profile.grade.trim(),
      school: profile.school.trim(),
      board: profile.board.trim(),
      country: profile.country.trim(),
      time_zone: profile.timeZone.trim(),
      preferred_language: profile.language.trim(),
    })
  } catch (error) {
    throw new Error(`Could not save your profile: ${error.message}`)
  }
}

export async function getProfileImageUrl(storagePath) {
  if (!storagePath) return ''
  const client = requireSupabase()
  const { data, error } = await client.storage
    .from(STUDY_DOCUMENTS_BUCKET)
    .createSignedUrl(storagePath, 60 * 60)
  if (error) throw new Error(`Could not display your private profile image: ${error.message}`)
  return data.signedUrl
}

export async function uploadProfileImage(user, file) {
  const client = requireSupabase()
  if (!user?.id) throw new Error('Sign in before uploading a profile image.')
  if (!['image/jpeg', 'image/png'].includes(file?.type)) {
    throw new Error('Choose a JPG or PNG image.')
  }
  if (!file.size || file.size > MAX_PROFILE_IMAGE_SIZE) {
    throw new Error('Profile images must be smaller than 2 MB.')
  }
  const extension = file.type === 'image/png' ? 'png' : 'jpg'
  const storagePath = `${user.id}/profile/${globalThis.crypto.randomUUID()}.${extension}`
  const { error: uploadError } = await client.storage
    .from(STUDY_DOCUMENTS_BUCKET)
    .upload(storagePath, file, { contentType: file.type, cacheControl: '3600', upsert: false })
  if (uploadError) throw new Error(`Could not upload your profile image: ${uploadError.message}`)

  let currentUser
  try {
    currentUser = await getCurrentUser(user)
  } catch (error) {
    const { error: cleanupError } = await client.storage.from(STUDY_DOCUMENTS_BUCKET).remove([storagePath])
    const cleanupNote = cleanupError ? ` The uploaded object could not be cleaned up: ${cleanupError.message}` : ''
    throw new Error(`${error.message}${cleanupNote}`)
  }
  const previousPath = currentUser.user_metadata?.studymate_avatar_path || ''
  let updatedUser
  try {
    updatedUser = await updateUserMetadata(user, { studymate_avatar_path: storagePath })
  } catch (profileError) {
    const { error: cleanupError } = await client.storage.from(STUDY_DOCUMENTS_BUCKET).remove([storagePath])
    const cleanupNote = cleanupError ? ` The new image could not be cleaned up: ${cleanupError.message}` : ''
    throw new Error(`Could not save your profile image: ${profileError.message}.${cleanupNote}`)
  }

  let signedUrl = ''
  let warning = ''
  try {
    signedUrl = await getProfileImageUrl(storagePath)
  } catch (error) {
    warning = error instanceof Error ? error.message : 'The image was saved, but its preview could not be loaded.'
  }
  if (previousPath && previousPath !== storagePath) {
    const { error: removeError } = await client.storage.from(STUDY_DOCUMENTS_BUCKET).remove([previousPath])
    if (removeError) warning = `${warning ? `${warning} ` : ''}The new image is saved, but the previous image could not be removed: ${removeError.message}`
  }
  return { user: updatedUser, storagePath, signedUrl, warning }
}

export async function removeProfileImage(user) {
  const client = requireSupabase()
  if (!user?.id) throw new Error('Sign in before changing your profile image.')
  const currentUser = await getCurrentUser(user)
  const storagePath = currentUser.user_metadata?.studymate_avatar_path || ''
  let updatedUser
  try {
    updatedUser = await updateUserMetadata(user, { studymate_avatar_path: '' })
  } catch (error) {
    throw new Error(`Could not remove your profile image: ${error.message}`)
  }
  if (!storagePath) return { user: updatedUser, warning: '' }
  const { error: removeError } = await client.storage.from(STUDY_DOCUMENTS_BUCKET).remove([storagePath])
  return {
    user: updatedUser,
    warning: removeError ? `Your profile image was unlinked, but its storage object could not be removed: ${removeError.message}` : '',
  }
}

export async function submitSettingsFeedback(userId, draft) {
  const client = requireSupabase()
  if (!userId) throw new Error('Sign in before sending feedback.')
  const subject = draft.subject.trim()
  const message = draft.message.trim()
  if (subject.length < 3 || subject.length > 120) throw new Error('Subject must contain between 3 and 120 characters.')
  if (message.length < 10 || message.length > 5000) throw new Error('Feedback must contain between 10 and 5,000 characters.')
  const { error } = await client.from('studymate_feedback').insert({
    user_id: userId,
    category: draft.category,
    subject,
    message,
    app_version: import.meta.env.VITE_APP_VERSION?.trim() || '',
  })
  if (error?.code === '42P01' || error?.code === 'PGRST205') {
    throw new Error('Feedback storage is not installed yet. Apply the StudyMate Settings feedback migration in Supabase.')
  }
  if (error) throw new Error(`Feedback was not sent: ${error.message}`)
}
