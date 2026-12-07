import {useState} from 'react'
import {Link,useLocation,useNavigate,useSearchParams} from 'react-router-dom'
import {accountDestination,useAccountSharing,useSharingAction} from '../lib/accountSharing'
import {ancestry,type Membership,type TeamData,type TeamTask} from '../lib/team'
import {grantQuery,roleName} from '../lib/teamSharing'
import {Users} from './Icon'
import {TeamInvite} from './TeamInvite'
import {Button,fieldClass,ListGroup,SectionTitle,Sheet} from './ui'

const targetKeys = ['shareTask', 'shareNode', 'shareItem'] as const
type InviteTarget = {by: 'Task' | 'Node' | 'Item'; id: string} | {by?: undefined; id?: undefined}

export function InviteControl({by, id}: InviteTarget) {
  const location = useLocation()
  const navigate = useNavigate()
  function open() {
    const params = new URLSearchParams(location.search)
    params.set('invite', '1')
    if (by) params.set('share' + by, id)
    navigate({pathname: location.pathname, search: params.toString()}, {
      state: {...location.state, invitationDialog: true}, preventScrollReset: true,
    })
  }
  return <Button aria-haspopup="dialog" onClick={open}><Users size={15}/>Пригласить</Button>
}

export function InvitationDialog() {
  const [params] = useSearchParams()
  return params.get('invite') === '1' ? <OpenInvitation params={params}/> : null
}

function OpenInvitation({params}: {params: URLSearchParams}) {
  const location = useLocation()
  const navigate = useNavigate()
  const query = useAccountSharing()
  const {execute, busy} = useSharingAction()
  const fixedTarget = targetKeys.some(key => params.has(key))
  function close() {
    if (location.state?.invitationDialog) {
      navigate(-1)
      return
    }
    const clean = new URLSearchParams(params)
    for (const key of ['invite', ...targetKeys]) clean.delete(key)
    navigate({pathname: location.pathname, search: clean.toString()}, {
      replace: true, state: location.state, preventScrollReset: true,
    })
  }
  return <Sheet open onClose={close} title="Пригласить участника">
    {query.data ? <div className="tw account-invite"><TeamInvite key={params.toString()} fixedTarget={fixedTarget}
      data={query.data} busy={busy} execute={execute} params={params}/></div> :
      <p role="status">{query.isError ? <Button onClick={() => void query.refetch()}>Повторить загрузку приглашения</Button> : 'Загружаем…'}</p>}
  </Sheet>
}

type AccessTarget={field:'node_id'|'item_id'|'task_id';id:string;access:number}

export function MemberRows({members,data,target}:{members:Membership[];data:TeamData;target:AccessTarget}){
  const own=target.access===5,task=target.field==='task_id'?data.tasks.find(t=>t.id===target.id):undefined
  const direct=data.grants.filter(g=>g[target.field]===target.id)
  const ancestors=new Set(ancestry(data.nodes,task?.node_id??(target.field==='node_id'?target.id:'')).map(n=>n.id))
  const contents=new Set(task?data.items.filter(item=>item.task_ids.includes(task.id)).map(i=>i.id):[])
  const inherited=data.grants.filter(g=>g.accepted&&g[target.field]!==target.id&&
    (g.node_id&&ancestors.has(g.node_id)||g.item_id&&contents.has(g.item_id)))
  const pending=own?direct.filter(g=>!g.accepted):[]
  return <div className="grid gap-3"><ListGroup>{members.map(m=>{
    const grant=direct.find(g=>g.accepted&&g.person_id===m.id)
    const source=inherited.find(g=>g.person_id===m.id&&g.level===m.access)
    const origin=source&&accountDestination(new URLSearchParams(grantQuery(source)))
    return <div key={m.id} className="flex min-h-12 flex-wrap items-center gap-2 px-3 py-2">
      <span aria-hidden className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-surface-sunken text-sm font-medium text-text-secondary">{m.label.trim()[0]}</span>
      <div className="min-w-0 flex-1"><strong className="block break-words text-base font-medium text-text">{m.label}{m.id===data.me.id&&<small className="ml-1 text-text-secondary">· вы</small>}</strong>
        <span className="block text-xs text-text-secondary">{roleName(m.access,!!task&&grant?.level===3)}
          {source&&origin&&(!grant||grant.level<m.access)&&<> · из <Link className="text-accent-text" to={origin}>«{source.name}»</Link></>}</span>
      </div>
    </div>
  })}</ListGroup>
    {!!pending.length&&<section className="grid gap-2"><SectionTitle count={pending.length}>Ожидают ответа</SectionTitle><ListGroup>{pending.map(g=><div key={g.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
      <div><strong className="text-sm font-medium text-text">{data.people.find(p=>p.id===g.person_id)?.label??'Участник'}</strong><small className="block text-xs text-text-secondary">{roleName(g.level,!!task)}</small></div>
      </div>)}</ListGroup></section>}
    {own&&<Link className="inline-flex min-h-9 items-center text-sm font-medium text-accent-text" to="/settings/access">Управлять доступом в профиле</Link>}
  </div>
}

export function TaskPeople({data,task}:{data:TeamData;task:TeamTask}){
  const [open,setOpen]=useState(false)
  const members=data.taskMembers.filter(m=>m.task_id===task.id)
  return <>
    <Button onClick={()=>setOpen(true)} aria-label={'Участники задачи · '+members.length}><Users size={16}/>Участники <span className="tabular text-text-secondary">{members.length}</span></Button>
    <Sheet open={open} onClose={()=>setOpen(false)} title="Участники задачи">
      {open&&<TaskPeopleForm data={data} task={task} members={members}/>}
    </Sheet>
  </>
}

function TaskPeopleForm({data,task,members}:{data:TeamData;task:TeamTask;members:Membership[]}){
  const {execute,busy}=useSharingAction()
  const [selection,setSelection]=useState({id:task.assignee_id??'',version:task.version})
  const [moving,setMoving]=useState(false),[dest,setDest]=useState('')
  const section=ancestry(data.nodes,task.node_id).find(n=>n.kind==='section')
  const targets=section&&task.access===5?data.nodes.filter(n=>n.id!==task.node_id&&(n.id===section.id||n.parent_id===section.id)):[]
  const changed=selection.version!==task.version&&selection.id!==(task.assignee_id??'')
  return <div className="flex flex-col gap-3 pb-2">
    <MemberRows members={members} data={data} target={{field:'task_id',id:task.id,access:task.access}}/>
    {task.access>=4&&<form className="flex flex-col gap-2" onSubmit={async e=>{
      e.preventDefault()
      await execute({action:'save-task',task:task.id,version:selection.version,assignee:selection.id||null},'Ответственный обновлён.')
    }}>
      <label className="flex flex-col gap-1 text-sm font-medium text-text-secondary">Ответственный
        <select className={fieldClass} value={selection.id} onChange={e=>setSelection({id:e.target.value,version:task.version})}>
          <option value="">Без ответственного</option>{members.filter(m=>m.access>=3||m.id===task.assignee_id).map(m=><option key={m.id} value={m.id}>{m.label}</option>)}
        </select></label>
      {changed&&<button type="button" className="self-start text-sm text-accent-text" onClick={()=>setSelection({id:task.assignee_id??'',version:task.version})}>Задача изменилась. Обновить назначение</button>}
      {selection.id!==(task.assignee_id??'')&&<Button type="submit" className="self-start" disabled={busy||changed}>Сохранить ответственного</Button>}
    </form>}
    {!!targets.length&&<div className="border-t border-divider pt-2"><Button variant="ghost" onClick={()=>setMoving(v=>!v)}>Перенести внутри раздела</Button>
      {moving&&<div className="mt-2 grid gap-2"><select aria-label="Карточка назначения" className={fieldClass} value={dest} onChange={e=>setDest(e.target.value)}>
        <option value="">Выберите карточку</option>{targets.map(n=><option key={n.id} value={n.id}>{n.name}</option>)}</select>
        <Button disabled={!dest||busy} onClick={async()=>{if(await execute({action:'place',task:task.id,node:dest,version:task.version},'Задача перенесена.'))setMoving(false)}}>Перенести со всеми подзадачами</Button></div>}
    </div>}
  </div>
}

export function SharingBlock({data,task}:{data:TeamData;task:TeamTask}){
  const assigned=data.people.find(p=>p.id===task.assignee_id)?.label
  const path=ancestry(data.nodes,task.node_id)
  return <section className="grid gap-2" aria-label="Совместная работа с задачей">
    <SectionTitle>Совместная работа</SectionTitle>
    {!!path.length&&<nav aria-label="Задача в структуре проекта" className="flex flex-wrap items-center gap-x-1 text-sm text-text-secondary">
      {path.map((n,i)=><span key={n.id}>{i>0&&' › '}{n.access>0 ? <Link to={'/tasks?section='+n.id} className="text-accent-text hover:underline">{n.name}</Link> : n.name}</span>)}</nav>}
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-surface px-3 py-2">
      <div className="min-w-0"><span className="block text-xs text-text-secondary">Ответственный</span><span className="text-base text-text">{assigned??'Без ответственного'}</span></div>
      <div className="flex flex-wrap gap-2"><TaskPeople data={data} task={task}/>{task.access===5&&<InviteControl by="Task" id={task.id}/>}</div>
    </div>
  </section>
}
