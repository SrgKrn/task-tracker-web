import {useMemo,useState} from 'react'
import {Link} from 'react-router-dom'
import {Book,Briefcase,Check,ChevronRight,Mosaic,Search,Send,Shield,TabTasks} from './Icon'
import {RoleOptions} from './TeamAccess'
import {LinkActions,inviteDate} from './TeamLinkActions'
import {useActiveWorkspaceId} from '../lib/workspace'
import type {TeamCommand,TeamData} from '../lib/team'
import {grantMatches,roleHelp,roleName,scopeNames,shareChoices,taskCount,type Scope,type ScopeKind} from '../lib/teamSharing'

export const scopeIcons={task:TabTasks,section:Book,element:Mosaic,project:Briefcase}
const normalized=(value:string)=>value.toLocaleLowerCase('ru').replaceAll('ё','е').trim()
function scopeHint(target:Scope){
  if(target.kind==='task')return 'Откроется задача с обсуждением. Если это спринт, участник увидит и его текущие и будущие подзадачи.'
  if(target.by==='item')return 'Все текущие и будущие задачи с этим значением во всех проектах пространства.'
  if(target.kind==='element')return 'Все текущие и будущие задачи этого элемента.'
  return 'Все текущие и будущие задачи внутри выбранного '+(target.kind==='project'?'проекта.':'раздела.')
}

function TargetPicker({choices,kind,onKind,select,data}:{choices:Scope[];kind:ScopeKind;onKind:(kind:ScopeKind)=>void;select:(s:Scope)=>void;data:TeamData}){
  const [query,setQuery]=useState(''),[limit,setLimit]=useState(5)
  const active=useActiveWorkspaceId(),[chosen,setChosen]=useState<string|null>(null)
  const workspaces=new Map([...data.nodes,...data.items].map(x=>[x.workspace_id,x.workspace]))
  const workspace=chosen??(workspaces.has(active)?active:'')
  const words=normalized(query).split(/\s+/).filter(Boolean)
  const matches=choices.filter(t=>t.kind===kind&&(!workspace||t.workspace===workspace)&&words.every(word=>normalized(t.name+' '+t.path).includes(word)))
  return <div className="sh-pick"><fieldset className="sh-types"><legend>Куда пригласить</legend>
    {(['task','section','element','project'] as const).map(type=><button type="button" key={type} aria-pressed={kind===type}
      onClick={()=>{onKind(type);setQuery('');setLimit(5)}}>{type==='element'?'Элемент':scopeNames[type]}</button>)}
  </fieldset><div className="sh-searchline"><label className="sh-search"><Search size={17}/><input aria-label="Поиск по названию или проекту" value={query} type="search" autoComplete="off"
    placeholder="Найти по названию или проекту" onChange={event=>{setQuery(event.target.value);setLimit(5)}}/></label>
    <select aria-label="Пространство для поиска" value={workspace} onChange={e=>{setChosen(e.target.value);setLimit(5)}}><option value="">Все пространства</option>
      {[...workspaces].map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></div>
    <div className="sh-options" aria-label="Варианты для приглашения">
      {matches.slice(0,limit).map(s=>{const Icon=scopeIcons[s.kind];return <button key={s.by+s.id} type="button" className="sh-option" onClick={()=>select(s)}>
        <Icon size={17}/><span><strong>{s.name}</strong><small>{s.path}</small></span><ChevronRight size={15}/></button>})}
      {!matches.length&&<p className="sh-empty">Совпадений нет. Измените запрос или выберите другой тип.</p>}
      {matches.length>limit&&<button type="button" className="tw-link sh-more" onClick={()=>setLimit(n=>n+20)}>Показать ещё · {matches.length-limit}</button>}
    </div>
  </div>
}

export function TeamInvite({data,params,execute,busy,fixedTarget=false}:{data:TeamData;params:URLSearchParams;execute:TeamCommand;busy:boolean;fixedTarget?:boolean}){
  const choices=useMemo(()=>shareChoices(data),[data])
  const item=params.get('shareItem')
  const initial=choices.find(s=>s.by==='task'&&s.id===params.get('shareTask')||s.by==='node'&&s.id===params.get('shareNode')||
    s.by==='item'&&s.id===item)??(item?choices.find(s=>s.by==='node'&&data.nodes.some(n=>n.id===s.id&&n.source_item===item)):undefined)
  const [key,setKey]=useState(initial?initial.by+initial.id:''),[kind,setKind]=useState<ScopeKind>(initial?.kind??'task')
  const [person,setPerson]=useState(''),[level,setLevel]=useState(1),[sent,setSent]=useState<{target:Scope;person:string;role:number}|null>(null)
  const [method,setMethod]=useState<'link'|'person'>('link'),[created,setCreated]=useState<{id:string;target:Scope;level:number}|null>(null)
  const target=fixedTarget?initial:choices.find(s=>s.by+s.id===key)
  const contacts=data.people.filter(p=>data.contacts.includes(p.id))
  const selectedPerson=contacts.find(p=>p.id===person)
  const existing=target&&data.grants.find(g=>g.person_id===person&&grantMatches(g,target))
  const inherited=target?.by==='task'?data.taskMembers.find(m=>m.id===person&&m.task_id===target.id)?.access??0:
    target?.by==='node'?data.members.find(m=>m.id===person&&m.node_id===target.id)?.access??0:0
  const covered=inherited>=level&&!(target?.by==='task'&&level===3&&inherited===3)
  function choose(s:Scope){setKey(s.by+s.id);setKind(s.kind)}
  async function send(){
    if(target&&method==='link'){
      const result=await execute({action:'create-link',[target.by]:target.id,level},'')
      if(result?.id)setCreated({id:result.id,target,level})
      return
    }
    if(!target||!person||existing||covered)return
    const result=await execute({action:'invite',[target.by]:target.id,person,level},'')
    if(result)setSent({target,person,role:level})
  }
  if(fixedTarget&&!target)return <p role="status">Приглашение недоступно. Проверьте права на эту карточку.</p>
  if(!choices.length)return <div className="grid gap-3"><p>Чтобы пригласить коллегу, создайте задачу или проект.</p>
    <div className="flex flex-wrap gap-4 text-accent-text"><Link to="/tasks/new">Создать задачу</Link><Link to="/tasks?view=projects">Открыть проекты</Link></div></div>
  if(created){
    const link=data.links.find(l=>l.id===created.id)
    const active=link?.state==='active'
    return <section className="sh-paper sh-receipt" aria-live="polite"><Check size={23}/><h2>{active?'Ссылка готова':'Приглашение завершено'}</h2>
      <div><strong>{created.target.name}</strong><small>{scopeNames[created.target.kind]} · {created.target.path}</small></div>
      <p>{roleName(created.level,created.target.kind==='task')} · {scopeHint(created.target)}</p>
      {active&&<><LinkActions id={created.id}/><small>Для одного человека. Действует до {inviteDate(link.expires_at)}.</small></>}
      <div className="sh-actions"><Link className="tw-link" to="/settings/access">Приглашения и доступ</Link><button type="button" onClick={()=>{setCreated(null);setKey('');setLevel(1)}}>Добавить ещё</button></div></section>
  }
  if(sent){
    const p=data.people.find(v=>v.id===sent.person)

    return <section className="sh-paper sh-receipt" aria-live="polite"><Check size={24}/><h2>Приглашение отправлено</h2>
      <p><strong>{p?.label}</strong> получит доступ к «{sent.target.name}» после принятия приглашения.</p>
      <p className="tw-muted">{roleName(sent.role,sent.target.kind==='task')} · {scopeHint(sent.target)}</p>
      <div className="sh-actions">
        <button type="button" onClick={()=>{setSent(null);setKey('');setPerson('');setLevel(1)}}>Добавить ещё</button></div></section>
  }
  const TargetIcon=target?scopeIcons[target.kind]:TabTasks
  return <form className="sh-paper sh-invite" onSubmit={event=>{event.preventDefault();void send()}}>
    <fieldset className="sh-method"><legend>Как пригласить</legend><div>
      <button type="button" aria-pressed={method==='link'} onClick={()=>setMethod('link')}>По ссылке</button>
      <button type="button" aria-pressed={method==='person'} onClick={()=>setMethod('person')}>Из списка</button></div></fieldset>
    {target?<div className="sh-selected"><div className="sh-selected-head"><TargetIcon size={19}/><span>{scopeNames[target.kind]}</span>
      {!fixedTarget&&<button className="tw-link" type="button" onClick={()=>setKey('')}>Изменить выбор</button>}</div><strong>{target.name}</strong><small>{target.path}</small></div>:
      <TargetPicker choices={choices} data={data} kind={kind} onKind={setKind} select={choose}/>}
    {target&&<>{method==='person'&&<fieldset className="sh-people"><legend>Кого пригласить</legend>
      {!contacts.length&&<p className="text-sm text-text-secondary">Для первого коллеги выберите «По ссылке». После принятия он появится здесь.</p>}
      {contacts.map(p=><button type="button" key={p.id} aria-pressed={person===p.id} onClick={()=>setPerson(p.id)}>
        <span className="sh-avatar" aria-hidden="true">{p.label.split(' ').map(w=>w[0]).slice(0,2).join('')}</span>{p.label}{p.id===person&&<Check size={14}/>}</button>)}
    </fieldset>}<label className="sh-role">Права доступа<select value={level} onChange={e=>setLevel(+e.target.value)}><RoleOptions task={target.kind==='task'}/></select></label>
      <p className="sh-role-help">{roleHelp(level,target.kind)}</p>
      <div className="sh-preview"><Shield size={17}/><div><strong>{target.kind==='task'?'Доступ к выбранной задаче':'В выбранной карточке сейчас '+taskCount(target.count)}</strong><small>{scopeHint(target)}</small></div></div>
      {method==='link'?<small>Один человек сможет принять ссылку в течение 7 дней. Участник войдёт в свой аккаунт Semternity или зарегистрируется.</small>:
        (existing||covered)&&<p className="sh-note">{existing?(existing.accepted?'У участника уже есть прямой доступ.':'Приглашение уже ожидает ответа.'):'Эти права уже действуют через раздел или проект.'} <Link to="/settings/access">Посмотреть доступ</Link></p>}
      <div className="sh-actions"><button type="submit" className="tw-primary" disabled={busy||method==='person'&&(!selectedPerson||!!existing||covered)}><Send size={16}/> {method==='link'?'Создать ссылку':'Отправить приглашение'}</button></div>
    </>}
  </form>
}
