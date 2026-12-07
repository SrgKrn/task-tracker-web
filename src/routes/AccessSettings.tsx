import {Link} from 'react-router-dom'
import {ChangeGrant} from '../components/TeamAccess'
import {LinkRegister} from '../components/TeamLinkActions'
import {Button} from '../components/ui'
import {accountDestination, useAccountSharing, useSharingAction} from '../lib/accountSharing'
import {ancestry, personName, type Grant, type TeamCommand, type TeamData} from '../lib/team'
import {grantLabel, grantQuery, roleName} from '../lib/teamSharing'
import {SettingsPage} from './Settings'

type Props = {data: TeamData; execute: TeamCommand; busy: boolean}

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
      <div><small>{grantLabel(g)} · {grantPath(data,g)}</small><Link className="sh-object" to={accountDestination(new URLSearchParams(grantQuery(g))) ?? '/tasks'}>{g.name}</Link>
        <p><strong>{personName(data,g.person_id)} · </strong>{roleName(g.level,!!g.task_id)}</p>
        <small className={'sh-state'+(g.accepted?' is-active':'')}>{g.via_link?'Присоединился по ссылке':g.accepted?'Доступ открыт':'Ожидает принятия'}</small>
      </div><ChangeGrant key={g.id+':'+g.revision} data={data} grant={g} execute={execute} busy={busy}/>
    </article>):<p className="sh-empty">Вы пока никому не открывали доступ.</p>}
  </section>
}

export function AccessSettings() {
  const query = useAccountSharing()
  const {execute, busy} = useSharingAction()
  return <SettingsPage title="Приглашения и доступ">
    {query.data ? <div className="tw account-team grid gap-3">
      <AccessRegister data={query.data} busy={busy} execute={execute}/>
      <LinkRegister links={query.data.links} busy={busy} execute={execute}/>
    </div> : <div role="status">{query.isError ?
      <Button onClick={() => void query.refetch()}>Повторить загрузку прав</Button> : 'Загружаем права доступа…'}</div>}
  </SettingsPage>
}
