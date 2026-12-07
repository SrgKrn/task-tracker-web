import {createContext, useContext, useMemo, type ReactNode} from 'react'
import {useAccountSharing} from './accountSharing'
import {collaboration} from './collaboration'
import type {TeamTask} from './team'
import type {Task, Group, GroupItem, Status} from './types'
import type {TaskFeatures, TaskField, Metric} from './taskFeatures'

export interface NativeCatalog extends TaskFeatures {
  tasks: Task[]
  groups: Group[]
  items: GroupItem[]
  statuses: Status[]
  fields: (TaskField & {workspace_id:string})[]
  metrics: (Metric & {workspace_id:string})[]
  workflow: {workspace_id:string;key:string;value:unknown;revision:number}[]
  kpiWorkspaces: string[]
}

const empty: NativeCatalog = {tasks:[], groups:[], items:[], statuses:[], workflow:[], kpiWorkspaces:[], fields:[], metrics:[], values:[], results:[]}
const context = createContext({catalog:empty, byId:new Map<string,Task>(), permissions:new Map<string,TeamTask>(), collaborative:new Set<string>(), actor:''})

export function NativeTasksProvider({children}:{children:ReactNode}) {
  const {data} = useAccountSharing()
  const value = useMemo(() => {
    const catalog = data?.native ?? empty
    return {catalog, byId:new Map(catalog.tasks.map(t=>[t.id,t])), actor:data?.me.id??'',
      collaborative:new Set(data?.taskMembers.filter(m=>m.id!==data.me.id).map(m=>m.task_id)),
      permissions:new Map(data?.tasks.filter(t=>t.access<5).map(t=>[t.id,t]))}
  }, [data])
  return <context.Provider value={value}>{children}</context.Provider>
}
export const useNativeTasks = () => useContext(context)

export function canEditTask(grant:TeamTask|undefined, actor:string) {
  return !grant || grant.access>=4 || grant.access===3 && (grant.direct_level===3 || grant.assignee_id===actor)
}

export function useTaskAccess(id:string) {
  const {permissions,actor}=useNativeTasks()
  const grant=permissions.get(id)
  return {grant,editable:canEditTask(grant,actor),manageBlocks:!grant || grant.access>=4,addChild:!grant || grant.access>=3}
}

// Подзадача, открытая отдельно от спринта, остаётся самостоятельной строкой списка.
export function visibleHeads(tasks:Task[]) {
  const ids=new Set(tasks.map(t=>t.id))
  return tasks.filter(t=>!t.parent_id || !ids.has(t.parent_id))
}

export function sharedCommand<T = {id:string}>(command:Record<string,unknown>) {
  return collaboration<T>('command', {...command, requestId:crypto.randomUUID()})
}
