import { useRef, useState } from 'react'
import {
  AlertCircle, ArrowDownAZ, ArrowRight, BookOpen, BookCheck, Clock3,
  GraduationCap, Layers3, Search, ShieldCheck, Sparkles, Target,
} from 'lucide-react'

const metrics = [
  { label: 'Enrolled subjects', icon: GraduationCap },
  { label: 'Completed lessons', icon: BookCheck },
  { label: 'In progress', icon: Target },
  { label: 'Learning hours', icon: Clock3 },
]

const learningRequirements = [
  'A subjects catalog with subject names, descriptions, categories, and visibility rules.',
  'Module and lesson tables linked to subjects, including lesson content and optional duration/resource fields.',
  'An owner-scoped subject_enrollments and lesson_progress model to track a student’s enrollment, completion, and last access.',
  'A learning_sessions table or equivalent duration records if learning hours are to be calculated.',
]

export default function LearningPage() {
  const [showRequirements, setShowRequirements] = useState(false)
  const subjectsRef = useRef(null)

  const browseSubjects = () => {
    const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
    subjectsRef.current?.scrollIntoView({ behavior, block: 'start' })
  }

  return (
    <div className="learning-page">
      <header className="learning-page-heading">
        <div>
          <span className="learning-eyebrow"><Sparkles size={14} /> YOUR LEARNING SPACE</span>
          <h1>My Learning</h1>
          <p>Your learning journey, all in one place.</p>
        </div>
        <button className="learning-browse-button" type="button" onClick={browseSubjects}>
          <BookOpen size={17} /> Browse Subjects
        </button>
      </header>

      <section className="learning-backend-alert" role="status" aria-labelledby="learning-backend-title">
        <span className="learning-alert-icon"><AlertCircle size={19} /></span>
        <div>
          <strong id="learning-backend-title">Learning catalog is not connected</strong>
          <p>This project has no subject or lesson tables, so there is no learning content or student progress to display.</p>
        </div>
        <button
          type="button"
          className="learning-requirements-toggle"
          aria-expanded={showRequirements}
          aria-controls="learning-requirements"
          onClick={() => setShowRequirements(current => !current)}
        >
          {showRequirements ? 'Hide details' : 'View requirements'} <ArrowRight size={15} />
        </button>
      </section>

      <section
        className="learning-requirements"
        id="learning-requirements"
        aria-label="Learning backend requirements"
        hidden={!showRequirements}
      >
        <div className="learning-requirements-title">
          <ShieldCheck size={18} />
          <div><strong>Backend data needed</strong><span>These structures are missing from the connected project.</span></div>
        </div>
        <ol>
          {learningRequirements.map(requirement => <li key={requirement}>{requirement}</li>)}
        </ol>
        <p>Catalog write access also needs an explicit content-authoring policy or trusted admin workflow. No schema or policies were created.</p>
      </section>

      <section className="learning-overview" aria-label="Learning overview">
        {metrics.map(({ label, icon: Icon }) => (
          <article className="learning-metric-card" key={label}>
            <span className="learning-metric-icon"><Icon size={18} /></span>
            <div>
              <span>{label}</span>
              <strong aria-label={`${label}: unavailable`}>—</strong>
              <small>Unavailable until learning data is configured</small>
            </div>
          </article>
        ))}
      </section>

      <section className="learning-panel learning-continue-panel" aria-labelledby="learning-continue-title">
        <header className="learning-panel-heading">
          <div>
            <span className="learning-section-eyebrow">PICK UP WHERE YOU LEFT OFF</span>
            <h2 id="learning-continue-title">Continue Learning</h2>
          </div>
        </header>
        <div className="learning-empty-state">
          <span className="learning-empty-icon"><Clock3 size={21} /></span>
          <strong>No recent lessons available</strong>
          <p>Recent lessons and unfinished work will appear here when lesson activity is stored for your account.</p>
        </div>
      </section>

      <section className="learning-panel learning-subjects-panel" aria-labelledby="learning-subjects-title" ref={subjectsRef}>
        <header className="learning-panel-heading learning-subjects-heading">
          <div>
            <span className="learning-section-eyebrow">BUILD YOUR KNOWLEDGE</span>
            <h2 id="learning-subjects-title">My Subjects</h2>
          </div>
          <span className="learning-catalog-status"><Layers3 size={14} /> Catalog unavailable</span>
        </header>

        <div className="learning-controls" aria-label="Learning search and filters unavailable">
          <label className="learning-search">
            <Search size={17} aria-hidden="true" />
            <input type="search" aria-label="Search subjects and lessons" placeholder="Search subjects or lessons..." disabled />
          </label>
          <select aria-label="Filter by category" disabled defaultValue="">
            <option value="">All categories</option>
          </select>
          <select aria-label="Filter by learning status" disabled defaultValue="">
            <option value="">All statuses</option>
          </select>
          <select aria-label="Sort learning materials" disabled defaultValue="">
            <option value="">Sort by</option>
          </select>
          <button type="button" className="learning-sort-button" disabled aria-label="Sort alphabetically">
            <ArrowDownAZ size={16} /> A–Z
          </button>
        </div>

        <div className="learning-subjects-empty">
          <span className="learning-empty-icon"><BookOpen size={22} /></span>
          <span className="learning-section-eyebrow">YOUR NEXT CHAPTER STARTS HERE</span>
          <h3>No subjects have been added yet</h3>
          <p>There is no subject catalog connected to this account yet. Once subjects and lessons are available, your progress and continue-learning recommendations will appear here.</p>
          <button type="button" className="learning-details-link" onClick={() => setShowRequirements(true)}>
            See what needs to be configured <ArrowRight size={15} />
          </button>
        </div>
      </section>
    </div>
  )
}
