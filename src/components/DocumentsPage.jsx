import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle, BookOpen, CheckCircle2, Clock3, Download, FileText,
  HardDrive, Layers3, LoaderCircle, Search, Upload, X,
} from 'lucide-react'
import { supabase } from '../auth/supabase'
import {
  ACCEPTED_STUDY_DOCUMENTS, STUDY_DOCUMENTS_BUCKET, STUDY_DOCUMENT_COLUMNS,
  uploadStudyDocument, validateStudyDocument,
} from '../services/studyDocuments'

function formatSize(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '—'
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB']
  let size = bytes / 1024
  let unitIndex = 0
  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024
    unitIndex += 1
  }
  return `${size.toFixed(size < 10 ? 1 : 0)} ${units[unitIndex]}`
}

function formatDate(value) {
  if (!value) return 'Date unavailable'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Date unavailable' : date.toLocaleDateString()
}

export default function DocumentsPage({ user }) {
  const fileInputRef = useRef(null)
  const [documents, setDocuments] = useState([])
  const [loading, setLoading] = useState(true)
  const [uploading, setUploading] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [actionError, setActionError] = useState('')
  const [search, setSearch] = useState('')
  const [subjectFilter, setSubjectFilter] = useState('')
  const [typeFilter, setTypeFilter] = useState('')
  const [sort, setSort] = useState('newest')
  const [uploadResults, setUploadResults] = useState([])
  const [preview, setPreview] = useState(null)

  useEffect(() => {
    let active = true

    async function loadDocuments() {
      setLoading(true)
      setLoadError('')
      setDocuments([])
      if (!user?.id || !supabase) {
        if (active) {
          setLoadError('Your document library is unavailable. Please sign in again and retry.')
          setLoading(false)
        }
        return
      }

      try {
        const { data, error } = await supabase
          .from('documents')
          .select(STUDY_DOCUMENT_COLUMNS)
          .eq('user_id', user.id)
          .order('created_at', { ascending: false })

        if (!active) return
        if (error) {
          setLoadError(`Could not load your documents: ${error.message}`)
        } else {
          setDocuments(data || [])
        }
      } catch (error) {
        if (active) {
          setLoadError(`Could not load your documents: ${error instanceof Error ? error.message : 'Unexpected network or server error.'}`)
        }
      } finally {
        if (active) setLoading(false)
      }
    }

    loadDocuments()
    return () => { active = false }
  }, [user?.id])

  const subjects = useMemo(
    () => [...new Set(documents.map(document => document.subject).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    [documents],
  )
  const fileTypes = useMemo(
    () => [...new Set(documents.map(document => document.name.split('.').pop()?.toUpperCase()).filter(Boolean))].sort(),
    [documents],
  )
  const visibleDocuments = useMemo(() => {
    const filtered = documents.filter(document => {
      const matchesSearch = document.name.toLowerCase().includes(search.trim().toLowerCase())
      const matchesSubject = !subjectFilter || document.subject === subjectFilter
      const extension = document.name.split('.').pop()?.toUpperCase()
      return matchesSearch && matchesSubject && (!typeFilter || extension === typeFilter)
    })
    return filtered.sort((a, b) => {
      if (sort === 'oldest') return new Date(a.created_at) - new Date(b.created_at)
      if (sort === 'alphabetical') return a.name.localeCompare(b.name)
      if (sort === 'size') return (b.size_bytes || 0) - (a.size_bytes || 0)
      return new Date(b.created_at) - new Date(a.created_at)
    })
  }, [documents, search, subjectFilter, typeFilter, sort])

  const storageUsed = documents.reduce((total, document) => total + (document.size_bytes || 0), 0)
  const activeFilters = search || subjectFilter || typeFilter

  function updateUploadResult(id, updates) {
    setUploadResults(current => current.map(result => result.id === id ? { ...result, ...updates } : result))
  }

  async function uploadFiles(fileList) {
    const files = Array.from(fileList || [])
    if (!files.length) return
    if (uploading) {
      setActionError('Please wait for the current upload to finish before adding more files.')
      return
    }
    setActionError('')

    const queuedFiles = files.map((file, index) => ({
      id: `${Date.now()}-${index}-${file.name}`,
      name: file.name,
      size: file.size,
      status: 'pending',
      message: 'Waiting to upload',
    }))
    setUploadResults(queuedFiles)

    if (!user?.id || !supabase) {
      setActionError('You must be signed in to upload documents.')
      return
    }

    setUploading(true)
    try {
      for (let index = 0; index < files.length; index += 1) {
        const file = files[index]
        const result = queuedFiles[index]
        const validationError = validateStudyDocument(file)
        if (validationError) {
          updateUploadResult(result.id, { status: 'failed', message: validationError })
          continue
        }

        updateUploadResult(result.id, { status: 'uploading', message: 'Uploading to your private library…' })
        try {
          const document = await uploadStudyDocument({ userId: user.id, file })
          setDocuments(current => [document, ...current])
          updateUploadResult(result.id, { status: 'complete', message: 'Uploaded successfully.' })
        } catch (error) {
          updateUploadResult(result.id, {
            status: 'failed',
            message: `Upload failed: ${error instanceof Error ? error.message : 'Unexpected network or server error.'}`,
          })
        }
      }
    } finally {
      setUploading(false)
    }
  }

  async function downloadDocument(document) {
    setActionError('')
    try {
      const { data, error } = await supabase.storage
        .from(STUDY_DOCUMENTS_BUCKET)
        .createSignedUrl(document.storage_path, 60, { download: document.name })
      if (error) {
        setActionError(`Could not prepare the download: ${error.message}`)
        return
      }
      const link = window.document.createElement('a')
      link.href = data.signedUrl
      link.download = document.name
      link.rel = 'noopener noreferrer'
      window.document.body.appendChild(link)
      link.click()
      link.remove()
    } catch (error) {
      setActionError(`Could not prepare the download: ${error instanceof Error ? error.message : 'Unexpected network or server error.'}`)
    }
  }

  async function previewDocument(document) {
    setActionError('')
    try {
      const { data, error } = await supabase.storage
        .from(STUDY_DOCUMENTS_BUCKET)
        .createSignedUrl(document.storage_path, 60)
      if (error) {
        setActionError(`Could not open the PDF preview: ${error.message}`)
        return
      }
      setPreview({ name: document.name, url: data.signedUrl })
    } catch (error) {
      setActionError(`Could not open the PDF preview: ${error instanceof Error ? error.message : 'Unexpected network or server error.'}`)
    }
  }

  function clearFilters() {
    setSearch('')
    setSubjectFilter('')
    setTypeFilter('')
    setSort('newest')
  }

  const overview = [
    { label: 'Total documents', value: loading ? '—' : documents.length, icon: FileText, note: 'In your library' },
    { label: 'Storage used', value: loading ? '—' : formatSize(storageUsed), icon: HardDrive, note: 'Across uploaded files' },
    { label: 'Recently uploaded', value: loading ? '—' : formatDate(documents[0]?.created_at), icon: Clock3, note: documents.length ? 'Most recent document' : 'No uploads yet' },
    { label: 'Subjects', value: loading ? '—' : subjects.length, icon: BookOpen, note: 'Represented in your library' },
  ]

  return (
    <div className="documents-page">
      <header className="documents-heading">
        <div>
          <span className="documents-eyebrow"><Layers3 size={14} /> YOUR STUDY LIBRARY</span>
          <h1>My Documents</h1>
          <p>All your study materials, organized in one place.</p>
        </div>
        <button
          className="documents-upload-button"
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={uploading || loading}
        >
          {uploading ? <LoaderCircle className="documents-spin" size={17} /> : <Upload size={17} />}
          {uploading ? 'Uploading…' : 'Upload Document'}
        </button>
        <input
          ref={fileInputRef}
          className="documents-file-input"
          type="file"
          accept={ACCEPTED_STUDY_DOCUMENTS}
          multiple
          onChange={event => {
            uploadFiles(event.target.files)
            event.target.value = ''
          }}
          aria-label="Choose documents to upload"
        />
      </header>

      <section className="documents-overview" aria-label="Document overview">
        {overview.map(({ label, value, icon: Icon, note }) => (
          <article className="documents-stat-card" key={label}>
            <span className="documents-stat-icon"><Icon size={18} /></span>
            <div>
              <span>{label}</span>
              <strong>{value}</strong>
              <small>{note}</small>
            </div>
          </article>
        ))}
      </section>

      {(loadError || actionError) && (
        <p className="documents-error" role="alert"><AlertCircle size={16} />{loadError || actionError}</p>
      )}

      <div className="documents-tools" aria-label="Search and filter documents">
        <label className="documents-search">
          <Search size={17} aria-hidden="true" />
          <input
            type="search"
            aria-label="Search documents"
            placeholder="Search documents..."
            value={search}
            onChange={event => setSearch(event.target.value)}
          />
        </label>
        <select aria-label="Filter by subject" value={subjectFilter} onChange={event => setSubjectFilter(event.target.value)}>
          <option value="">All subjects</option>
          {subjects.map(subject => <option key={subject} value={subject}>{subject}</option>)}
        </select>
        <select aria-label="Filter by file type" value={typeFilter} onChange={event => setTypeFilter(event.target.value)}>
          <option value="">All file types</option>
          {fileTypes.map(type => <option key={type} value={type}>{type}</option>)}
        </select>
        <select aria-label="Sort documents" value={sort} onChange={event => setSort(event.target.value)}>
          <option value="newest">Newest first</option>
          <option value="oldest">Oldest first</option>
          <option value="alphabetical">Alphabetical</option>
          <option value="size">Largest first</option>
        </select>
      </div>
      {activeFilters && (
        <button className="documents-clear-filters" type="button" onClick={clearFilters}>Clear filters</button>
      )}

      {uploadResults.length > 0 && (
        <section className="documents-upload-results" aria-live="polite" aria-label="Upload results">
          <div className="documents-section-heading">
            <h2>Upload status</h2>
            <button type="button" aria-label="Dismiss upload results" onClick={() => setUploadResults([])} disabled={uploading}>
              <X size={16} />
            </button>
          </div>
          {uploadResults.map(result => (
            <div className={`documents-upload-result is-${result.status}`} key={result.id}>
              {result.status === 'complete' ? <CheckCircle2 size={17} /> :
                result.status === 'failed' ? <AlertCircle size={17} /> :
                  result.status === 'uploading' ? <LoaderCircle className="documents-spin" size={17} /> :
                    <FileText size={17} />}
              <span className="documents-result-name" title={result.name}>{result.name}</span>
              <small>{formatSize(result.size)}</small>
              <span className="documents-result-message">{result.message}</span>
            </div>
          ))}
        </section>
      )}

      <section className="documents-library" aria-label="Your documents">
        <div className="documents-section-heading">
          <div>
            <h2>Your documents</h2>
            <span>{loading ? 'Loading your private library…' : `${visibleDocuments.length} ${visibleDocuments.length === 1 ? 'document' : 'documents'}`}</span>
          </div>
        </div>

        {loading ? (
          <div className="documents-loading" role="status"><LoaderCircle className="documents-spin" size={22} /> Loading documents…</div>
        ) : visibleDocuments.length ? (
          <div className="documents-list">
            {visibleDocuments.map(document => {
              const isPdf = document.mime_type === 'application/pdf'
              return (
                <article className="documents-row" key={document.id}>
                  <span className="documents-row-icon"><FileText size={19} /></span>
                  <div className="documents-row-main">
                    <strong title={document.name}>{document.name}</strong>
                    <span>{document.subject || 'Other'} · {document.name.split('.').pop()?.toUpperCase()} · {formatSize(document.size_bytes)}</span>
                  </div>
                  <time dateTime={document.created_at}>{formatDate(document.created_at)}</time>
                  <div className="documents-row-actions">
                    {isPdf && (
                      <button type="button" onClick={() => previewDocument(document)} aria-label={`Preview ${document.name}`}>
                        Preview
                      </button>
                    )}
                    <button type="button" onClick={() => downloadDocument(document)} aria-label={`Download ${document.name}`}>
                      <Download size={15} /> <span>Download</span>
                    </button>
                  </div>
                </article>
              )
            })}
          </div>
        ) : documents.length && activeFilters ? (
          <div className="documents-empty documents-no-results">
            <Search size={22} />
            <h3>No matching documents</h3>
            <p>Try a different search or clear your filters.</p>
            <button type="button" onClick={clearFilters}>Clear filters</button>
          </div>
        ) : (
          <div
            className={`documents-empty documents-dropzone${dragging ? ' is-dragging' : ''}`}
            onDragOver={event => { event.preventDefault(); setDragging(true) }}
            onDragLeave={() => setDragging(false)}
            onDrop={event => {
              event.preventDefault()
              setDragging(false)
              uploadFiles(event.dataTransfer.files)
            }}
          >
            <span className="documents-empty-icon"><Upload size={22} /></span>
            <h3>{documents.length ? 'No documents match these filters' : 'Your document library is waiting'}</h3>
            <p>{documents.length
              ? 'Clear your filters to see all your study materials.'
              : 'Upload your notes and handouts to keep your study materials together.'}</p>
            <strong>Drop files here or <button type="button" onClick={() => fileInputRef.current?.click()}>browse files</button></strong>
            <small>PDF, DOC, DOCX, PPT, PPTX, TXT, JPG, JPEG, PNG · Up to 25 MB per file</small>
          </div>
        )}
      </section>

      {preview && (
        <div className="documents-preview-backdrop" role="presentation" onClick={() => setPreview(null)}>
          <section
            className="documents-preview-dialog"
            role="dialog"
            aria-modal="true"
            aria-label={`PDF preview: ${preview.name}`}
            onClick={event => event.stopPropagation()}
          >
            <header>
              <strong title={preview.name}>{preview.name}</strong>
              <button type="button" aria-label="Close preview" onClick={() => setPreview(null)}><X size={18} /></button>
            </header>
            <iframe src={preview.url} title={`PDF preview: ${preview.name}`} />
          </section>
        </div>
      )}
    </div>
  )
}
