import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './supabaseClient'

interface AuthContextValue {
  session: Session | null
  loading: boolean
}

const AuthContext = createContext<AuthContextValue>({ session: null, loading: true })

export function AuthProvider({ children }: { children: ReactNode }) {
  const client=useQueryClient()
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true, received = false
    let actor: string | null | undefined
    function apply(next: Session | null) {
      if (!alive) return
      const id = next?.user.id ?? null
      if (actor !== undefined && actor !== id) client.clear()
      actor = id
      setSession(next)
      setLoading(false)
    }
    const { data: listener } = supabase.auth.onAuthStateChange((_event, next) => {
      received = true
      apply(next)
    })
    void supabase.auth.getSession().then(({ data }) => { if (!received) apply(data.session) })
    return () => { alive = false; listener.subscription.unsubscribe() }
  }, [client])

  return <AuthContext.Provider value={{ session, loading }}>{children}</AuthContext.Provider>
}

export function useAuth() {
  return useContext(AuthContext)
}
