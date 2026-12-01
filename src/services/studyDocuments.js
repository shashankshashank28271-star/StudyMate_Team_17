import { supabase } from '../auth/supabase'

export const STUDY_DOCUMENTS_BUCKET = 'study-documents'
export const MAX_STUDY_DOCUMENT_SIZE = 25 * 1024 * 1024
export const STUDY_DOCUMENT_COLUMNS = 'id,user_id,name,storage_path,mime_type,size_bytes,subject,category,created_at,updated_at'
export const ACCEPTED_STUDY_DOCUMENTS = [
  '.pdf', '.doc', '.docx', '.ppt', '.pptx', '.txt', '.jpg', '.jpeg', '.png',
].join(',')

const fileTypes = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  txt: 'text/plain',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
}

export function getStudyDocumentMimeType(file) {
  const extension = file.name.split('.').pop()?.toLowerCase()
  const expectedType = fileTypes[extension]
  if (!expectedType) return null
  if (file.type && file.type !== expectedType && file.type !== 'application/octet-stream') return null
  return expectedType
}

export function validateStudyDocument(file) {
  if (!getStudyDocumentMimeType(file)) return 'Unsupported file type. Choose one of the listed formats.'
  if (file.size === 0) return 'This file is empty.'
  if (file.size > MAX_STUDY_DOCUMENT_SIZE) return 'The file exceeds the 25 MB storage limit.'
  return ''
}

function sanitizeStorageName(name) {
  return name
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N}._ ()-]/gu, '_')
    .replace(/^\.+/, '')
    .trim()
    .slice(0, 120) || 'document'
}

export async function uploadStudyDocument({ userId, file, subject = 'Other', category = 'Other' }) {
  if (!supabase) throw new Error('Supabase is not configured.')
  if (!userId) throw new Error('You must be signed in to upload documents.')

  const validationError = validateStudyDocument(file)
  if (validationError) throw new Error(validationError)

  const mimeType = getStudyDocumentMimeType(file)
  const storagePath = `${userId}/${globalThis.crypto.randomUUID()}/${sanitizeStorageName(file.name)}`
  const { error: storageError } = await supabase.storage
    .from(STUDY_DOCUMENTS_BUCKET)
    .upload(storagePath, file, { cacheControl: '3600', contentType: mimeType, upsert: false })

  if (storageError) throw new Error(`Upload failed: ${storageError.message}`)

  const { data: document, error: metadataError } = await supabase
    .from('documents')
    .insert({
      user_id: userId,
      name: file.name,
      storage_path: storagePath,
      mime_type: mimeType,
      size_bytes: file.size,
      subject,
      category,
    })
    .select(STUDY_DOCUMENT_COLUMNS)
    .single()

  if (metadataError) {
    let cleanupMessage = ' The uploaded object was removed.'
    try {
      const { error: cleanupError } = await supabase.storage.from(STUDY_DOCUMENTS_BUCKET).remove([storagePath])
      if (cleanupError) cleanupMessage = ` Storage cleanup also failed: ${cleanupError.message}`
    } catch (cleanupError) {
      cleanupMessage = ` Storage cleanup also failed: ${cleanupError instanceof Error ? cleanupError.message : 'Unexpected cleanup error.'}`
    }
    throw new Error(`Could not save document details: ${metadataError.message}.${cleanupMessage}`)
  }

  return document
}
