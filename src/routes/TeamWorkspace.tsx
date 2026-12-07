import {Navigate, useSearchParams} from 'react-router-dom'
import {accountDestination} from '../lib/accountSharing'
import './team.css'

// Ранее сохранённые ссылки открывают те же объекты в задачах и профиле.
export function TeamWorkspace() {
  const [params] = useSearchParams()
  for (const [key, scope] of [['shareTask', 'task'], ['shareNode', 'node'], ['shareItem', 'sharedItem']] as const) {
    const id = params.get(key)
    if (!id) continue
    const to = accountDestination(new URLSearchParams({[scope]: id}))!
    const dialog = new URLSearchParams({invite: '1', [key]: id})
    return <Navigate replace to={to + (to.includes('?') ? '&' : '?') + dialog}/>
  }
  const object = accountDestination(params)
  if (object) return <Navigate replace to={object}/>
  if (params.has('item')) return <Navigate replace to={'/tasks?item=' + encodeURIComponent(params.get('item') ?? '')}/>
  if (params.get('view') === 'access') return <Navigate replace to="/settings/access"/>
  if (params.get('view') === 'invite') return <Navigate replace to="/tasks?invite=1"/>
  const projects = new URLSearchParams({view: 'projects'})
  if (params.get('workspace')) projects.set('workspace', params.get('workspace')!)
  return <Navigate replace to={'/tasks?' + projects}/>
}
