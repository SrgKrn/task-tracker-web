import {useState} from 'react'
import {Link,useLocation,useNavigate} from 'react-router-dom'
import {accountDestination,taskScope,useAccountSharing,useSharingAction,type SharedListing} from '../lib/accountSharing'
import {ancestry,personName,roles,type Grant,type TeamData} from '../lib/team'
import {grantLabel,grantQuery,roleName,taskCount} from '../lib/teamSharing'
import {ArrowLeft,Book,Check,ChevronRight,Plus,Search,Shield,TabTasks,Users} from './Icon'
import {InviteControl,MemberRows} from './AccountShareControls'
import {ItemPlacements,NewProjectNode} from './TeamProjects'
import {ProfileButton} from './Avatar'
import {Button,Chip,EmptyState,fieldClass,ListGroup,Overline,SectionTitle,Sheet} from './ui'

const row='flex min-h-12 w-full items-center gap-3 px-3 py-2 text-left text-text hover:bg-surface-hover'
const secondary='text-sm text-text-secondary'
const grantUrl=(g:Grant)=>accountDestination(new URLSearchParams(grantQuery(g)))??'/tasks?shared=1'

function GrantRows({entries,data}:{entries:Grant[];data:TeamData}){
  return <ListGroup>{entries.map(g=>{
    const Icon=g.task_id?TabTasks:Book
    const task=data.tasks.find(t=>t.id===g.task_id)
    const path=g.item_id?g.group_name:ancestry(data.nodes,g.node_id??task?.node_id??'').filter(n=>n.id!==g.node_id).map(n=>n.name).join(' › ')
    return <Link key={g.id} to={grantUrl(g)} className={row}>
      <Icon size={16} className="shrink-0 text-accent-text"/><span className="min-w-0 flex-1"><strong className="block break-words text-base font-medium">{g.name}</strong>
        <small className="block text-xs text-text-secondary">{grantLabel(g)} · {path||g.workspace} · {roleName(g.level,!!g.task_id)}</small></span><ChevronRight size={14} className="shrink-0 text-text-tertiary"/>
    </Link>
  })}</ListGroup>
}

export function SharedInboxPreview({data,search}:{data:TeamData;search:string}){
  const q=search.trim().toLocaleLowerCase('ru')
  const entries=data.grants.filter(g=>g.person_id===data.me.id&&g.accepted)
  if(!entries.length)return null
  const matches=entries.filter(g=>g.name.toLocaleLowerCase('ru').includes(q))
  const tasks=q?data.tasks.filter(t=>t.access<5&&t.name.toLocaleLowerCase('ru').includes(q)&&!matches.some(g=>g.task_id===t.id)):[]
  if(!matches.length&&!tasks.length)return null
  return <section className="grid gap-2 px-5 pb-3" aria-label="Со мной поделились">
    <div className="flex items-center justify-between gap-2"><SectionTitle><Users size={16}/>Со мной поделились</SectionTitle>
      <Link to="/tasks?shared=1" className="inline-flex min-h-8 items-center gap-1 text-sm font-medium text-accent-text">Все<ChevronRight size={13}/></Link></div>
    {!!matches.length&&<GrantRows entries={matches.slice(0,3)} data={data}/>}
    {!!tasks.length&&<ListGroup>{tasks.slice(0,8).map(t=><Link className={row} key={t.id} to={'/tasks/'+t.id+'?shared=1'}><TabTasks size={15}/><span className="min-w-0 flex-1 break-words">{t.name}</span><ChevronRight size={14}/></Link>)}</ListGroup>}
  </section>
}

export function SidebarSharedFolder(){
  const {data}=useAccountSharing(), location=useLocation()
  if(!data?.grants.some(g=>g.person_id===data.me.id&&g.accepted))return null
  const active=location.pathname.startsWith('/tasks')&&(!!taskScope(new URLSearchParams(location.search))||data.tasks.some(t=>t.access<5&&location.pathname==='/tasks/'+t.id))
  return <Link to="/tasks?shared=1" aria-current={active?'page':undefined} className={'flex min-h-8 items-center gap-2.5 rounded-sm px-2.5 text-sm '+(active?'bg-surface-selected font-medium text-accent-text':'text-text-secondary hover:bg-surface-sunken')}>
    <Users size={15}/><span className="min-w-0 flex-1 truncate">Со мной поделились</span><span className="tabular text-xs">{data.tasks.filter(t=>t.access<5).length}</span>
  </Link>
}

function ProjectChildren({listing}:{listing:SharedListing}){
  const {node,children}=listing
  if(!node||node.kind==='element'||(!children.length&&node.access!==5))return null
  const title=node.kind==='project'?'Разделы':'Элементы раздела'
  return <section className="grid gap-2"><div className="flex items-center justify-between gap-2"><SectionTitle count={children.length}>{title}</SectionTitle>
    {node.access===5&&<NewProjectNode parent={node} workspace={{id:node.workspace_id,name:node.workspace}}/>}</div>
    {!!children.length&&<ListGroup>{children.map(n=><Link className={row} key={n.id} to={'/tasks?section='+n.id}><Book size={16} className="text-accent-text"/><span className="min-w-0 flex-1 break-words text-base">{n.name}</span><ChevronRight size={14}/></Link>)}</ListGroup>}
  </section>
}

export function SharedFolderInfo({data,listing,showChildren=true}:{data:TeamData;listing:SharedListing;showChildren?:boolean}){
  const {node,item,entries,all}=listing
  const [draft,setDraft]=useState<{value:string;revision:number}|null>(null)
  const {execute,busy}=useSharingAction()
  if(!listing.available)return null
  if(all)return <section className="grid content-start gap-3"><SectionTitle count={entries.length}>К чему у меня есть доступ</SectionTitle>
    {entries.length?<GrantRows entries={entries} data={data}/>:<p className={secondary}>Здесь появятся принятые приглашения.</p>}</section>
  const members=node?data.members.filter(m=>m.node_id===node.id):data.itemMembers.filter(m=>m.item_id===item?.id)
  return <div className="grid content-start gap-5">
    {node&&(node.description||node.access>=4)&&<section className="grid gap-2"><div className="flex items-center justify-between gap-2"><SectionTitle>Описание</SectionTitle>
      {node.access>=4&&!draft&&<Button variant="ghost" onClick={()=>setDraft({value:node.description??'',revision:node.revision})}>{node.description?'Изменить':'Добавить'}</Button>}</div>
      {draft&&node.access>=4?<form className="grid gap-2" onSubmit={async e=>{e.preventDefault();if(await execute({action:'describe',node:node.id,description:draft.value,revision:draft.revision},'Описание сохранено.'))setDraft(null)}}>
        <textarea aria-label="Описание раздела" maxLength={3000} className={fieldClass+' min-h-20 py-2'} value={draft.value} onChange={e=>setDraft({...draft,value:e.target.value})}/>
        <div className="flex flex-wrap gap-2"><Button type="submit" disabled={busy||draft.revision!==node.revision} variant="primary">Сохранить</Button><Button onClick={()=>setDraft(null)}>Отмена</Button></div>
        {draft.revision!==node.revision&&<Button onClick={()=>setDraft({value:node.description??'',revision:node.revision})}>Загрузить изменения коллеги</Button>}
      </form>:node.description&&<p className="whitespace-pre-wrap break-words text-base text-text">{node.description}</p>}
    </section>}
    {showChildren&&<ProjectChildren listing={listing}/>}
    {showChildren&&item&&<ItemPlacements data={data} item={item}/>}
    <section className="grid gap-2"><SectionTitle count={members.length}>Участники</SectionTitle>
      {(node||item)&&<MemberRows data={data} members={members} target={{field:node?'node_id':'item_id',id:(node??item)!.id,access:listing.access}}/>}</section>
  </div>
}

export function SharedTaskList({data,listing,scope,selected}:{data:TeamData;listing:SharedListing;scope:string;selected?:string}){
  const [query,setQuery]=useState(''),[mine,setMine]=useState(false),[info,setInfo]=useState(false),[create,setCreate]=useState(false),[name,setName]=useState('')
  const navigate=useNavigate(), {execute,busy}=useSharingAction()
  const [assignee,setAssignee]=useState(data.me.id),[status,setStatus]=useState('')
  const {node,item,all,kind,tasks}=listing
  const filtered=tasks.filter(t=>(!mine||t.assignee_id===data.me.id||t.direct_level===3)&&t.name.toLocaleLowerCase('ru').includes(query.trim().toLocaleLowerCase('ru')))
  if(!listing.available)return <div className="safe-top px-5 py-5"><EmptyState title="Доступ закрыт" action={<Link className="text-accent-text" to="/tasks">К моим задачам</Link>}>Этот раздел больше не доступен вашему аккаунту.</EmptyState></div>
  const parent=node&&data.nodes.find(n=>n.id===node.parent_id&&n.access>0)
  const hasShared=data.grants.some(g=>g.person_id===data.me.id&&g.accepted)
  const back=parent?'/tasks?section='+parent.id:node?.access===5?'/team?view=projects&workspace='+node.workspace_id:
    item?.access===5?'/items/'+item.id:all||!hasShared?'/tasks':'/tasks?shared=1'
  const backLabel=parent?.name??(node?.access===5?'Проекты':item?.access===5?item.name:back==='/tasks'?'Задачи':'Со мной поделились')
  const stages=data.statuses.filter(s=>s.workspace_id===(node??item)?.workspace_id)
  const eligible=node?data.members.filter(m=>m.node_id===node.id&&m.access>=3):
    data.itemMembers.filter(m=>m.item_id===item?.id&&m.access>=3)
  return <section className="safe-top mx-auto flex max-w-lg flex-col gap-3 px-5 pb-5 lg:max-w-none">
    <div className="mt-2 flex min-w-0 items-center justify-between gap-2">
      <Link className="inline-flex min-h-9 min-w-0 items-center gap-1 text-sm font-medium text-accent-text" to={back}><ArrowLeft size={15}/><span className="truncate">{backLabel}</span></Link>
      <ProfileButton/>
    </div>
    <div className="grid gap-1"><Overline>{all?'Задачи':(node?.workspace??item?.workspace)+' · '+kind}</Overline>
      <h1 className="break-words text-2xl leading-tight font-semibold tracking-[-0.02em] text-text">{listing.name}</h1>
      <span className={secondary}>{taskCount(tasks.length)}{listing.access>0&&' · '+roles[listing.access]}</span>
    </div>
    <div className="flex flex-wrap gap-2">
      <Button className="lg:hidden" onClick={()=>setInfo(true)}><Users size={15}/>{all?'Мой доступ':listing.access===5?'Участники и доступ':'О карточке'}</Button>
      {listing.access===5&&(node||item)&&<InviteControl id={(node??item)!.id} by={node?'Node':'Item'}/>}
      {listing.access>=3&&<Button onClick={()=>{setName('');setAssignee(data.me.id);setStatus(stages.find(s=>!s.is_final)?.id??'');setCreate(true)}}><Plus size={15}/>Задача</Button>}
    </div>
    {node&&node.kind!=='element'&&<div className="lg:hidden"><ProjectChildren listing={listing}/></div>}
    {item&&<div className="lg:hidden"><ItemPlacements data={data} item={item}/></div>}
    <label className="flex h-[var(--tap)] items-center gap-2 rounded-sm bg-surface-sunken px-2.5 text-text-secondary"><Search size={16}/>
      <input type="search" aria-label="Поиск по общим задачам" placeholder="Поиск по задачам" className="min-w-0 flex-1 bg-transparent text-[length:var(--input-size)] text-text outline-none" value={query} onChange={e=>setQuery(e.target.value)}/></label>
    <div className="flex flex-wrap gap-2"><Chip active={!mine} onClick={()=>setMine(false)}>Все</Chip><Chip active={mine} onClick={()=>setMine(true)}>Поручены мне</Chip></div>
    {filtered.length?<ListGroup>{filtered.map(t=>{
      const current=t.id===selected, status=data.statuses.find(s=>s.id===t.status_id)
      return <Link key={t.id} aria-current={current?'page':undefined} to={'/tasks/'+t.id+scope} className={row+(current?' bg-surface-selected':'')}>
        <span aria-hidden className={'grid h-5 w-5 shrink-0 place-items-center rounded-full border '+(t.done?'border-success text-success':'border-border-strong')}>{t.done&&<Check size={12}/>}</span>
        <span className="min-w-0 flex-1"><strong className={'block break-words text-base font-medium '+(t.done?'text-text-secondary line-through':'')}>{t.name}</strong>
          <span className="block text-xs text-text-secondary">{status?.label??'Без этапа'} · {t.assignee_id?'Ответственный · ':''}{personName(data,t.assignee_id)}</span>
          {t.author_id!==t.assignee_id&&<span className="block text-xs text-text-secondary">Автор · {personName(data,t.author_id)}</span>}</span><ChevronRight size={14} className="text-text-tertiary"/>
      </Link>
    })}</ListGroup>:<EmptyState title={query?'Ничего не нашлось':mine?'Вам пока ничего не поручено':'Пока нет общих задач'}/>}
    <Sheet open={info} onClose={()=>setInfo(false)} title={listing.name}>{info&&<SharedFolderInfo data={data} listing={listing} showChildren={false}/>}</Sheet>
    <Sheet open={create&&listing.access>=3} onClose={()=>setCreate(false)} title="Новая задача">
      <form className="grid gap-3" onSubmit={async e=>{
        e.preventDefault()
        const result=await execute({action:'create-task',...(node?{node:node.id}:{item:item?.id}),assignee:assignee||null,status:status||null,name},'Задача создана.')
        if(result?.id){setCreate(false);setName('');navigate('/tasks/'+result.id+scope)}
      }}><Overline>{kind} · {listing.name}</Overline><label className="grid gap-1 text-sm text-text-secondary">Название задачи<input autoFocus className={fieldClass} required maxLength={220} value={name} onChange={e=>setName(e.target.value)}/></label>
        {(node||item)&&<label className="grid gap-1 text-sm text-text-secondary">Этап<select className={fieldClass} value={status} onChange={e=>setStatus(e.target.value)}>
          <option value="">Без этапа</option>{stages.map(s=><option key={s.id} value={s.id}>{s.label}</option>)}</select></label>}
        {(node||item)&&listing.access>=4&&<label className="grid gap-1 text-sm text-text-secondary">Ответственный<select className={fieldClass} value={assignee} onChange={e=>setAssignee(e.target.value)}>
          <option value="">Без ответственного</option>{eligible.map(m=><option key={m.id} value={m.id}>{m.label}</option>)}</select></label>}
        <Button type="submit" variant="primary" disabled={busy||!name.trim()}>Создать задачу</Button></form>
    </Sheet>
  </section>
}

export function SharedContext({data,listing}:{data:TeamData;listing:SharedListing}){
  if(!listing.available)return null
  return <aside className="mx-auto grid w-full max-w-[var(--detail-max)] content-start gap-6 px-5 pt-8" aria-label="Сведения о выбранном разделе">
    <div className="flex items-start gap-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-md bg-surface-selected text-accent-text">{listing.all?<Users size={21}/>:<Book size={21}/>}</span>
      <div className="min-w-0"><Overline>{listing.path.join(' › ')||listing.node?.workspace||listing.item?.workspace||'Совместная работа'}</Overline>
        <h2 className="break-words text-xl font-semibold text-text">{listing.all?'Мой доступ':listing.name}</h2></div></div>
    <SharedFolderInfo data={data} listing={listing}/>
    {listing.access>0&&<p className="flex items-center gap-2 border-t border-divider pt-3 text-sm text-text-secondary"><Shield size={15}/>Ваши права · {roles[listing.access]}</p>}
  </aside>
}
