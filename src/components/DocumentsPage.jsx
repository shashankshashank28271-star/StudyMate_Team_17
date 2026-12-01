import { useState } from 'react'
import {
  AlertCircle, ArrowRight, BookOpen, Clock3, FileText, HardDrive,
  Layers3, Search, ShieldCheck, Upload,
} from 'lucide-react'

const overview = [
  { label: 'Total documents', icon: FileText, note: 'Unavailable until storage is configured' },
  { label: 'Storage used', icon: HardDrive, note: 'Unavailable until storage is configured' },
  { label: 'Recently uploaded', icon: Clock3, note: 'Unavailable until storage is configured' },
  { label: 'Subjects', icon: BookOpen, note: 'Unavailable until storage is configured' },
]

const missingRequirements = [
  'A private Supabase Storage bucket with an explicit file-size limit and allowed MIME types.',
  'A public.documents metadata table that records the owner, storage path, display name, size, content type, subject, category, and timestamps.',
  'Row Level Security policies for document metadata and storage.objects that restrict reads, writes, updates, and deletes to the authenticated owner.',
]

export default function DocumentsPage() {
  const [showRequirements, setShowRequirements] = useState(false)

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
          disabled
          title="Document storage is not configured for this project."
        >
          <Upload size={17} /> Upload Document
        </button>
      </header>

      <section className="documents-storage-alert" role="status" aria-labelledby="documents-storage-title">
        <span className="documents-alert-icon"><AlertCircle size={19} /></span>
        <div>
          <strong id="documents-storage-title">Document storage is not configured</strong>
          <p>This project has no document table or Storage bucket. Uploads and document records cannot be saved yet.</p>
        </div>
        <button
          type="button"
          className="documents-requirements-toggle"
          aria-expanded={showRequirements}
          aria-controls="documents-requirements"
          onClick={() => setShowRequirements(current => !current)}
        >
          {showRequirements ? 'Hide requirements' : 'View requirements'} <ArrowRight size={15} />
        </button>
      </section>

      <section
        className="documents-requirements"
        id="documents-requirements"
        aria-label="Required backend setup"
        hidden={!showRequirements}
      >
        <div className="documents-requirements-heading">
          <ShieldCheck size={18} />
          <div><strong>Backend setup needed</strong><span>Configure these before enabling uploads.</span></div>
        </div>
        <ol>
          {missingRequirements.map(requirement => <li key={requirement}>{requirement}</li>)}
        </ol>
        <p>Folders are not supported by the current data model. Add a folder relationship and owner-scoped policies before enabling folder actions.</p>
      </section>

      <section className="documents-overview" aria-label="Document overview">
        {overview.map(({ label, icon: Icon, note }) => (
          <article className="documents-stat-card" key={label}>
            <span className="documents-stat-icon"><Icon size={18} /></span>
            <div>
              <span>{label}</span>
              <strong aria-label={`${label}: unavailable`}>—</strong>
              <small>{note}</small>
            </div>
          </article>
        ))}
      </section>

      <div className="documents-tools" aria-label="Document search and filters unavailable">
        <label className="documents-search">
          <Search size={17} aria-hidden="true" />
          <input type="search" aria-label="Search documents" placeholder="Search documents..." disabled />
        </label>
        <select aria-label="Filter by subject" disabled defaultValue="">
          <option value="">All subjects</option>
        </select>
        <select aria-label="Filter by file type" disabled defaultValue="">
          <option value="">All file types</option>
        </select>
        <select aria-label="Sort documents" disabled defaultValue="">
          <option value="">Sort documents</option>
        </select>
      </div>

      <section className="documents-content" aria-labelledby="documents-empty-title">
        <div className="documents-empty-icon"><FileText size={25} /></div>
        <span className="documents-empty-kicker">YOUR MATERIALS, ALL TOGETHER</span>
        <h2 id="documents-empty-title">Your document library is waiting</h2>
        <p>Once private storage is configured, you can upload notes and handouts, organize them by subject, and find them here whenever you need them.</p>
        <div className="documents-upload-dropzone" aria-disabled="true">
          <span className="documents-upload-icon"><Upload size={20} /></span>
          <strong>Upload is unavailable right now</strong>
          <span>PDF, DOC, DOCX, PPT, PPTX, TXT, JPG, JPEG, PNG</span>
          <small>File size limits will be shown after the storage bucket is configured.</small>
        </div>
        <button
          className="documents-inline-link"
          type="button"
          onClick={() => setShowRequirements(true)}
          aria-controls="documents-requirements"
        >
          See what needs to be configured <ArrowRight size={15} />
        </button>
      </section>
    </div>
  )
}
