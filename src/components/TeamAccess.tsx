import {useState} from 'react'
import {inheritedLevel,roleName} from '../lib/teamSharing'
import {roles,type TeamData,type TeamCommand,type Grant} from '../lib/team'

export function RoleOptions({task=false}:{task?:boolean}){return <>{roles.slice(1,5).map((text,i)=><option key={text} value={i+1}>{roleName(i+1,task)}</option>)}</>}
export function ChangeGrant({grant,data,execute,busy}:{grant:Grant;data:TeamData;execute:TeamCommand;busy:boolean}){
  const [change,setChange]=useState(false),[revoke,setRevoke]=useState(false),[value,setValue]=useState(grant.level)
  const inherited=inheritedLevel(data,grant)
  async function save(remove:boolean){
    const result=await execute({action:remove?'revoke':'role',grant:grant.id,revision:grant.revision,level:value},remove?(grant.accepted?'Прямой доступ отозван.':'Приглашение отменено.'):'Права обновлены.')
    if(result){setChange(false);setRevoke(false)}
  }
  if(!change)return <button type="button" className="tw-button" onClick={()=>{setValue(grant.level);setChange(true)}}>{grant.accepted?'Изменить':'Отменить приглашение'}</button>
  return <div className="tw-editline">
    {grant.accepted&&!revoke&&<label>Прямая роль<select value={value} onChange={e=>setValue(+e.target.value)}><RoleOptions task={!!grant.task_id}/></select></label>}
    {inherited>0&&<small>С уровня выше действует «{roles[inherited]}».</small>}
    {(revoke||!grant.accepted||value<3)&&<small>{grant.accepted?'При потере права исполнения открытым задачам потребуется новый ответственный.':'Приглашение исчезнет из входящих участника.'}</small>}
    <div className="tw-actions">{grant.accepted&&!revoke&&<button disabled={busy||value===grant.level} onClick={()=>void save(false)}>Сохранить права</button>}
      <button className="tw-danger" disabled={busy} onClick={()=>revoke||!grant.accepted?void save(true):setRevoke(true)}>{revoke||!grant.accepted?'Подтвердить отзыв':'Отозвать доступ'}</button>
      <button disabled={busy} onClick={()=>{setChange(false);setRevoke(false)}}>Закрыть</button></div></div>
}
