import { useEffect, useState } from 'react'
import {
  ArrowDown, ArrowRight, BookOpen, Check, ChevronRight, Eye, EyeOff,
  FileText, Layers, LoaderCircle, LockKeyhole, Mail, Menu, Sparkles,
  Moon, Sun, Target, TrendingUp, Upload, UserRound, X
} from 'lucide-react'
import { isSupabaseConfigured, supabase } from '../auth/supabase'
import { useAuth } from '../auth/useAuth'
import StudyBuddyMascot from '../components/StudyBuddyMascot'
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

export function LandingPage({ onNavigate, theme, onToggleTheme }) {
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
            <button className="public-theme-toggle" onClick={onToggleTheme} aria-label="Toggle theme">{theme === 'light' ? <Moon size={18} /> : <Sun size={18} />}</button>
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
            <StudyBuddyMascot mood="encouraging" />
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
  if (message.includes('too many requests') || message.includes('rate limit')) return 'There have been too many attempts. Please wait a moment and try again.'
  if (message.includes('already registered') || message.includes('already been registered') || message.includes('user already exists')) return 'An account with this email already exists. Try signing in instead.'
  if (message.includes('password should be') || message.includes('password is too weak') || message.includes('weak password')) return 'Choose a stronger password with at least 8 characters.'
  if (message.includes('fetch') || message.includes('network') || message.includes('failed to send')) return 'We could not reach the authentication service. Check your connection and try again.'
  return error?.message || 'Something went wrong. Please try again.'
}

function getPasswordRecoveryError(error) {
  const message = (error?.message ?? '').toLowerCase()
  if (message.includes('too many requests') || message.includes('rate limit') || message.includes('security purposes')) {
    return 'Too many reset requests were made recently. Please wait a moment before trying again.'
  }
  if (message.includes('fetch') || message.includes('network') || message.includes('failed to send')) {
    return 'We could not reach the authentication service. Check your connection and try again.'
  }
  return 'We couldn’t process your reset request right now. Please try again shortly.'
}

function getPasswordUpdateError(error) {
  const message = (error?.message ?? '').toLowerCase()
  if (message.includes('too many requests') || message.includes('rate limit')) {
    return { message: 'There have been too many attempts. Please wait a moment and try again.', needsFreshLink: false }
  }
  if (message.includes('password should be') || message.includes('password is too weak') || message.includes('weak password')) {
    return { message: 'Choose a stronger password that meets the password requirements.', needsFreshLink: false }
  }
  if (message.includes('fetch') || message.includes('network') || message.includes('failed to send')) {
    return { message: 'We could not reach the authentication service. Check your connection and try again.', needsFreshLink: false }
  }
  if (message.includes('expired') || message.includes('invalid jwt') || message.includes('invalid token') || message.includes('session missing') || message.includes('refresh token')) {
    return { message: 'This reset link has expired or is no longer valid. Request a fresh reset link to continue.', needsFreshLink: true }
  }
  return { message: 'We could not update your password. Please try again or request a fresh reset link.', needsFreshLink: false }
}

function AuthLayout({
  title,
  description,
  children,
  onNavigate,
  theme,
  onToggleTheme,
  variant = '',
  sideTitle = <>Small steps.<br />Brighter futures.</>,
  sideDescription = 'Build confidence in what you’re learning and find a rhythm that feels right for you.',
}) {
  return (
    <main className={`auth-page ${variant ? `auth-${variant}` : ''}`}>
      <div className="auth-side">
        <a className="public-brand" href="/" onClick={event => { event.preventDefault(); onNavigate('/') }}>
          <span className="public-brand-mark"><BookOpen size={20} /></span>
          <span>Study<span>Mate</span></span>
        </a>
        <div className="auth-side-copy">
          <span className="eyebrow"><Sparkles size={14} /> YOUR LEARNING, IN GOOD COMPANY</span>
          <h2>{sideTitle}</h2>
          <p>{sideDescription}</p>
        </div>
        <div className="auth-mascot"><span /><StudyBuddyMascot mood="welcome" /></div>
        <div className="auth-side-footer">StudyMate — your personal learning companion</div>
      </div>
      <div className="auth-main">
        <button className="public-theme-toggle auth-theme-toggle" onClick={onToggleTheme} aria-label="Toggle theme">{theme === 'light' ? <Moon size={18} /> : <Sun size={18} />}</button>
        <div className="auth-card">
          <a className="auth-back-link" href="/" onClick={event => { event.preventDefault(); onNavigate('/') }}>← Back to home</a>
          <header className="auth-heading"><h1>{title}</h1><p>{description}</p></header>
          {children}
        </div>
      </div>
    </main>
  )
}

function Field({ label, type, value, onChange, placeholder, autoComplete, rightAction, error, onBlur, ...props }) {
  const inputId = props.id ?? `auth-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`
  const errorId = `${inputId}-error`
  return (
    <div className="auth-field">
      <label htmlFor={inputId}>{label}</label>
      <span className={`auth-input-wrap ${error ? 'invalid' : ''}`}>
        {type === 'email' ? <Mail size={17} /> : type === 'text' ? <UserRound size={17} /> : <LockKeyhole size={17} />}
        <input id={inputId} type={type} value={value} onChange={onChange} onBlur={onBlur} placeholder={placeholder} autoComplete={autoComplete} aria-invalid={Boolean(error)} aria-describedby={error ? errorId : undefined} {...props} />
        {rightAction}
      </span>
      {error && <span className="field-error" id={errorId}>{error}</span>}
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

export function LoginPage({ onNavigate, theme, onToggleTheme }) {
  const { authError, clearAuthError, adoptSession } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [fieldErrors, setFieldErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const googleAuthConfigured = import.meta.env.VITE_SUPABASE_GOOGLE_ENABLED === 'true'

  const validateField = (field, value) => {
    if (field === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())) return 'Enter a valid email address.'
    if (field === 'password' && !value) return 'Enter your password.'
    return ''
  }

  const updateLoginField = (field, value) => {
    if (field === 'email') setEmail(value)
    if (field === 'password') setPassword(value)
    setError('')
    setFieldErrors(current => ({ ...current, [field]: validateField(field, value) }))
  }

  const submit = async event => {
    event.preventDefault()
    if (busy) return
    setError('')
    clearAuthError()
    const errors = {
      email: validateField('email', email),
      password: validateField('password', password),
    }
    setFieldErrors(errors)
    if (Object.values(errors).some(Boolean)) {
      setError('Please review the highlighted fields.')
      return
    }
    if (!isSupabaseConfigured || !supabase) {
      setError(authError || 'Authentication is not configured. Add the Supabase project URL and anon key to your environment.')
      return
    }
    setBusy(true)
    try {
      const { data, error: signInError } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
      if (signInError) {
        setError(getFriendlyAuthError(signInError))
        return
      }
      if (!data.session) {
        setError('Sign-in did not return an active session. Please try again.')
        return
      }
      adoptSession(data.session)
      const returnTo = window.history.state?.returnTo
      onNavigate(returnTo?.startsWith('/') && !returnTo.startsWith('//') ? returnTo : '/home')
    } catch (signInError) {
      setError(getFriendlyAuthError(signInError))
    } finally {
      setBusy(false)
    }
  }

  const signInWithGoogle = async () => {
    if (!googleAuthConfigured || !supabase || busy) return
    setError('')
    clearAuthError()
    setBusy(true)
    try {
      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: `${window.location.origin}/home` },
      })
      if (oauthError) setError(getFriendlyAuthError(oauthError))
    } catch (oauthError) {
      setError(getFriendlyAuthError(oauthError))
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthLayout
      title="Welcome back"
      description="Sign in to continue your learning journey."
      onNavigate={onNavigate}
      theme={theme}
      onToggleTheme={onToggleTheme}
      variant="login"
      sideTitle={<>Good to see<br />you again.</>}
      sideDescription="Pick up where you left off. Your learning plans, notes and progress are ready when you are."
    >
      <form className="auth-form login-form" onSubmit={submit} noValidate>
        {(error || authError) && <AuthNotice>{error || authError}</AuthNotice>}
        <Field
          label="Email address"
          type="email"
          value={email}
          onChange={event => updateLoginField('email', event.target.value)}
          onBlur={() => setFieldErrors(current => ({ ...current, email: validateField('email', email) }))}
          error={fieldErrors.email}
          placeholder="you@example.com"
          autoComplete="email"
        />
        <Field
          label="Password"
          type={showPassword ? 'text' : 'password'}
          value={password}
          onChange={event => updateLoginField('password', event.target.value)}
          onBlur={() => setFieldErrors(current => ({ ...current, password: validateField('password', password) }))}
          error={fieldErrors.password}
          placeholder="Enter your password"
          autoComplete="current-password"
          rightAction={<PasswordToggle visible={showPassword} onToggle={() => setShowPassword(value => !value)} label="password" />}
        />
        <div className="auth-form-meta login-meta">
          <span>Your session stays securely saved on this device.</span>
          <a href="/forgot-password" onClick={event => { event.preventDefault(); onNavigate('/forgot-password') }}>Forgot Password?</a>
        </div>
        <button className="button button-primary auth-submit" type="submit" disabled={busy}>
          {busy ? <><LoaderCircle className="spin" size={18} /> Signing in...</> : <>Sign In <ArrowRight size={17} /></>}
        </button>
        {googleAuthConfigured && (
          <>
            <div className="auth-divider"><span>OR</span></div>
            <button className="button button-outline auth-submit google-signin" type="button" onClick={signInWithGoogle} disabled={busy}>
              <GoogleMark /> Continue with Google
            </button>
          </>
        )}
        {!googleAuthConfigured && <div className="auth-divider"><span>OR</span></div>}
        <p className="auth-switch">Don’t have an account? <a href="/signup" onClick={event => { event.preventDefault(); onNavigate('/signup') }}>Create Account</a></p>
      </form>
    </AuthLayout>
  )
}

function GoogleMark() {
  return <svg className="google-mark" viewBox="0 0 48 48" aria-hidden="true">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5Z" transform="translate(0 6)" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94a11.05 11.05 0 0 1-4.8 7.24l7.74 6c4.52-4.18 7.1-10.34 7.1-17.71Z" />
    <path fill="#FBBC05" d="M10.53 28.59a14.39 14.39 0 0 1 0-9.18l-7.98-6.19a23.95 23.95 0 0 0 0 21.56l7.98-6.19Z" transform="translate(0 1)" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.91-5.8l-7.74-6c-2.15 1.45-4.91 2.3-8.17 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48Z" transform="translate(0 -5)" />
  </svg>
}

export function SignupPage({ onNavigate, theme, onToggleTheme }) {
  const { authError, clearAuthError, adoptSession } = useAuth()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [acceptedTerms, setAcceptedTerms] = useState(false)
  const [error, setError] = useState('')
  const [fieldErrors, setFieldErrors] = useState({})
  const [registeredEmail, setRegisteredEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [resendBusy, setResendBusy] = useState(false)
  const [resendError, setResendError] = useState('')
  const [resendMessage, setResendMessage] = useState('')

  const hasLettersAndNumbers = /[A-Za-z]/.test(password) && /\d/.test(password)
  const strength = password.length === 0 ? 0 : password.length < 8 || !hasLettersAndNumbers ? 1 : /[^A-Za-z0-9]/.test(password) || (/[a-z]/.test(password) && /[A-Z]/.test(password)) ? 3 : 2
  const strengthLabels = ['', 'Weak', 'Fair', 'Strong']

  const validateField = (field, value, currentPassword = password) => {
    if (field === 'name' && !value.trim()) return 'Enter your full name.'
    if (field === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())) return 'Enter a valid email address.'
    if (field === 'password' && value.length < 8) return 'Use at least 8 characters.'
    if (field === 'password' && !(/[A-Za-z]/.test(value) && /\d/.test(value))) return 'Include both letters and numbers.'
    if (field === 'confirmPassword' && value !== currentPassword) return 'Your passwords do not match.'
    if (field === 'terms' && !value) return 'You must agree before creating an account.'
    return ''
  }

  const updateField = (field, value) => {
    if (field === 'name') setName(value)
    if (field === 'email') setEmail(value)
    if (field === 'password') setPassword(value)
    if (field === 'confirmPassword') setConfirmPassword(value)
    if (field === 'terms') setAcceptedTerms(value)
    setError('')
    setFieldErrors(current => {
      const next = { ...current, [field]: validateField(field, value) }
      if (field === 'password' && confirmPassword) {
        next.confirmPassword = validateField('confirmPassword', confirmPassword, value)
      }
      return next
    })
  }

  const submit = async event => {
    event.preventDefault()
    if (busy) return
    setError('')
    clearAuthError()
    const errors = {
      name: validateField('name', name),
      email: validateField('email', email),
      password: validateField('password', password),
      confirmPassword: validateField('confirmPassword', confirmPassword),
      terms: validateField('terms', acceptedTerms),
    }
    setFieldErrors(errors)
    if (Object.values(errors).some(Boolean)) {
      setError('Please review the highlighted fields.')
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
        adoptSession(data.session)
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

  const resendVerification = async () => {
    if (resendBusy || !registeredEmail) return
    setResendError('')
    setResendMessage('')
    if (!isSupabaseConfigured || !supabase) {
      setResendError(authError || 'Authentication is not configured. Add the Supabase project URL and anon key to your environment.')
      return
    }
    setResendBusy(true)
    try {
      const { error: resendErrorResponse } = await supabase.auth.resend({
        type: 'signup',
        email: registeredEmail,
        options: { emailRedirectTo: `${window.location.origin}/home` },
      })
      if (resendErrorResponse) throw resendErrorResponse
      setResendMessage('Another confirmation email has been sent. Check your inbox.')
    } catch (resendFailure) {
      setResendError(getFriendlyAuthError(resendFailure))
    } finally {
      setResendBusy(false)
    }
  }

  if (registeredEmail) {
    return (
      <AuthLayout
        title="Check your inbox"
        description="One quick step before your first StudyMate session."
        onNavigate={onNavigate}
        theme={theme}
        onToggleTheme={onToggleTheme}
        variant="signup"
        sideTitle="Your smarter way to learn starts here."
        sideDescription="StudyMate keeps your notes, AI help, practice and progress in one thoughtful space—so every study session moves you forward."
      >
        <div className="confirmation-panel">
          <span className="confirmation-icon"><Mail size={25} /></span>
          <h2>Confirm your email</h2>
          <p>We sent a confirmation link to <strong>{registeredEmail}</strong>. Open it to verify your email and finish creating your account.</p>
          <AuthNotice success>We’ll take you to your dashboard after your email is confirmed.</AuthNotice>
          {resendError && <AuthNotice>{resendError}</AuthNotice>}
          {resendMessage && <AuthNotice success>{resendMessage}</AuthNotice>}
          <button className="button button-outline auth-submit resend-button" onClick={resendVerification} disabled={resendBusy}>
            {resendBusy ? <><LoaderCircle className="spin" size={17} /> Resending...</> : 'Resend confirmation email'}
          </button>
          <button className="button button-primary auth-submit" onClick={() => onNavigate('/login')}>Go to Sign In <ArrowRight size={17} /></button>
        </div>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout
      title="Create your account"
      description="Join StudyMate and make every study session count."
      onNavigate={onNavigate}
      theme={theme}
      onToggleTheme={onToggleTheme}
      variant="signup"
      sideTitle="Your smarter way to learn starts here."
      sideDescription="StudyMate keeps your notes, AI help, practice and progress in one thoughtful space—so every study session moves you forward."
    >
      <form className="auth-form" onSubmit={submit} noValidate>
        {(error || authError) && <AuthNotice>{error || authError}</AuthNotice>}
        <Field label="Full name" type="text" value={name} onChange={event => updateField('name', event.target.value)} error={fieldErrors.name} placeholder="Your name" autoComplete="name" />
        <Field label="Email address" type="email" value={email} onChange={event => updateField('email', event.target.value)} error={fieldErrors.email} placeholder="you@example.com" autoComplete="email" />
        <Field label="Password" type={showPassword ? 'text' : 'password'} value={password} onChange={event => updateField('password', event.target.value)} error={fieldErrors.password} placeholder="Create a strong password" autoComplete="new-password" rightAction={<PasswordToggle visible={showPassword} onToggle={() => setShowPassword(value => !value)} label="password" />} />
        <div className="password-strength" aria-live="polite">
          <div className="strength-bars">{[1, 2, 3].map(bar => <span className={strength >= bar ? `strength-${strength}` : ''} key={bar} />)}</div>
          <span>{strengthLabels[strength] || 'Use at least 8 characters'}</span>
        </div>
        <Field label="Confirm password" type={showConfirmPassword ? 'text' : 'password'} value={confirmPassword} onChange={event => updateField('confirmPassword', event.target.value)} error={fieldErrors.confirmPassword} placeholder="Enter your password again" autoComplete="new-password" rightAction={<PasswordToggle visible={showConfirmPassword} onToggle={() => setShowConfirmPassword(value => !value)} label="confirmation password" />} />
        <label className="terms-check">
          <input type="checkbox" checked={acceptedTerms} onChange={event => updateField('terms', event.target.checked)} aria-invalid={Boolean(fieldErrors.terms)} />
          <span>I agree to the <a href="/terms" target="_blank" rel="noreferrer">Terms of Service</a> and <a href="/privacy" target="_blank" rel="noreferrer">Privacy Policy</a>.</span>
        </label>
        {fieldErrors.terms && <span className="field-error terms-error">{fieldErrors.terms}</span>}
        <button className="button button-primary auth-submit" type="submit" disabled={busy}>{busy ? <><LoaderCircle className="spin" size={18} /> Creating account...</> : <>Create Account <ArrowRight size={17} /></>}</button>
        <p className="auth-switch">Already have an account? <a href="/login" onClick={event => { event.preventDefault(); onNavigate('/login') }}>Sign In</a>.</p>
      </form>
    </AuthLayout>
  )
}

export function ForgotPasswordPage({ onNavigate, theme, onToggleTheme }) {
  const { authError, clearAuthError } = useAuth()
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [fieldError, setFieldError] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [cooldown, setCooldown] = useState(0)

  useEffect(() => {
    if (cooldown <= 0) return undefined
    const timer = window.setTimeout(() => setCooldown(current => Math.max(0, current - 1)), 1000)
    return () => window.clearTimeout(timer)
  }, [cooldown])

  const requestResetLink = async () => {
    if (busy || cooldown > 0) return
    setError('')
    clearAuthError()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setFieldError('Enter a valid email address.')
      return false
    }
    setFieldError('')
    if (!isSupabaseConfigured || !supabase) {
      setError(authError || 'Authentication is not configured. Add the Supabase project URL and anon key to your environment.')
      return false
    }
    setBusy(true)
    try {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: `${window.location.origin}/reset-password`,
      })
      if (resetError) {
        setError(getPasswordRecoveryError(resetError))
        return false
      }
      setSent(true)
      setCooldown(60)
      return true
    } catch (resetError) {
      setError(getPasswordRecoveryError(resetError))
      return false
    } finally {
      setBusy(false)
    }
  }

  const submit = async event => {
    event.preventDefault()
    if (busy) return
    await requestResetLink()
  }

  const resend = async () => {
    if (busy || cooldown > 0) return
    await requestResetLink()
  }

  return (
    <AuthLayout
      title={sent ? 'Check your email' : 'Forgot your password?'}
      description={sent ? 'We’ve received your password reset request.' : 'Enter the email address associated with your account and we’ll send password reset instructions.'}
      onNavigate={onNavigate}
      theme={theme}
      onToggleTheme={onToggleTheme}
      variant="forgot"
      sideTitle={<>A fresh start<br />is one step away.</>}
      sideDescription="Get back to your learning journey with a secure password reset link sent to your inbox."
    >
      {sent ? (
        <div className="confirmation-panel">
          <span className="confirmation-icon"><Mail size={25} /></span>
          <h2>Check your email</h2>
          <p>We&apos;ve received your password reset request. If an account exists for this email address, you&apos;ll receive instructions to reset your password.</p>
          <div className="reset-email"><Mail size={16} /><strong>{email.trim()}</strong></div>
          {error && <AuthNotice>{error}</AuthNotice>}
          <button className="button button-outline auth-submit resend-button" type="button" onClick={resend} disabled={busy || cooldown > 0}>
            {busy ? <><LoaderCircle className="spin" size={17} /> Sending...</> : cooldown > 0 ? `Resend reset link in ${cooldown}s` : 'Resend reset link'}
          </button>
          <button className="button button-primary auth-submit" onClick={() => onNavigate('/login')}>Back to Sign In <ArrowRight size={17} /></button>
        </div>
      ) : (
        <form className="auth-form forgot-form" onSubmit={submit} noValidate>
          {(error || authError) && <AuthNotice>{error || authError}</AuthNotice>}
          <Field
            label="Email address"
            type="email"
            value={email}
            onChange={event => {
              setEmail(event.target.value)
              setFieldError('')
              setError('')
            }}
            onBlur={() => {
              if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) setFieldError('Enter a valid email address.')
            }}
            error={fieldError}
            placeholder="you@example.com"
            autoComplete="email"
          />
          <button className="button button-primary auth-submit" type="submit" disabled={busy}>{busy ? <><LoaderCircle className="spin" size={18} /> Sending reset link...</> : <>Send Reset Link <ArrowRight size={17} /></>}</button>
          <p className="auth-switch"><a href="/login" onClick={event => { event.preventDefault(); onNavigate('/login') }}>← Back to Sign In</a></p>
        </form>
      )}
    </AuthLayout>
  )
}

export function ResetPasswordPage({ onNavigate, theme, onToggleTheme }) {
  const { session, recoverySession, loading, clearRecoverySession } = useAuth()
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [error, setError] = useState('')
  const [needsFreshLink, setNeedsFreshLink] = useState(false)
  const [fieldErrors, setFieldErrors] = useState({})
  const [updated, setUpdated] = useState(false)
  const [busy, setBusy] = useState(false)

  const passwordIsStrong = value => value.length >= 8 && /[A-Za-z]/.test(value) && /\d/.test(value)
  const passwordStrength = password.length === 0 ? 0 : password.length < 8 || !(/[A-Za-z]/.test(password) && /\d/.test(password)) ? 1 : /[^A-Za-z0-9]/.test(password) || (/[a-z]/.test(password) && /[A-Z]/.test(password)) ? 3 : 2
  const strengthLabels = ['', 'Weak', 'Fair', 'Strong']

  const updatePassword = value => {
    setPassword(value)
    setError('')
    setNeedsFreshLink(false)
    setFieldErrors(current => ({
      ...current,
      password: value && value.length < 8
        ? 'Use at least 8 characters.'
        : value && !(/[A-Za-z]/.test(value) && /\d/.test(value))
          ? 'Include both letters and numbers.'
          : '',
      confirmPassword: confirmPassword && value !== confirmPassword ? 'Your passwords do not match.' : '',
    }))
  }

  const updateConfirmation = value => {
    setConfirmPassword(value)
    setError('')
    setNeedsFreshLink(false)
    setFieldErrors(current => ({
      ...current,
      confirmPassword: value && value !== password ? 'Your passwords do not match.' : '',
    }))
  }

  const submit = async event => {
    event.preventDefault()
    if (busy) return
    setError('')
    setNeedsFreshLink(false)
    const errors = {
      password: !passwordIsStrong(password)
        ? password.length < 8 ? 'Use at least 8 characters.' : 'Include both letters and numbers.'
        : '',
      confirmPassword: password !== confirmPassword ? 'Your passwords do not match.' : '',
    }
    setFieldErrors(errors)
    if (Object.values(errors).some(Boolean)) {
      setError('Please review the highlighted fields.')
      return
    }
    if (!session || !recoverySession) {
      setError('This reset link is invalid or has expired. Request a fresh reset link to continue.')
      return
    }
    if (!isSupabaseConfigured || !supabase) {
      setError('Authentication is not configured. Add the Supabase project URL and anon key to your environment.')
      return
    }
    setBusy(true)
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password })
      if (updateError) {
        const updateFailure = getPasswordUpdateError(updateError)
        setError(updateFailure.message)
        setNeedsFreshLink(updateFailure.needsFreshLink)
        return
      }
      clearRecoverySession()
      setUpdated(true)
    } catch (updateError) {
      const updateFailure = getPasswordUpdateError(updateError)
      setError(updateFailure.message)
      setNeedsFreshLink(updateFailure.needsFreshLink)
    } finally {
      setBusy(false)
    }
  }

  const returnToSignIn = async () => {
    if (busy) return
    setError('')
    setBusy(true)
    try {
      const { error: signOutError } = await supabase.auth.signOut({ scope: 'local' })
      if (signOutError) {
        setError('Your password was updated, but this recovery session could not be closed. Please try again.')
        return
      }
      clearRecoverySession()
      onNavigate('/login')
    } catch {
      setError('Your password was updated, but this recovery session could not be closed. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  if (!updated && !loading && (!session || !recoverySession)) {
    return (
        <AuthLayout
          title="Reset link unavailable"
          description="Password reset links are single-use and expire for your security."
          onNavigate={onNavigate}
          theme={theme}
          onToggleTheme={onToggleTheme}
          variant="reset"
          sideTitle={<>Your learning<br />journey continues.</>}
          sideDescription="Choose a new password from a valid reset link to securely get back to StudyMate."
        >
          <div className="confirmation-panel reset-invalid-panel">
            <span className="confirmation-icon"><LockKeyhole size={24} /></span>
            <h2>This reset link is invalid or has expired</h2>
            <p>Request a fresh password reset link, then open it in this browser to choose a new password.</p>
            <button className="button button-primary auth-submit" onClick={() => onNavigate('/forgot-password')}>Request a new reset link <ArrowRight size={17} /></button>
            <p className="auth-switch"><a href="/login" onClick={event => { event.preventDefault(); onNavigate('/login') }}>Back to Sign In</a></p>
          </div>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout
      title={updated ? 'Password Updated Successfully!' : 'Create a New Password'}
      description={updated ? 'Your password has been changed securely.' : 'Your reset link is verified. Choose a new password for your StudyMate account.'}
      onNavigate={onNavigate}
      theme={theme}
      onToggleTheme={onToggleTheme}
      variant="reset"
      sideTitle={<>Your learning<br />journey continues.</>}
      sideDescription="A secure new password is the last step before you return to your StudyMate learning space."
    >
      {updated ? (
        <div className="confirmation-panel reset-success-panel">
          <span className="confirmation-icon"><Check size={25} /></span>
          <h2>Password Updated Successfully!</h2>
          <p>Your StudyMate password has been changed. You can now sign in using your new password.</p>
          {error && <AuthNotice>{error}</AuthNotice>}
          <button className="button button-primary auth-submit" onClick={returnToSignIn} disabled={busy}>
            {busy ? <><LoaderCircle className="spin" size={18} /> Closing recovery session...</> : <>Go to Sign In <ArrowRight size={17} /></>}
          </button>
        </div>
      ) : (
        <form className="auth-form reset-form" onSubmit={submit} noValidate>
          {error && <AuthNotice>{error}</AuthNotice>}
          {needsFreshLink && <p className="auth-switch"><a href="/forgot-password" onClick={event => { event.preventDefault(); onNavigate('/forgot-password') }}>Request a fresh reset link</a></p>}
          <Field
            label="New password"
            type={showPassword ? 'text' : 'password'}
            value={password}
            onChange={event => updatePassword(event.target.value)}
            error={fieldErrors.password}
            placeholder="At least 8 characters"
            autoComplete="new-password"
            rightAction={<PasswordToggle visible={showPassword} onToggle={() => setShowPassword(value => !value)} label="password" />}
          />
          <div className="password-strength reset-strength" aria-live="polite">
            <div className="strength-bars">{[1, 2, 3].map(bar => <span className={passwordStrength >= bar ? `strength-${passwordStrength}` : ''} key={bar} />)}</div>
            <span>{strengthLabels[passwordStrength] || 'Use 8+ characters, letters and numbers'}</span>
          </div>
          <Field
            label="Confirm new password"
            type={showConfirmPassword ? 'text' : 'password'}
            value={confirmPassword}
            onChange={event => updateConfirmation(event.target.value)}
            error={fieldErrors.confirmPassword}
            placeholder="Enter your new password again"
            autoComplete="new-password"
            rightAction={<PasswordToggle visible={showConfirmPassword} onToggle={() => setShowConfirmPassword(value => !value)} label="confirmation password" />}
          />
          <button className="button button-primary auth-submit" type="submit" disabled={busy}>{busy ? <><LoaderCircle className="spin" size={18} /> Updating password...</> : <>Update Password <ArrowRight size={17} /></>}</button>
          <p className="auth-switch"><a href="/login" onClick={event => { event.preventDefault(); onNavigate('/login') }}>Back to Sign In</a></p>
        </form>
      )}
    </AuthLayout>
  )
}
