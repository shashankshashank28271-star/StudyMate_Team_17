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

export async function uploadStudyDocument({ userId, file, subject = 'Other', category = 'Other', onUploadProgress }) {
  if (!supabase) throw new Error('Supabase is not configured.')
  if (!userId) throw new Error('You must be signed in to upload documents.')

  const validationError = validateStudyDocument(file)
  if (validationError) throw new Error(validationError)

  const mimeType = getStudyDocumentMimeType(file)
  const storagePath = `${userId}/${globalThis.crypto.randomUUID()}/${sanitizeStorageName(file.name)}`
  if (onUploadProgress) {
    const { data, error: sessionError } = await supabase.auth.getSession()
    if (sessionError) throw new Error(`Could not verify your upload session: ${sessionError.message}`)
    if (!data.session?.access_token) throw new Error('Your sign-in session has expired. Sign in again to upload this file.')

    const projectUrl = import.meta.env.VITE_SUPABASE_URL?.trim()
    const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim()
    if (!projectUrl || !anonKey) throw new Error('Supabase upload configuration is unavailable.')

    const encodedPath = storagePath.split('/').map(encodeURIComponent).join('/')
    const endpoint = new URL(`/storage/v1/object/${encodeURIComponent(STUDY_DOCUMENTS_BUCKET)}/${encodedPath}`, projectUrl)
    await new Promise((resolve, reject) => {
      const request = new XMLHttpRequest()
      request.open('POST', endpoint.toString())
      request.setRequestHeader('apikey', anonKey)
      request.setRequestHeader('Authorization', `Bearer ${data.session.access_token}`)
      request.setRequestHeader('Content-Type', mimeType)
      request.setRequestHeader('Cache-Control', 'max-age=3600')
      request.setRequestHeader('x-upsert', 'false')
      request.upload.addEventListener('progress', event => {
        if (event.lengthComputable) {
          onUploadProgress({
            loaded: event.loaded,
            total: event.total,
            percent: Math.round((event.loaded / event.total) * 100),
          })
        }
      })
      request.addEventListener('load', () => {
        if (request.status >= 200 && request.status < 300) {
          onUploadProgress({ loaded: file.size, total: file.size, percent: 100 })
          resolve()
          return
        }
        let message = request.statusText || 'Storage rejected the upload.'
        try {
          const response = JSON.parse(request.responseText)
          message = response.message || response.error || message
        } catch {
          if (request.responseText) message = request.responseText.slice(0, 300)
        }
        reject(new Error(`Upload failed: ${message}`))
      })
      request.addEventListener('error', () => reject(new Error('Upload failed because the network connection was interrupted.')))
      request.addEventListener('abort', () => reject(new Error('Upload was cancelled.')))
      request.send(file)
    })
  } else {
    const { error: storageError } = await supabase.storage
      .from(STUDY_DOCUMENTS_BUCKET)
      .upload(storagePath, file, { cacheControl: '3600', contentType: mimeType, upsert: false })

    if (storageError) throw new Error(`Upload failed: ${storageError.message}`)
  }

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
