import { useState } from 'react'
import {
  ArrowDown, ArrowRight, BookOpen, Check, ChevronRight, Eye, EyeOff,
  FileText, Layers, LoaderCircle, LockKeyhole, Mail, Menu, Sparkles,
  Target, TrendingUp, Upload, UserRound, X
} from 'lucide-react'
import { isSupabaseConfigured, supabase } from '../auth/supabase'
import { useAuth } from '../auth/useAuth'
import '../styles/public-pages.css'

const copyrightYear = new Date().getFullYear()

const features = [
  { icon: Sparkles, title: 'AI-powered learning', description: 'Get clear explanations and personal guidance when a topic feels difficult.' },
  { icon: FileText, title: 'Smart document management', description: 'Keep your study materials together and easy to find.' },
  { icon: Layers, title: 'AI-generated flashcards', description: 'Turn important concepts into quick, focused review sessions.' },
  { icon: Target, title: 'Interactive practice tests', description: 'Practise at your pace and build confidence one question at a time.' },
  { icon: BookOpen, title: 'Personalized study planning', description: 'Bring structure to your study time with goals that fit your routine.' },
  { icon: TrendingUp, title: 'Progress tracking', description: 'See your learning habits and celebrate steady progress.' },
]

function RouteLink({ href, onNavigate, className = '', children, ...props }) {
  const { onClick: onLinkClick, ...linkProps } = props
  return (
    <a
      href={href}
      className={className}
      onClick={event => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return
        event.preventDefault()
        if (onLinkClick) onLinkClick(event)
        else onNavigate(href)
      }}
      {...linkProps}
    >
      {children}
    </a>
  )
}

export function LandingPage({ onNavigate }) {
  const [menuOpen, setMenuOpen] = useState(false)

  const closeMenu = () => setMenuOpen(false)
  const scrollLink = id => event => {
    event.preventDefault()
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' })
    closeMenu()
  }

  return (
    <div className="public-site">
      <header className="landing-header">
        <a className="public-brand" href="/" onClick={event => { event.preventDefault(); onNavigate('/') }}>
          <span className="public-brand-mark"><BookOpen size={20} /></span>
          <span>Study<span>Mate</span></span>
        </a>
        <button className="landing-menu-button" onClick={() => setMenuOpen(open => !open)} aria-label={menuOpen ? 'Close menu' : 'Open menu'}>
          {menuOpen ? <X size={21} /> : <Menu size={21} />}
        </button>
        <nav className={`landing-nav ${menuOpen ? 'open' : ''}`} aria-label="Landing page navigation">
          <a href="#home" onClick={scrollLink('home')}>Home</a>
          <a href="#features" onClick={scrollLink('features')}>Features</a>
          <a href="#how-it-works" onClick={scrollLink('how-it-works')}>How It Works</a>
          <a href="#about" onClick={scrollLink('about')}>About</a>
          <div className="landing-auth-links">
            <RouteLink href="/login" onNavigate={onNavigate} className="button button-quiet" onClick={event => { event.preventDefault(); closeMenu(); onNavigate('/login') }}>Sign In</RouteLink>
            <RouteLink href="/signup" onNavigate={onNavigate} className="button button-primary" onClick={event => { event.preventDefault(); closeMenu(); onNavigate('/signup') }}>Get Started <ArrowRight size={16} /></RouteLink>
          </div>
        </nav>
      </header>

      <main>
        <section className="landing-hero" id="home">
          <div className="landing-hero-copy">
            <span className="eyebrow"><Sparkles size={15} /> YOUR PERSONAL AI STUDY COMPANION</span>
            <h1>Study Smarter.<br /><span>Achieve More.</span></h1>
            <p>Your personal AI-powered learning companion. Organize your notes, understand difficult concepts, practise smarter and take control of your learning journey.</p>
            <div className="landing-hero-actions">
              <RouteLink href="/signup" onNavigate={onNavigate} className="button button-primary">Get Started <ArrowRight size={17} /></RouteLink>
              <a className="button button-outline" href="#features" onClick={scrollLink('features')}>Explore Features <ArrowDown size={16} /></a>
            </div>
            <div className="hero-note"><span className="hero-note-mark"><Check size={14} /></span> A calmer, clearer way to learn every day</div>
          </div>
          <div className="landing-visual" aria-label="StudyMate AI learning companion illustration">
            <span className="visual-orbit orbit-one" />
            <span className="visual-orbit orbit-two" />
            <span className="visual-glow" />
            <img src="/studymate-mascot.png" alt="StudyMate’s friendly AI learning companion" />
            <div className="visual-caption"><span className="caption-dot" /><span><b>Meet your study companion</b><small>Here to help you keep moving forward</small></span></div>
          </div>
          <div className="hero-decoration decoration-one" />
          <div className="hero-decoration decoration-two" />
        </section>

        <section className="features-section" id="features">
          <div className="section-intro">
            <span className="eyebrow">EVERYTHING YOU NEED TO LEARN</span>
            <h2>Make every study session count.</h2>
            <p>Thoughtful tools that help you spend less time organizing and more time understanding.</p>
          </div>
          <div className="feature-grid">
            {features.map(({ icon: Icon, title, description }, index) => (
              <article className="feature-card" key={title} style={{ '--delay': `${index * 55}ms` }}>
                <span className="feature-icon"><Icon size={22} /></span>
                <h3>{title}</h3>
                <p>{description}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="how-section" id="how-it-works">
          <div className="section-intro">
            <span className="eyebrow">A SIMPLE WAY TO GET STARTED</span>
            <h2>From study materials to real progress.</h2>
          </div>
          <div className="steps-grid">
            {[
              { number: '01', icon: Upload, title: 'Upload your study materials', body: 'Bring your notes and resources into one organized study space.' },
              { number: '02', icon: Sparkles, title: 'Learn with your AI companion', body: 'Explore tricky topics with guidance that helps concepts click.' },
              { number: '03', icon: Target, title: 'Practise, track and improve', body: 'Test your understanding, review progress and keep building momentum.' },
            ].map(({ number, icon: Icon, title, body }) => (
              <article className="step-card" key={number}>
                <span className="step-number">{number}</span>
                <span className="step-icon"><Icon size={22} /></span>
                <h3>{title}</h3>
                <p>{body}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="final-cta" id="about">
          <div className="cta-light" />
          <span className="eyebrow">YOUR NEXT CHAPTER STARTS HERE</span>
          <h2>Your smarter learning journey<br />starts today.</h2>
          <p>Build a study routine that works for you, one small step at a time.</p>
          <RouteLink href="/signup" onNavigate={onNavigate} className="button button-primary">Create Your Free Account <ChevronRight size={17} /></RouteLink>
        </section>
      </main>

      <footer className="landing-footer">
        <a className="public-brand" href="/" onClick={event => { event.preventDefault(); onNavigate('/') }}>
          <span className="public-brand-mark"><BookOpen size={18} /></span>
          <span>Study<span>Mate</span></span>
        </a>
        <p>Learn with confidence. Grow at your own pace.</p>
        <nav aria-label="Footer navigation">
          <a href="#about" onClick={scrollLink('about')}>About</a>
          <a href="#features" onClick={scrollLink('features')}>Features</a>
          <a href="/privacy">Privacy Policy</a>
          <a href="/terms">Terms of Service</a>
        </nav>
        <small>© {copyrightYear} StudyMate. All rights reserved.</small>
      </footer>
    </div>
  )
}

export function LegalPage({ page, onNavigate }) {
  const title = page === '/privacy' ? 'Privacy Policy' : 'Terms of Service'
  return (
    <main className="legal-page">
      <a className="public-brand" href="/" onClick={event => { event.preventDefault(); onNavigate('/') }}>
        <span className="public-brand-mark"><BookOpen size={20} /></span>
        <span>Study<span>Mate</span></span>
      </a>
      <article>
        <span className="eyebrow">STUDYMATE</span>
        <h1>{title}</h1>
        <p>This document has not been provided for this StudyMate project. Please contact the StudyMate administrator for the current {page === '/privacy' ? 'privacy details' : 'terms'} before creating an account.</p>
        <a className="button button-outline" href="/" onClick={event => { event.preventDefault(); onNavigate('/') }}>Return to StudyMate</a>
      </article>
    </main>
  )
}

function getFriendlyAuthError(error) {
  const message = (error?.message ?? '').toLowerCase()
  if (message.includes('invalid login credentials') || message.includes('invalid credentials')) return 'That email and password combination was not recognized. Check your details and try again.'
  if (message.includes('email not confirmed')) return 'Please verify your email address using the confirmation link we sent before signing in.'
  if (message.includes('already registered') || message.includes('already been registered') || message.includes('user already exists')) return 'An account with this email already exists. Try signing in instead.'
  if (message.includes('password should be') || message.includes('password is too weak') || message.includes('weak password')) return 'Choose a stronger password with at least 8 characters.'
  if (message.includes('fetch') || message.includes('network') || message.includes('failed to send')) return 'We could not reach the authentication service. Check your connection and try again.'
  return error?.message || 'Something went wrong. Please try again.'
}

function AuthLayout({ title, description, children, onNavigate }) {
  return (
    <main className="auth-page">
      <div className="auth-side">
        <a className="public-brand" href="/" onClick={event => { event.preventDefault(); onNavigate('/') }}>
          <span className="public-brand-mark"><BookOpen size={20} /></span>
          <span>Study<span>Mate</span></span>
        </a>
        <div className="auth-side-copy">
          <span className="eyebrow"><Sparkles size={14} /> YOUR LEARNING, IN GOOD COMPANY</span>
          <h2>Small steps.<br />Brighter futures.</h2>
          <p>Build confidence in what you’re learning and find a rhythm that feels right for you.</p>
        </div>
        <div className="auth-mascot"><span /><img src="/studymate-mascot.png" alt="" /></div>
        <div className="auth-side-footer">StudyMate — your personal learning companion</div>
      </div>
      <div className="auth-main">
        <div className="auth-card">
          <a className="auth-back-link" href="/" onClick={event => { event.preventDefault(); onNavigate('/') }}>← Back to home</a>
          <header className="auth-heading"><h1>{title}</h1><p>{description}</p></header>
          {children}
        </div>
      </div>
    </main>
  )
}

function Field({ label, type, value, onChange, placeholder, autoComplete, rightAction, ...props }) {
  const inputId = props.id ?? `auth-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`
  return (
    <div className="auth-field">
      <label htmlFor={inputId}>{label}</label>
      <span className="auth-input-wrap">
        {type === 'email' ? <Mail size={17} /> : type === 'text' ? <UserRound size={17} /> : <LockKeyhole size={17} />}
        <input id={inputId} type={type} value={value} onChange={onChange} placeholder={placeholder} autoComplete={autoComplete} {...props} />
        {rightAction}
      </span>
    </div>
  )
}

function PasswordToggle({ visible, onToggle, label }) {
  const Icon = visible ? EyeOff : Eye
  return <button className="password-toggle" type="button" onClick={onToggle} aria-label={`${visible ? 'Hide' : 'Show'} ${label}`}><Icon size={17} /></button>
}

function AuthNotice({ children, success = false }) {
  return <div className={`auth-notice ${success ? 'success' : 'error'}`} role={success ? 'status' : 'alert'}>{children}</div>
}

export function LoginPage({ onNavigate }) {
  const { authError, clearAuthError } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async event => {
    event.preventDefault()
    setError('')
    clearAuthError()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) || !password) {
      setError('Enter a valid email address and password to continue.')
      return
    }
    if (!isSupabaseConfigured || !supabase) {
      setError(authError || 'Authentication is not configured. Add the Supabase project URL and anon key to your environment.')
      return
    }
    setBusy(true)
    try {
      const { error: signInError } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
      if (signInError) {
        setError(getFriendlyAuthError(signInError))
        return
      }
      const returnTo = window.history.state?.returnTo
      onNavigate(returnTo?.startsWith('/') && !returnTo.startsWith('//') ? returnTo : '/home')
    } catch (signInError) {
      setError(getFriendlyAuthError(signInError))
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthLayout title="Welcome back" description="Sign in to continue your learning journey." onNavigate={onNavigate}>
      <form className="auth-form" onSubmit={submit} noValidate>
        {(error || authError) && <AuthNotice>{error || authError}</AuthNotice>}
        <Field label="Email address" type="email" value={email} onChange={event => setEmail(event.target.value)} placeholder="you@example.com" autoComplete="email" />
        <Field label="Password" type={showPassword ? 'text' : 'password'} value={password} onChange={event => setPassword(event.target.value)} placeholder="Enter your password" autoComplete="current-password" rightAction={<PasswordToggle visible={showPassword} onToggle={() => setShowPassword(value => !value)} label="password" />} />
        <div className="auth-form-meta"><span>Use the password for your StudyMate account.</span><a href="/forgot-password" onClick={event => { event.preventDefault(); onNavigate('/forgot-password') }}>Forgot password?</a></div>
        <button className="button button-primary auth-submit" type="submit" disabled={busy}>{busy ? <><LoaderCircle className="spin" size={18} /> Signing in...</> : <>Sign In <ArrowRight size={17} /></>}</button>
        <p className="auth-switch">New to StudyMate? <a href="/signup" onClick={event => { event.preventDefault(); onNavigate('/signup') }}>Create an account</a></p>
      </form>
    </AuthLayout>
  )
}

export function SignupPage({ onNavigate }) {
  const { authError, clearAuthError } = useAuth()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [acceptedTerms, setAcceptedTerms] = useState(false)
  const [error, setError] = useState('')
  const [registeredEmail, setRegisteredEmail] = useState('')
  const [busy, setBusy] = useState(false)

  const strength = password.length === 0 ? 0 : password.length < 8 ? 1 : /[A-Za-z]/.test(password) && /\d/.test(password) ? 3 : 2
  const strengthLabels = ['', 'Weak', 'Fair', 'Strong']

  const submit = async event => {
    event.preventDefault()
    setError('')
    clearAuthError()
    if (!name.trim() || !email.trim() || !password || !confirmPassword) {
      setError('Complete each field to create your account.')
      return
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Enter a valid email address.')
      return
    }
    if (password.length < 8 || strength === 1) {
      setError('Choose a stronger password with at least 8 characters.')
      return
    }
    if (password !== confirmPassword) {
      setError('Your passwords do not match.')
      return
    }
    if (!acceptedTerms) {
      setError('Please agree to the Terms of Service and Privacy Policy to continue.')
      return
    }
    if (!isSupabaseConfigured || !supabase) {
      setError(authError || 'Authentication is not configured. Add the Supabase project URL and anon key to your environment.')
      return
    }
    setBusy(true)
    try {
      const { data, error: signUpError } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: { full_name: name.trim() },
          emailRedirectTo: `${window.location.origin}/home`,
        },
      })
      if (signUpError) {
        setError(getFriendlyAuthError(signUpError))
        return
      }
      if (data.user?.identities?.length === 0) {
        setError('An account with this email may already exist. Try signing in or resetting your password.')
        return
      }
      if (data.session) {
        onNavigate('/home')
      } else {
        setRegisteredEmail(email.trim())
      }
    } catch (signUpError) {
      setError(getFriendlyAuthError(signUpError))
    } finally {
      setBusy(false)
    }
  }

  if (registeredEmail) {
    return (
      <AuthLayout title="Check your inbox" description="One quick step before your first StudyMate session." onNavigate={onNavigate}>
        <div className="confirmation-panel">
          <span className="confirmation-icon"><Mail size={25} /></span>
          <h2>Confirm your email</h2>
          <p>We sent a confirmation link to <strong>{registeredEmail}</strong>. Open it to verify your email and finish creating your account.</p>
          <AuthNotice success>We’ll take you to your dashboard after your email is confirmed.</AuthNotice>
          <button className="button button-primary auth-submit" onClick={() => onNavigate('/login')}>Go to Sign In <ArrowRight size={17} /></button>
        </div>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout title="Create your account" description="Start building a learning routine that works for you." onNavigate={onNavigate}>
      <form className="auth-form" onSubmit={submit} noValidate>
        {(error || authError) && <AuthNotice>{error || authError}</AuthNotice>}
        <Field label="Full name" type="text" value={name} onChange={event => setName(event.target.value)} placeholder="Your name" autoComplete="name" />
        <Field label="Email address" type="email" value={email} onChange={event => setEmail(event.target.value)} placeholder="you@example.com" autoComplete="email" />
        <Field label="Password" type={showPassword ? 'text' : 'password'} value={password} onChange={event => setPassword(event.target.value)} placeholder="Create a strong password" autoComplete="new-password" rightAction={<PasswordToggle visible={showPassword} onToggle={() => setShowPassword(value => !value)} label="password" />} />
        <div className="password-strength" aria-live="polite">
          <div className="strength-bars">{[1, 2, 3].map(bar => <span className={strength >= bar ? `strength-${strength}` : ''} key={bar} />)}</div>
          <span>{strengthLabels[strength] || 'Use at least 8 characters'}</span>
        </div>
        <Field label="Confirm password" type={showConfirmPassword ? 'text' : 'password'} value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} placeholder="Enter your password again" autoComplete="new-password" rightAction={<PasswordToggle visible={showConfirmPassword} onToggle={() => setShowConfirmPassword(value => !value)} label="confirmation password" />} />
        <label className="terms-check">
          <input type="checkbox" checked={acceptedTerms} onChange={event => setAcceptedTerms(event.target.checked)} />
          <span>I agree to the <a href="/terms" target="_blank" rel="noreferrer">Terms of Service</a> and <a href="/privacy" target="_blank" rel="noreferrer">Privacy Policy</a>.</span>
        </label>
        <button className="button button-primary auth-submit" type="submit" disabled={busy}>{busy ? <><LoaderCircle className="spin" size={18} /> Creating account...</> : <>Create Account <ArrowRight size={17} /></>}</button>
        <p className="auth-switch">Already have an account? <a href="/login" onClick={event => { event.preventDefault(); onNavigate('/login') }}>Sign in</a></p>
      </form>
    </AuthLayout>
  )
}

export function ForgotPasswordPage({ onNavigate }) {
  const { authError, clearAuthError } = useAuth()
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)

  const submit = async event => {
    event.preventDefault()
    setError('')
    clearAuthError()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Enter a valid email address.')
      return
    }
    if (!isSupabaseConfigured || !supabase) {
      setError(authError || 'Authentication is not configured. Add the Supabase project URL and anon key to your environment.')
      return
    }
    setBusy(true)
    try {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: `${window.location.origin}/reset-password`,
      })
      if (resetError) {
        setError(getFriendlyAuthError(resetError))
        return
      }
      setSent(true)
    } catch (resetError) {
      setError(getFriendlyAuthError(resetError))
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthLayout title={sent ? 'Check your inbox' : 'Reset your password'} description={sent ? 'If an account exists for this address, a reset link is on its way.' : 'Enter the email address linked to your StudyMate account.'} onNavigate={onNavigate}>
      {sent ? (
        <div className="confirmation-panel">
          <span className="confirmation-icon"><Mail size={25} /></span>
          <h2>Password reset link sent</h2>
          <p>Check <strong>{email}</strong> for a secure link to choose a new password. You can close this page after receiving it.</p>
          <button className="button button-primary auth-submit" onClick={() => onNavigate('/login')}>Back to Sign In <ArrowRight size={17} /></button>
        </div>
      ) : (
        <form className="auth-form" onSubmit={submit} noValidate>
          {(error || authError) && <AuthNotice>{error || authError}</AuthNotice>}
          <Field label="Email address" type="email" value={email} onChange={event => setEmail(event.target.value)} placeholder="you@example.com" autoComplete="email" />
          <button className="button button-primary auth-submit" type="submit" disabled={busy}>{busy ? <><LoaderCircle className="spin" size={18} /> Sending link...</> : <>Send reset link <ArrowRight size={17} /></>}</button>
          <p className="auth-switch"><a href="/login" onClick={event => { event.preventDefault(); onNavigate('/login') }}>← Back to Sign In</a></p>
        </form>
      )}
    </AuthLayout>
  )
}

export function ResetPasswordPage({ onNavigate }) {
  const { session, loading } = useAuth()
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [updated, setUpdated] = useState(false)
  const [busy, setBusy] = useState(false)

  const submit = async event => {
    event.preventDefault()
    setError('')
    if (password.length < 8) {
      setError('Choose a password with at least 8 characters.')
      return
    }
    if (password !== confirmPassword) {
      setError('Your passwords do not match.')
      return
    }
    if (!supabase) {
      setError('Authentication is not configured. Add the Supabase project URL and anon key to your environment.')
      return
    }
    setBusy(true)
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password })
      if (updateError) {
        setError(getFriendlyAuthError(updateError))
        return
      }
      setUpdated(true)
    } catch (updateError) {
      setError(getFriendlyAuthError(updateError))
    } finally {
      setBusy(false)
    }
  }

  if (!loading && !session) {
    return (
      <AuthLayout title="Reset link expired" description="For your security, reset links can only be used once and may expire." onNavigate={onNavigate}>
        <div className="confirmation-panel">
          <AuthNotice>Open a fresh password reset link from your email to continue.</AuthNotice>
          <button className="button button-primary auth-submit" onClick={() => onNavigate('/forgot-password')}>Request a new link <ArrowRight size={17} /></button>
        </div>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout title={updated ? 'Password updated' : 'Choose a new password'} description={updated ? 'Your password has been changed securely.' : 'Create a new password for your StudyMate account.'} onNavigate={onNavigate}>
      {updated ? (
        <div className="confirmation-panel">
          <span className="confirmation-icon"><Check size={25} /></span>
          <h2>You’re all set</h2>
          <p>Your password has been updated. Sign in with your new password to continue.</p>
          <button className="button button-primary auth-submit" onClick={() => onNavigate('/home')}>Continue to StudyMate <ArrowRight size={17} /></button>
        </div>
      ) : (
        <form className="auth-form" onSubmit={submit} noValidate>
          {error && <AuthNotice>{error}</AuthNotice>}
          <Field label="New password" type={showPassword ? 'text' : 'password'} value={password} onChange={event => setPassword(event.target.value)} placeholder="At least 8 characters" autoComplete="new-password" rightAction={<PasswordToggle visible={showPassword} onToggle={() => setShowPassword(value => !value)} label="password" />} />
          <Field label="Confirm new password" type={showPassword ? 'text' : 'password'} value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} placeholder="Enter your password again" autoComplete="new-password" />
          <button className="button button-primary auth-submit" type="submit" disabled={busy}>{busy ? <><LoaderCircle className="spin" size={18} /> Updating password...</> : <>Update Password <ArrowRight size={17} /></>}</button>
        </form>
      )}
    </AuthLayout>
  )
}
