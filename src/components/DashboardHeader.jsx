import { useMemo, useState } from 'react'
import { Bell, ChevronDown, LogOut, Search, Settings, UserRound, X } from 'lucide-react'

function displayName(user) {
  return user?.user_metadata?.display_name?.trim()
    || user?.user_metadata?.full_name?.trim()
    || user?.user_metadata?.name?.trim()
    || user?.email?.split('@')[0]
    || 'StudyMate student'
}

export default function DashboardHeader({ user, avatarUrl = '', navItems, onNavigate, onSignOut, onOpenNavigation, navigationOpen }) {
  const [query, setQuery] = useState('')
  const [openPanel, setOpenPanel] = useState('')
  const name = displayName(user)
  const initials = name.split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase()
  const matches = useMemo(() => {
    const searchTerm = query.trim().toLowerCase()
    if (!searchTerm) return []
    return navItems.filter(item => `${item.label} ${item.description}`.toLowerCase().includes(searchTerm)).slice(0, 6)
  }, [navItems, query])
  const showResults = query.trim().length > 0 && openPanel === 'search'

  const navigate = path => {
    setQuery('')
    setOpenPanel('')
    onNavigate(path)
  }

  const handleSearchKeyDown = event => {
    if (event.key === 'Escape') {
      setOpenPanel('')
      setQuery('')
    } else if (event.key === 'Enter' && matches[0]) {
      event.preventDefault()
      navigate(matches[0].path)
    }
  }

  return (
    <header
      className="topbar dashboard-topbar"
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpenPanel('')
      }}
      onKeyDown={event => {
        if (event.key === 'Escape') setOpenPanel('')
      }}
    >
      <button
        className="menu-button"
        onClick={onOpenNavigation}
        aria-label="Open navigation"
        aria-expanded={navigationOpen}
      >
        <span aria-hidden="true">☰</span>
      </button>
      <div className="dashboard-search">
        <Search size={18} aria-hidden="true" />
        <input
          aria-label="Search StudyMate pages"
          aria-expanded={showResults}
          aria-controls="dashboard-search-results"
          value={query}
          onFocus={() => setOpenPanel('search')}
          onChange={event => { setQuery(event.target.value); setOpenPanel('search') }}
          onKeyDown={handleSearchKeyDown}
          placeholder="Search StudyMate pages..."
        />
        {query && <button className="search-clear" type="button" onClick={() => setQuery('')} aria-label="Clear search"><X size={15} /></button>}
        {showResults && (
          <div className="dashboard-search-results" id="dashboard-search-results" role="region" aria-label="Matching pages">
            {matches.length ? matches.map(item => (
              <button type="button" key={item.path} onClick={() => navigate(item.path)}>
                <span>{item.label}</span><small>{item.description}</small>
              </button>
            )) : <p>No StudyMate pages match “{query.trim()}”.</p>}
          </div>
        )}
      </div>

      <div className="dashboard-header-actions">
        <div className="header-menu-wrap">
          <button
            className="header-action-button"
            type="button"
            aria-label="Notifications"
            aria-expanded={openPanel === 'notifications'}
            onClick={() => setOpenPanel(current => current === 'notifications' ? '' : 'notifications')}
          >
            <Bell size={19} />
          </button>
          {openPanel === 'notifications' && (
            <section className="header-dropdown notification-dropdown" aria-label="Notifications">
              <strong>Notifications</strong>
              <p>No notifications right now.</p>
              <small>Study reminders and updates will appear here when a notification source is available.</small>
            </section>
          )}
        </div>
        <div className="header-menu-wrap">
          <button
            className="header-profile-button"
            type="button"
            aria-label="Open profile menu"
            aria-expanded={openPanel === 'profile'}
            onClick={() => setOpenPanel(current => current === 'profile' ? '' : 'profile')}
          >
            <span className="profile-initials">{avatarUrl ? <img src={avatarUrl} alt="" /> : initials || <UserRound size={17} />}</span>
            <span className="header-profile-name">{name}</span>
            <ChevronDown size={15} />
          </button>
          {openPanel === 'profile' && (
            <section className="header-dropdown profile-dropdown" aria-label="Profile menu">
              <div className="profile-dropdown-summary">
                <span className="profile-initials">{avatarUrl ? <img src={avatarUrl} alt="" /> : initials || <UserRound size={17} />}</span>
                <div><strong>{name}</strong><small>{user?.email || 'Signed-in StudyMate account'}</small></div>
              </div>
              <button type="button" onClick={() => navigate('/settings')}><Settings size={16} /> Settings</button>
              <button type="button" onClick={() => { setOpenPanel(''); onSignOut() }}><LogOut size={16} /> Sign out</button>
            </section>
          )}
        </div>
      </div>
    </header>
  )
}
