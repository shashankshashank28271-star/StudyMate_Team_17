import { useEffect, useMemo, useState } from 'react'
import { AuthContext } from './auth-context'
import { isSupabaseConfigured, supabase } from './supabase'

const configurationMessage = 'Supabase authentication is not configured. Check the VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY environment variables.'

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null)
  const [loading, setLoading] = useState(isSupabaseConfigured)
  const [authError, setAuthError] = useState(isSupabaseConfigured ? '' : configurationMessage)

  useEffect(() => {
    let active = true
    let receivedAuthEvent = false

    if (!isSupabaseConfigured || !supabase) return () => { active = false }

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      receivedAuthEvent = true
      if (!active) return
      setSession(nextSession)
      setAuthError('')
      setLoading(false)
    })

    supabase.auth.getSession()
      .then(({ data, error }) => {
        if (!active) return
        if (error) {
          setAuthError(error.message)
        } else if (!receivedAuthEvent) {
          setSession(data.session)
        }
        setLoading(false)
      })
      .catch(error => {
        if (!active) return
        setAuthError(error instanceof Error ? error.message : 'Unable to restore your session.')
        setLoading(false)
      })

    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [])

  const value = useMemo(() => ({
    session,
    user: session?.user ?? null,
    loading,
    authError,
    clearAuthError: () => setAuthError(''),
    signOut: async () => {
      if (!supabase) throw new Error(configurationMessage)
      const { error } = await supabase.auth.signOut()
      if (error) throw error
    },
  }), [session, loading, authError])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
