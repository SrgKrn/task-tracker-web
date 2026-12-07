import {ancestry,kinds,roles,type Grant,type Kind,type SharedItem,type TeamData} from './team'

export type ScopeKind=Kind|'task'
export type Scope={id:string;by:'task'|'node'|'item';kind:ScopeKind;name:string;path:string;count:number;workspace:string}
export const scopeNames={...kinds,task:'Задача'}
export const taskCount=(count:number)=>count+' '+(count%10===1&&count%100!==11?'задача':count%10>=2&&count%10<=4&&!(count%100>=12&&count%100<=14)?'задачи':'задач')
export const roleName=(level:number,task:boolean)=>task&&level===3?'Соисполнитель':roles[level]
export function roleHelp(level:number,kind:ScopeKind){
  if(level===1)return kind==='task'?'Может читать задачу и обсуждение.':'Может читать задачи и обсуждения.'
  if(level===2)return kind==='task'?'Может читать задачу и оставлять комментарии.':'Может читать задачи и писать комментарии.'
  if(level===3)return kind==='task'?'Может вести эту задачу, учитывать время и создавать подзадачи для себя. Ответственного выбирают отдельно.':'Может создавать задачи для себя и менять порученные ему задачи.'
  return kind==='task'?'Может изменять эту задачу и назначать ответственного.':'Может менять общие задачи и назначать ответственных.'
}
export function itemKind(i:SharedItem):Kind {
  if(i.legacy==='project')return 'project'
  if(i.legacy==='section'||i.group_name==='Направления')return 'section'
  return 'element'
}
export function shareChoices(data:TeamData):Scope[]{
  const paths=new Map(data.nodes.map(n=>[n.id,ancestry(data.nodes,n.id)]))
  const counts=new Map<string,number>()
  for(const t of data.tasks)for(const p of paths.get(t.node_id)??[])counts.set(p.id,(counts.get(p.id)??0)+1)
  const scopePath=(id:string)=>{
    const chain=paths.get(id)??[],root=chain[0]
    // В пространствах без группы проектов корень повторяет само пространство.
    const names=root&&!root.source_item&&root.name===root.workspace?chain.slice(1):chain
    return [root?.workspace,...names.map(node=>node.name)].filter(Boolean).join(' › ')
  }
  const tasks:Scope[]=data.tasks.filter(t=>t.access===5).sort((a,b)=>Number(!!a.done)-Number(!!b.done)).map(t=>({
    by:'task',kind:'task',id:t.id,name:t.name,path:scopePath(t.node_id),count:1,workspace:t.workspace_id,
  }))
  const nodes:Scope[]=data.nodes.filter(n=>n.access===5).map(n=>({
    by:'node',id:n.id,kind:n.kind,name:n.name,path:n.parent_id?scopePath(n.parent_id):n.workspace,count:counts.get(n.id)??0,workspace:n.workspace_id,
  }))
  const items:Scope[]=data.items.filter(i=>i.access===5&&!(i.legacy==='project'&&data.nodes.some(n=>n.kind==='project'&&n.source_item===i.id))).map(i=>({
    by:'item',id:i.id,kind:itemKind(i),name:i.name,path:[i.workspace,i.group_name,'все проекты'].join(' › '),count:i.task_ids.length,workspace:i.workspace_id,
  }))
  return [...tasks,...nodes,...items]
}
export const grantMatches=(g:Grant,s:Scope)=>s.by==='task'?g.task_id===s.id:s.by==='item'?g.item_id===s.id:g.node_id===s.id
export function grantQuery(g:Grant):Record<string,string>{return g.task_id?{task:g.task_id}:g.item_id?{sharedItem:g.item_id}:{node:g.node_id!}}
export function grantLabel(g:Grant){return g.kind==='item'?g.group_name??'Раздел':scopeNames[g.kind]}
export function inheritedLevel(data:TeamData,g:Grant){
  const task=g.task_id?data.tasks.find(t=>t.id===g.task_id):undefined
  const ancestors=new Set(ancestry(data.nodes,g.node_id??task?.node_id??'').map(n=>n.id))
  return data.grants.filter(other=>other.id!==g.id&&other.accepted&&other.person_id===g.person_id&&
    (other.node_id&&ancestors.has(other.node_id)||task&&other.item_id&&data.items.some(i=>i.id===other.item_id&&i.task_ids.includes(task.id)))).reduce((max,other)=>Math.max(max,other.level),0)
}
