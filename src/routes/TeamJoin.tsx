import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Button, fieldClass, Logo } from '../components/ui'
import { Shield } from '../components/Icon'
import { inviteDate } from '../components/TeamLinkActions'
import { useAuth } from '../lib/AuthContext'
import { accountDestination } from '../lib/accountSharing'
import { collaboration, forgetInvitation, inviteFromHash, pendingInvitation, rememberInvitation } from '../lib/collaboration'
import { roleHelp, roleName, scopeNames, type ScopeKind } from '../lib/teamSharing'

type Destination=Record<string,string>
type Preview=
  | {state:'active'|'owner'|'mine';name:string;kind:ScopeKind;workspace:string;flat:boolean;level:number;issuer:string;expires_at:string;recipient:string;needs_name:boolean;destination:Destination|null}
  | {state:'used'|'expired'|'revoked'|'closed';message:string}

export function TeamJoin() {
  const { hash }=useLocation()
  const { session, loading }=useAuth()
  const code=hash.includes('invite=') ? inviteFromHash(hash) : pendingInvitation()
  const navigate=useNavigate(), client=useQueryClient()
  const [name,setName]=useState(''), [busy,setBusy]=useState(false), [error,setError]=useState('')
  const preview=useQuery({queryKey:['team-invitation',session?.user.id,code],queryFn:()=>collaboration<Preview>('preview',{invite:code}),enabled:!!session&&!!code,retry:false,gcTime:0})
  const info=preview.data
  function leave() {
    if(code)forgetInvitation(code)
    navigate(session?'/':'/login',{replace:true})
  }
  function open(destination:Destination) {
    if(code)forgetInvitation(code)
    navigate(accountDestination(new URLSearchParams(destination))??'/tasks',{replace:true})
  }
  async function accept(){
    if(!code||busy)return
    setBusy(true);setError('')
    try {
      const destination=await collaboration<Destination>('accept',{invite:code,name:name.trim()||undefined})
      await client.invalidateQueries({queryKey:['team-overview',session?.user.id]})
      open(destination)
    } catch(err) {
      setError(err instanceof Error?err.message:'Не удалось принять приглашение.')
      await preview.refetch()
    } finally {setBusy(false)}
  }
  return <main className="safe-top-page mx-auto flex min-h-dvh max-w-lg flex-col gap-5 px-5 pt-8 pb-8">
    <div className="flex items-center gap-2 text-lg font-semibold text-text"><Logo/>Semternity</div>
    <section className="grid gap-4 rounded-md border border-border bg-surface p-5">
      {!code?<><h1 className="text-xl font-semibold text-text">Приглашение недоступно</h1><p className="text-text-secondary">Откройте полную ссылку, которую вам прислали.</p></>:
        loading?<p role="status">Открываем приглашение…</p>:
        !session?<><h1 className="text-xl font-semibold text-text">Вас пригласили в Semternity</h1>
          <p className="text-text-secondary">Войдите или создайте аккаунт, чтобы увидеть карточку и права доступа.</p>
          <Link className="inline-flex min-h-11 items-center justify-center rounded-sm bg-accent px-4 font-medium text-on-accent"
            to="/login" onClick={()=>rememberInvitation(code)}>Войти или зарегистрироваться</Link></>:
        preview.isError||info&&'message' in info?<><h1 className="text-xl font-semibold text-text">Приглашение недоступно</h1>
          <p role="alert">{preview.error?.message??(info&&'message' in info?info.message:'')}</p><Button onClick={leave}>В мой аккаунт</Button></>:
        !info||!('name' in info)?<p role="status">Проверяем приглашение…</p>:
        <><p className="text-sm text-text-secondary">{scopeNames[info.kind]} · {info.workspace}</p>
          <h1 className="break-words text-2xl font-semibold text-text">{info.name}</h1>
          <p className="text-text-secondary">{info.issuer} приглашает вас {info.kind==='task'?'в задачу. Если это спринт, вы также увидите его текущие и будущие подзадачи':info.flat?'к задачам с этим значением во всех проектах пространства':'к текущим и будущим задачам этой карточки'}.</p>
          <div className="flex gap-2 rounded-sm bg-surface-sunken p-3"><Shield size={18}/><div>
            <strong>{roleName(info.level,info.kind==='task')}</strong><p className="text-sm text-text-secondary">{roleHelp(info.level,info.kind)}</p>
          </div></div>
          {info.state==='active'?<form className="grid gap-3" onSubmit={e=>{e.preventDefault();void accept()}}>
            <p className="text-sm text-text-secondary">Ваш аккаунт · {session.user.email??info.recipient}</p>
            {info.needs_name&&<label className="grid gap-1 text-sm font-medium">Как вас представить коллегам
              <input className={fieldClass} autoComplete="name" maxLength={60} value={name} onChange={e=>setName(e.target.value)}/></label>}
            {error&&<p role="alert" className="text-sm text-danger-text">{error}</p>}
            <Button type="submit" variant="primary" loading={busy}>Принять приглашение</Button>
            <small className="text-text-secondary">Ссылка действует до {inviteDate(info.expires_at)}.</small></form>:
            <><p>{info.state==='owner'?'Вы владелец этой карточки. Отправьте ссылку коллеге.':'Приглашение принято.'}</p>
              {info.destination&&<Button variant="primary" onClick={()=>open(info.destination!)}>Открыть карточку</Button>}</>}
          <button type="button" className="min-h-9 justify-self-start text-sm text-accent-text" onClick={leave}>В мой аккаунт</button>
        </>}
    </section>
  </main>
}
