import { supabase } from './supabaseClient'

export async function collaboration<T>(action: 'overview'|'discussion'|'link'|'preview'|'accept'|'command', args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc('collaboration', { p_action: action, p_args: args })
  if (error) throw new Error(error.message)
  return data as T
}

const key = 'semternity.invitation.continue.v1'
const period = 7 * 24 * 60 * 60 * 1000
const valid = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.[a-f0-9]{64}$/.test(value)

export function inviteFromHash(hash: string) {
  const value = new URLSearchParams(hash.slice(1)).get('invite')
  return valid(value) ? value : null
}

// Подтверждение почты часто открывается в новой вкладке. Сохраняем только приглашение, по которому начат вход.
export function rememberInvitation(code: string) {
  if (!valid(code)) return
  const record=JSON.stringify({code, until: Date.now()+period})
  try { sessionStorage.setItem(key, record) } catch { /* Хранилище может быть отключено. */ }
  try { localStorage.setItem(key, record) } catch { /* Приглашение останется в этой вкладке. */ }
}

export function pendingInvitation() {
  for (const storageName of ['sessionStorage','localStorage'] as const) {
    try {
      const storage=window[storageName]
      const entry=JSON.parse(storage.getItem(key) ?? 'null')
      if (valid(entry?.code) && entry.until > Date.now()) return entry.code as string
      if (entry) storage.removeItem(key)
    } catch { /* Пользователь может снова открыть исходную ссылку. */ }
  }
  return null
}

export function forgetInvitation(code: string) {
  for (const name of ['sessionStorage','localStorage'] as const) {
    try {
      const storage=window[name]
      if (JSON.parse(storage.getItem(key) ?? 'null')?.code===code) storage.removeItem(key)
    } catch { /* Хранилище недоступно. */ }
  }
}
