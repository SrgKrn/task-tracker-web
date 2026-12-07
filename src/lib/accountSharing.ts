import {useQuery, useQueryClient} from '@tanstack/react-query'
import {useEffect, useState, useRef} from 'react'
import {useAuth} from './AuthContext'
import {useToast} from './Toast'
import {ancestry, kinds, type TeamCommand, type TeamData} from './team'
import {itemKind} from './teamSharing'
import { collaboration } from './collaboration'

export function useAccountSharing() {
  const {session} = useAuth()
  return useQuery({
    queryKey: ['team-overview',session?.user.id],
    queryFn: () => collaboration<TeamData>('overview'),
    enabled: !!session,
    staleTime: 8000, refetchInterval: query => query.state.data?.grants.length || query.state.data?.links.length ? 15000 : 60000, retry: false,
  })
}

export function useSharingSync(){
  const {data}=useAccountSharing(),qc=useQueryClient()
  const previous=useRef<{actor:string;versions:string}|null>(null)
  useEffect(()=>{
    if(!data)return
    // Правка коллеги обновляет также обычный список и карточку владельца.
    const versions=data.tasks.filter(t=>t.access===5).map(t=>t.id+':'+t.version).join('|')
    if(previous.current?.actor===data.me.id&&previous.current.versions!==versions){
      for(const key of ['tasks','workflow','task_features','time_entries','attachments']) void qc.invalidateQueries({queryKey:[key]})
    }
    previous.current={actor:data.me.id,versions}
  },[data,qc])
  return data
}

export function useTeamDiscussion(taskId:string|undefined){
  const {session}=useAuth()
  return useQuery({
    queryKey:['team-discussion',session?.user.id,taskId],
    queryFn:()=>collaboration<{id:string;body:string;author:string;author_id:string|null;created_at:string}[]>('discussion',{task:taskId}),
    enabled:!!session&&!!taskId,refetchInterval:15000,retry:false,
  })
}

export function useSharingAction() {
  const qc = useQueryClient(), toast = useToast()
  const pending = useRef(false), [busy,setBusy] = useState(false)
  const execute:TeamCommand = async (command,message) => {
    if (pending.current) return null
    pending.current = true
    setBusy(true)
    try {
      const result = await collaboration<NonNullable<Awaited<ReturnType<TeamCommand>>>>('command',{...command,requestId:crypto.randomUUID()})
      await Promise.all(['team-overview','tasks','comments','team-discussion'].map(key=>qc.invalidateQueries({queryKey:[key]})))
      if(message)toast.showSuccess(message+(result.released?' Открытых задач без ответственного — '+result.released+'.':''))
      return result
    } catch (error) {
      toast.showError(error instanceof Error ? error.message : 'Не удалось сохранить')
      await qc.invalidateQueries({queryKey:['team-overview']})
      return null
    } finally { pending.current = false; setBusy(false) }
  }
  return {execute,busy}
}

export function taskScope(params:URLSearchParams) {
  if(params.has('section'))return '?section='+encodeURIComponent(params.get('section')??'')
  if(params.has('item'))return '?item='+encodeURIComponent(params.get('item')??'')
  return params.has('shared')?'?shared=1':''
}

// Одна и та же карточка открывается из приглашения, реестра и списка задач.
export function accountDestination(params:URLSearchParams) {
  if(params.has('task')){
    const item=params.get('fromItem')
    return '/tasks/'+encodeURIComponent(params.get('task')??'')+(item?'?item='+encodeURIComponent(item):'')
  }
  if(params.has('node'))return '/tasks?section='+encodeURIComponent(params.get('node')??'')
  if(params.has('sharedItem'))return '/tasks?item='+encodeURIComponent(params.get('sharedItem')??'')
  if(params.get('view')==='tasks')return '/tasks?shared=1'
  return null
}

export function sharedListing(data:TeamData, search:string) {
  const params=new URLSearchParams(search)
  const node=data.nodes.find(n=>n.id===params.get('section')&&n.access>0)
  const item=data.items.find(i=>i.id===params.get('item')&&i.access>0)
  const entries=data.grants.filter(g=>g.person_id===data.me.id&&g.accepted)
  const all=!params.has('section')&&!params.has('item')
  const children=node?data.nodes.filter(n=>n.parent_id===node.id&&n.access>0):[]
  const tasks=node?data.tasks.filter(t=>ancestry(data.nodes,t.node_id).some(p=>p.id===node.id)):
    item?data.tasks.filter(t=>item.task_ids.includes(t.id)):all?data.tasks.filter(t=>t.access<5):[]
  const path=node?ancestry(data.nodes,node.id).slice(0,-1).map(n=>n.name):item?[item.group_name]:[]
  const kind=node?kinds[node.kind]:item?kinds[itemKind(item)]:''
  return {node,item,entries,children,tasks,all,path,kind,available:!!(node||item||all),
    name:node?.name??item?.name??(all?'Со мной поделились':'Доступ закрыт'),access:node?.access??item?.access??0}
}
export type SharedListing=ReturnType<typeof sharedListing>
