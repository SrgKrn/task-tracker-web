import {Link} from 'react-router-dom'
import {ChevronRight,Users} from './Icon'
import {ProfileButton} from './Avatar'
import {ListGroup} from './ui'
import {ChangeGrant} from './TeamAccess'
import {LinkRegister} from './TeamLinkActions'
import {TeamInvite} from './TeamInvite'
import {TeamProjects} from './TeamProjects'
import {ancestry,personName,type Grant,type TeamCommand,type TeamData} from '../lib/team'
import {grantLabel,grantQuery,roleName,taskCount} from '../lib/teamSharing'
import {accountDestination} from '../lib/accountSharing'

type Props={data:TeamData;execute:TeamCommand;busy:boolean}
const linkTo=(params:Record<string,string>)=>accountDestination(new URLSearchParams(params))??'/team'

function grantPath(data:TeamData,g:Grant){
  const task=g.task_id?data.tasks.find(t=>t.id===g.task_id):undefined
  const names=g.item_id?[g.group_name]:ancestry(data.nodes,g.node_id??task?.node_id??'').map(n=>n.name)
  if(g.node_id)names.pop()
  return [g.workspace,...names].filter(Boolean).join(' › ')
}

function AccessRegister({data,execute,busy}:Props){
  const grants=data.grants.filter(g=>g.person_id!==data.me.id)
  return <section className="sh-paper sh-register"><h2>Кому открыт доступ</h2>
    {grants.length?grants.map(g=><article className="sh-register-row" key={g.id}>
      <div><small>{grantLabel(g)} · {grantPath(data,g)}</small><Link className="sh-object" to={linkTo({...grantQuery(g),from:'access'})}>{g.name}</Link>
        <p><strong>{personName(data,g.person_id)} · </strong>{roleName(g.level,!!g.task_id)}</p>
        <small className={'sh-state'+(g.accepted?' is-active':'')}>{g.via_link?'Присоединился по ссылке':g.accepted?'Доступ открыт':'Ожидает принятия'}</small>
      </div><ChangeGrant key={g.id+':'+g.revision} data={data} grant={g} execute={execute} busy={busy}/>
    </article>):<p className="sh-empty">После принятия приглашения здесь можно изменить права или отозвать доступ.</p>}
  </section>
}

export function IncomingInvites({data,execute,busy,open}:{data:TeamData;execute:TeamCommand;busy:boolean;open:(p:Record<string,string>)=>void}){
  return <>{data.invites.map(g=><section className="sh-paper sh-incoming" key={g.id}><small>Входящее приглашение · {g.workspace}</small>
    <h2>{g.name}</h2><p>{grantLabel(g)} · {roleName(g.level,!!g.task_id)}</p>
    <small>{g.task_id?'Откроется задача с обсуждением. В спринте будут доступны и его подзадачи.':g.item_id?'Откроются текущие и будущие задачи с этим значением.':'Откроются вложенные карточки и их задачи.'}</small>
    <div className="sh-actions"><button className="tw-primary" disabled={busy} onClick={async()=>{if(await execute({action:'respond',grant:g.id,revision:g.revision,accept:true},'Приглашение принято.'))open({...grantQuery(g),from:'access'})}}>Принять приглашение</button>
      <button disabled={busy} onClick={()=>void execute({action:'respond',grant:g.id,revision:g.revision,accept:false},'Приглашение отклонено.')}>Отклонить</button></div></section>)}</>
}

export function TeamHub({data,params,execute,busy,open}:{params:URLSearchParams;open:(p:Record<string,string>)=>void}&Props){
  const view=params.get('view')
  const contextual=['shareTask','shareNode','shareItem'].some(k=>params.has(k))
  const page=contextual||view==='invite'?'invite':view==='access'?'access':'projects'
  const owned=data.nodes.some(n=>n.access===5)||data.items.some(i=>i.access===5)
  const incoming=data.grants.some(g=>g.person_id===data.me.id&&g.accepted)
  const shared=data.tasks.filter(t=>t.access<5)
  const count=data.grants.filter(g=>g.person_id!==data.me.id).length+data.links.filter(l=>l.state==='active').length
  const seed=['shareTask','shareNode','shareItem'].map(k=>params.get(k)??'').join('.')
  return <main className="safe-top mx-auto flex w-full max-w-3xl flex-col gap-4 px-5 pt-4 pb-8" aria-label="Совместная работа">
    <header className="flex items-center justify-between gap-2"><h1 className="text-2xl font-semibold tracking-[-0.02em] text-text">Совместная работа</h1><ProfileButton/></header>
    {incoming&&<ListGroup><Link to="/tasks?shared=1" className="flex min-h-14 items-center gap-3 px-3 py-2 hover:bg-surface-hover">
      <Users size={18} className="text-accent-text"/><span className="min-w-0 flex-1"><strong className="block font-medium text-text">Со мной поделились</strong><small className="text-sm text-text-secondary">{taskCount(shared.length)}</small></span><ChevronRight size={16}/></Link></ListGroup>}
    {!!data.invites.length&&<div className="tw account-team"><IncomingInvites data={data} execute={execute} busy={busy} open={open}/></div>}
    <nav className="sh-tabs" aria-label="Совместная работа"><Link to="/team" aria-current={page==='projects'?'page':undefined}>Проекты</Link>
      {owned&&<Link to="/team?view=invite" aria-current={page==='invite'?'page':undefined}>Пригласить</Link>}
      {(owned||count>0)&&<Link to="/team?view=access" aria-current={page==='access'?'page':undefined}>Приглашения и доступ <span>{count}</span></Link>}</nav>
    {page==='projects'?<TeamProjects data={data}/>:<div className="tw account-team">
      {page==='access'?<><LinkRegister links={data.links} execute={execute} busy={busy}/><AccessRegister data={data} execute={execute} busy={busy}/></>:
        owned?<TeamInvite key={seed} data={data} params={params} execute={execute} busy={busy}/>:<p>Для приглашения создайте проект на вкладке «Проекты».</p>}
    </div>}

  </main>
}
