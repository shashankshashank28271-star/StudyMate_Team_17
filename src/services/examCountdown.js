import { supabase } from '../auth/supabase'

const MIGRATION_MESSAGE = 'Exam Countdown storage is not installed yet. Run the Exam Countdown migration in Supabase, after the Study Planner migration.'

function assertSupabase() {
  if (!supabase) throw new Error('Supabase is not configured. Exam Countdown needs a signed-in Supabase session to save data.')
}

function throwDatabaseError(error) {
  if (error?.code === '42P01' || error?.code === 'PGRST205') {
    throw new Error(MIGRATION_MESSAGE)
  }
  throw new Error(error?.message || 'The Exam Countdown request could not be completed.')
}

function examFromRow(row) {
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    examType: row.exam_type,
    boardOrUniversity: row.board_or_university || '',
    course: row.course || '',
    examDate: row.exam_date,
    startTime: row.start_time ? String(row.start_time).slice(0, 5) : '',
    endTime: row.end_time ? String(row.end_time).slice(0, 5) : '',
    timeZone: row.time_zone || 'UTC',
    description: row.description || '',
    targetScore: row.target_score === null ? null : Number(row.target_score),
    scoreTotal: row.score_total === null ? null : Number(row.score_total),
    scoreObtained: row.score_obtained === null ? null : Number(row.score_obtained),
    priority: row.priority,
    status: row.status,
    isPrimary: Boolean(row.is_primary),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function subjectFromRow(row) {
  return { id: row.id, examId: row.exam_id, userId: row.user_id, name: row.name, createdAt: row.created_at }
}

function chapterFromRow(row) {
  return {
    id: row.id,
    examId: row.exam_id,
    subjectId: row.subject_id,
    userId: row.user_id,
    name: row.name,
    estimatedMinutes: row.estimated_minutes,
    priority: row.priority,
    difficulty: row.difficulty,
    completionStatus: row.completion_status,
    revisionStatus: row.revision_status,
    notes: row.notes || '',
    completedAt: row.completed_at,
    updatedAt: row.updated_at,
  }
}

function mockTestFromRow(row) {
  return {
    id: row.id,
    examId: row.exam_id,
    subjectId: row.subject_id,
    plannerTaskId: row.planner_task_id || '',
    userId: row.user_id,
    title: row.title,
    testDate: row.test_date,
    startTime: row.start_time ? String(row.start_time).slice(0, 5) : '',
    durationMinutes: row.duration_minutes,
    totalMarks: row.total_marks === null ? null : Number(row.total_marks),
    targetMarks: row.target_marks === null ? null : Number(row.target_marks),
    obtainedMarks: row.obtained_marks === null ? null : Number(row.obtained_marks),
    status: row.status,
    notes: row.notes || '',
    completedAt: row.completed_at,
    updatedAt: row.updated_at,
  }
}

function revisionFromRow(row) {
  return {
    id: row.id,
    examId: row.exam_id,
    chapterId: row.chapter_id || '',
    plannerTaskId: row.planner_task_id || '',
    userId: row.user_id,
    revisionNumber: row.revision_number,
    revisionType: row.revision_type,
    scheduledAt: row.scheduled_at,
    status: row.status,
    notes: row.notes || '',
    completedAt: row.completed_at,
    updatedAt: row.updated_at,
  }
}

function reminderFromRow(row) {
  return {
    id: row.id,
    examId: row.exam_id,
    userId: row.user_id,
    reminderType: row.reminder_type,
    reminderAt: row.reminder_at,
    message: row.message || '',
    channel: row.channel,
    status: row.status,
    updatedAt: row.updated_at,
  }
}

function updatedAt() {
  return new Date().toISOString()
}

async function updateOwnedRow(table, userId, id, updates, mapper) {
  assertSupabase()
  const { data, error } = await supabase.from(table)
    .update({ ...updates, updated_at: updatedAt() })
    .eq('user_id', userId)
    .eq('id', id)
    .select('*')
    .maybeSingle()
  if (error) throwDatabaseError(error)
  if (!data) throw new Error('This record is no longer available in your account.')
  return mapper(data)
}

async function insertOwnedRow(table, row, mapper) {
  assertSupabase()
  const { data, error } = await supabase.from(table).insert(row).select('*').single()
  if (error) throwDatabaseError(error)
  return mapper(data)
}

export async function loadExamCountdownData(userId) {
  assertSupabase()
  if (!userId) throw new Error('Sign in before loading your examinations.')
  const queries = await Promise.all([
    supabase.from('examinations').select('*').eq('user_id', userId).order('exam_date').limit(500),
    supabase.from('exam_subjects').select('*').eq('user_id', userId).order('created_at').limit(2000),
    supabase.from('exam_chapters').select('*').eq('user_id', userId).order('created_at').limit(5000),
    supabase.from('exam_mock_tests').select('*').eq('user_id', userId).order('test_date').limit(2000),
    supabase.from('exam_revisions').select('*').eq('user_id', userId).order('scheduled_at').limit(5000),
    supabase.from('exam_reminders').select('*').eq('user_id', userId).order('reminder_at').limit(2000),
  ])
  const failed = queries.find(result => result.error)
  if (failed) throwDatabaseError(failed.error)
  return {
    exams: (queries[0].data || []).map(examFromRow),
    subjects: (queries[1].data || []).map(subjectFromRow),
    chapters: (queries[2].data || []).map(chapterFromRow),
    mockTests: (queries[3].data || []).map(mockTestFromRow),
    revisions: (queries[4].data || []).map(revisionFromRow),
    reminders: (queries[5].data || []).map(reminderFromRow),
  }
}

export async function createExam(userId, draft, subjectNames) {
  assertSupabase()
  const subjects = [...new Set((subjectNames || []).map(name => name.trim()).filter(Boolean))]
  const { data, error } = await supabase.rpc('create_exam_with_subjects', {
    p_name: draft.name.trim(),
    p_exam_type: draft.examType.trim(),
    p_board_or_university: draft.boardOrUniversity.trim(),
    p_course: draft.course.trim(),
    p_exam_date: draft.examDate,
    p_start_time: draft.startTime || null,
    p_end_time: draft.endTime || null,
    p_time_zone: draft.timeZone,
    p_description: draft.description.trim(),
    p_target_score: draft.targetScore === '' ? null : Number(draft.targetScore),
    p_priority: draft.priority,
    p_is_primary: Boolean(draft.isPrimary),
    p_subject_names: subjects,
  })
  if (error) throwDatabaseError(error)
  if (!data?.id || data.user_id !== userId) throw new Error('Supabase did not confirm that the examination was saved to your account.')
  return examFromRow(data)
}

export async function updateExam(userId, exam) {
  return updateOwnedRow('examinations', userId, exam.id, {
    name: exam.name.trim(),
    exam_type: exam.examType.trim(),
    board_or_university: exam.boardOrUniversity.trim(),
    course: exam.course.trim(),
    exam_date: exam.examDate,
    start_time: exam.startTime || null,
    end_time: exam.endTime || null,
    time_zone: exam.timeZone,
    description: exam.description.trim(),
    target_score: exam.targetScore === '' || exam.targetScore === null ? null : Number(exam.targetScore),
    score_total: exam.scoreTotal === '' || exam.scoreTotal === null ? null : Number(exam.scoreTotal),
    score_obtained: exam.scoreObtained === '' || exam.scoreObtained === null ? null : Number(exam.scoreObtained),
    priority: exam.priority,
    status: exam.status,
    is_primary: exam.status === 'upcoming' && exam.isPrimary,
  }, examFromRow)
}

export async function setPrimaryExam(userId, examId) {
  assertSupabase()
  const { data, error } = await supabase.rpc('set_primary_exam', { p_exam_id: examId })
  if (error) throwDatabaseError(error)
  if (!data?.id || data.user_id !== userId) throw new Error('Supabase did not confirm the primary examination update.')
  return examFromRow(data)
}

export async function deleteExam(userId, examId) {
  assertSupabase()
  const { data, error } = await supabase.from('examinations')
    .delete().eq('user_id', userId).eq('id', examId).select('id').maybeSingle()
  if (error) throwDatabaseError(error)
  if (!data) throw new Error('This examination is no longer available in your account.')
}

export async function createExamSubject(userId, examId, name) {
  return insertOwnedRow('exam_subjects', {
    user_id: userId,
    exam_id: examId,
    name: name.trim(),
  }, subjectFromRow)
}

export async function updateExamSubject(userId, subjectId, name) {
  return updateOwnedRow('exam_subjects', userId, subjectId, { name: name.trim() }, subjectFromRow)
}

export async function deleteExamSubject(userId, subjectId) {
  assertSupabase()
  const { data, error } = await supabase.from('exam_subjects')
    .delete().eq('user_id', userId).eq('id', subjectId).select('id').maybeSingle()
  if (error) throwDatabaseError(error)
  if (!data) throw new Error('This subject is no longer available in your account.')
}

export async function saveExamChapter(userId, chapter) {
  const payload = {
    exam_id: chapter.examId,
    subject_id: chapter.subjectId,
    name: chapter.name.trim(),
    estimated_minutes: Number(chapter.estimatedMinutes),
    priority: chapter.priority,
    difficulty: chapter.difficulty,
    completion_status: chapter.completionStatus,
    revision_status: chapter.revisionStatus,
    notes: chapter.notes.trim(),
    completed_at: chapter.completionStatus === 'completed'
      ? chapter.completedAt || updatedAt()
      : null,
  }
  return chapter.id
    ? updateOwnedRow('exam_chapters', userId, chapter.id, payload, chapterFromRow)
    : insertOwnedRow('exam_chapters', { ...payload, user_id: userId }, chapterFromRow)
}

export async function deleteExamChapter(userId, chapterId) {
  assertSupabase()
  const { data, error } = await supabase.from('exam_chapters')
    .delete().eq('user_id', userId).eq('id', chapterId).select('id').maybeSingle()
  if (error) throwDatabaseError(error)
  if (!data) throw new Error('This chapter is no longer available in your account.')
}

export async function saveExamMockTest(userId, test) {
  const payload = {
    exam_id: test.examId,
    subject_id: test.subjectId,
    planner_task_id: test.plannerTaskId || null,
    title: test.title.trim(),
    test_date: test.testDate,
    start_time: test.startTime || null,
    duration_minutes: test.durationMinutes === '' ? null : Number(test.durationMinutes),
    total_marks: test.totalMarks === '' || test.totalMarks === null ? null : Number(test.totalMarks),
    target_marks: test.targetMarks === '' || test.targetMarks === null ? null : Number(test.targetMarks),
    obtained_marks: test.obtainedMarks === '' || test.obtainedMarks === null ? null : Number(test.obtainedMarks),
    status: test.status,
    notes: test.notes.trim(),
    completed_at: test.status === 'completed' ? test.completedAt || updatedAt() : null,
  }
  return test.id
    ? updateOwnedRow('exam_mock_tests', userId, test.id, payload, mockTestFromRow)
    : insertOwnedRow('exam_mock_tests', { ...payload, user_id: userId }, mockTestFromRow)
}

export async function linkExamMockTestToPlannerTask(userId, test) {
  assertSupabase()
  const { data: existing, error } = await supabase.from('exam_mock_tests')
    .select('id')
    .eq('user_id', userId)
    .eq('planner_task_id', test.plannerTaskId)
    .maybeSingle()
  if (error) throwDatabaseError(error)
  return saveExamMockTest(userId, { ...test, id: existing?.id || '' })
}

export async function deleteExamMockTest(userId, testId) {
  assertSupabase()
  const { data, error } = await supabase.from('exam_mock_tests')
    .delete().eq('user_id', userId).eq('id', testId).select('id').maybeSingle()
  if (error) throwDatabaseError(error)
  if (!data) throw new Error('This mock test is no longer available in your account.')
}

export async function saveExamRevision(userId, revision) {
  const payload = {
    exam_id: revision.examId,
    chapter_id: revision.chapterId || null,
    planner_task_id: revision.plannerTaskId || null,
    revision_number: Number(revision.revisionNumber),
    revision_type: revision.revisionType,
    scheduled_at: revision.scheduledAt,
    status: revision.status,
    notes: revision.notes.trim(),
    completed_at: revision.status === 'completed' ? revision.completedAt || updatedAt() : null,
  }
  return revision.id
    ? updateOwnedRow('exam_revisions', userId, revision.id, payload, revisionFromRow)
    : insertOwnedRow('exam_revisions', { ...payload, user_id: userId }, revisionFromRow)
}

export async function linkExamRevisionToPlannerTask(userId, revision) {
  assertSupabase()
  const { data: existing, error: lookupError } = await supabase.from('exam_revisions')
    .select('id')
    .eq('user_id', userId)
    .eq('planner_task_id', revision.plannerTaskId)
    .maybeSingle()
  if (lookupError) throwDatabaseError(lookupError)
  return saveExamRevision(userId, { ...revision, id: existing?.id || '' })
}

export async function deleteExamRevision(userId, revisionId) {
  assertSupabase()
  const { data, error } = await supabase.from('exam_revisions')
    .delete().eq('user_id', userId).eq('id', revisionId).select('id').maybeSingle()
  if (error) throwDatabaseError(error)
  if (!data) throw new Error('This revision is no longer available in your account.')
}

export async function createExamReminder(userId, reminder) {
  return insertOwnedRow('exam_reminders', {
    user_id: userId,
    exam_id: reminder.examId,
    reminder_type: reminder.reminderType,
    reminder_at: reminder.reminderAt,
    message: reminder.message.trim(),
    channel: reminder.channel,
    status: 'pending',
  }, reminderFromRow)
}

export async function disableExamReminder(userId, reminderId) {
  return updateOwnedRow('exam_reminders', userId, reminderId, { status: 'disabled' }, reminderFromRow)
}

export async function claimDueExamReminders(userId, now = new Date().toISOString()) {
  assertSupabase()
  const recentCutoff = new Date(Date.parse(now) - 60 * 60 * 1000).toISOString()
  const { data, error } = await supabase.from('exam_reminders')
    .select('*')
    .eq('user_id', userId)
    .eq('status', 'pending')
    .gte('reminder_at', recentCutoff)
    .lte('reminder_at', now)
    .limit(100)
  if (error) throwDatabaseError(error)
  const claimed = []
  for (const reminder of data || []) {
    const { data: updated, error: updateError } = await supabase.from('exam_reminders')
      .update({ status: 'delivered', updated_at: updatedAt() })
      .eq('user_id', userId)
      .eq('id', reminder.id)
      .eq('status', 'pending')
      .select('*')
      .maybeSingle()
    if (updateError) throwDatabaseError(updateError)
    if (updated) claimed.push(reminderFromRow(updated))
  }
  return claimed
}

export function getLocalTimeZone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
}

function zoneParts(value, timeZone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(value))
  return Object.fromEntries(parts.filter(part => part.type !== 'literal').map(part => [part.type, Number(part.value)]))
}

export function dateKeyInTimeZone(value = Date.now(), timeZone = getLocalTimeZone()) {
  const parts = zoneParts(value, timeZone)
  return `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`
}

export function localDateTimeToIso(dateKey, time, timeZone = getLocalTimeZone()) {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey || '')
  const timeMatch = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time || '')
  if (!dateMatch || !timeMatch) throw new Error('Choose a valid local date and time.')
  const date = new Date(Date.UTC(Number(dateMatch[1]), Number(dateMatch[2]) - 1, Number(dateMatch[3])))
  if (
    date.getUTCFullYear() !== Number(dateMatch[1])
    || date.getUTCMonth() + 1 !== Number(dateMatch[2])
    || date.getUTCDate() !== Number(dateMatch[3])
  ) throw new Error('Choose a valid local date and time.')
  const desired = {
    year: Number(dateMatch[1]),
    month: Number(dateMatch[2]),
    day: Number(dateMatch[3]),
    hour: Number(timeMatch[1]),
    minute: Number(timeMatch[2]),
    second: 0,
  }
  let timestamp = Date.UTC(desired.year, desired.month - 1, desired.day, desired.hour, desired.minute)
  const desiredAsUtc = timestamp
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const actual = zoneParts(timestamp, timeZone)
    const actualAsUtc = Date.UTC(actual.year, actual.month - 1, actual.day, actual.hour, actual.minute, actual.second)
    const difference = desiredAsUtc - actualAsUtc
    if (difference === 0) return new Date(timestamp).toISOString()
    timestamp += difference
  }
  throw new Error(`That local time does not exist in ${timeZone} because of a daylight-saving change. Choose another time.`)
}

function localDateStartToIso(dateKey, timeZone) {
  for (let minutes = 0; minutes < 240; minutes += 1) {
    const time = `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
    try {
      return localDateTimeToIso(dateKey, time, timeZone)
    } catch (error) {
      if (!error.message.includes('does not exist')) throw error
    }
  }
  throw new Error(`No valid local start time exists for ${dateKey} in ${timeZone}.`)
}

export function getExamTargetIso(exam) {
  return exam.startTime
    ? localDateTimeToIso(exam.examDate, exam.startTime, exam.timeZone)
    : localDateStartToIso(exam.examDate, exam.timeZone)
}

export function dateTimePartsInTimeZone(iso, timeZone = getLocalTimeZone()) {
  const parts = zoneParts(iso, timeZone)
  return {
    date: `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`,
    time: `${String(parts.hour).padStart(2, '0')}:${String(parts.minute).padStart(2, '0')}`,
  }
}

export function getExamCountdown(exam, now = Date.now()) {
  const today = dateKeyInTimeZone(now, exam.timeZone)
  if (exam.status !== 'upcoming' || exam.examDate < today) return { state: 'past', days: 0, hours: 0, minutes: 0, seconds: 0 }
  if (!exam.startTime && exam.examDate === today) return { state: 'today', days: 0, hours: 0, minutes: 0, seconds: 0 }
  if (!exam.startTime) return {
    state: 'countdown',
    days: (Date.parse(`${exam.examDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000,
    hours: 0,
    minutes: 0,
    seconds: 0,
  }
  const targetIso = getExamTargetIso(exam)
  const target = Date.parse(targetIso)
  const remaining = target - now
  if (remaining <= 0) return { state: 'past', days: 0, hours: 0, minutes: 0, seconds: 0 }
  const seconds = Math.floor(remaining / 1000)
  return {
    state: 'countdown',
    days: Math.floor(seconds / 86400),
    hours: Math.floor((seconds % 86400) / 3600),
    minutes: Math.floor((seconds % 3600) / 60),
    seconds: seconds % 60,
  }
}

export function formatExamDate(dateKey, timeZone = getLocalTimeZone(), options = {}) {
  const iso = localDateTimeToIso(dateKey, '12:00', timeZone)
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone,
    ...options,
  }).format(new Date(iso))
}

export function formatScheduledDateTime(iso, timeZone = getLocalTimeZone()) {
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone,
  }).format(new Date(iso))
}
