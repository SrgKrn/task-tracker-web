import {useRef,useState} from 'react'
import {useQuery} from '@tanstack/react-query'
import { collaboration } from '../lib/collaboration'
import { useAuth } from '../lib/AuthContext'
import {roleName,scopeNames} from '../lib/teamSharing'
import type {InviteLink,TeamCommand} from '../lib/team'

export function inviteDate(value:string){
  return new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long'}).format(new Date(value))
}

export function LinkActions({id}:{id:string}){
  const {session}=useAuth()
  const input=useRef<HTMLInputElement>(null)
  const [message,setMessage]=useState('')
  const query=useQuery({queryKey:['team-invite-url',session?.user.id,id],queryFn:()=>collaboration<{path:string}>('link',{id}),retry:false,staleTime:0})
  const url=query.data?new URL(query.data.path,location.origin).href:''
  async function copy(){
    try{await navigator.clipboard.writeText(url);setMessage('Ссылка скопирована.')}
    catch{input.current?.focus();input.current?.select();setMessage('Ссылка выделена. Выберите «Копировать» в меню браузера.')}
  }
  if(query.isError)return <p role="alert">{query.error.message}</p>
  return <div className="sh-link-actions"><label>Ссылка для участника<input readOnly value={url} ref={input} onFocus={e=>e.target.select()} autoComplete="off" spellCheck={false}/></label>
    <div className="sh-actions"><button type="button" className="tw-primary" onClick={()=>void copy()} disabled={!url}>Скопировать ссылку</button>
    </div>

    {message&&<small role="status">{message}</small>}
  </div>
}

function LinkRow({link,execute,busy}:{link:InviteLink;execute:TeamCommand;busy:boolean}){
  const [show,setShow]=useState(false),[confirm,setConfirm]=useState(false)
  return <article className="sh-link-row"><div><small>{scopeNames[link.kind]} · {link.workspace}</small><strong>{link.name}</strong>
    <p>{roleName(link.level,link.kind==='task')} · {link.state==='active'?'Ожидает принятия до '+inviteDate(link.expires_at):link.state==='expired'?'Срок истёк':'Ссылка отозвана'}</p></div>
    {link.state==='active'&&<><div className="sh-actions"><button type="button" onClick={()=>setShow(v=>!v)}>{show?'Скрыть ссылку':'Показать ссылку'}</button>
      {confirm?<><button className="tw-danger" disabled={busy} onClick={()=>void execute({action:'cancel-link',link:link.id},'Ссылка отозвана.')}>Подтвердить отзыв</button>
        <button onClick={()=>setConfirm(false)}>Отмена</button></>:<button className="tw-link" onClick={()=>setConfirm(true)}>Отозвать ссылку</button>}</div>
      {show&&<LinkActions id={link.id}/>}</>}
  </article>
}
export function LinkRegister({links,execute,busy}:{links:InviteLink[];execute:TeamCommand;busy:boolean}){
  if(!links.length)return null
  const active=links.filter(l=>l.state==='active'),ended=links.filter(l=>l.state!=='active')
  return <section className="sh-paper"><h2>Приглашения по ссылке</h2>{active.map(l=><LinkRow key={l.id} link={l} execute={execute} busy={busy}/>)}
    {!!ended.length&&<details className="sh-ended"><summary>Завершённые ссылки · {ended.length}</summary>{ended.map(l=><LinkRow key={l.id} link={l} execute={execute} busy={busy}/>)}</details>}</section>
}
