import {Link, useNavigate} from 'react-router-dom'
import {accountDestination, useAccountSharing, useSharingAction} from '../lib/accountSharing'
import type {Grant} from '../lib/team'
import {grantLabel, grantQuery, roleName} from '../lib/teamSharing'
import {InviteControl} from './AccountShareControls'
import {ProfileButton} from './Avatar'
import {ArrowLeft, Briefcase} from './Icon'
import {TeamProjects} from './TeamProjects'
import {Button, ListGroup, SectionTitle} from './ui'

export function TaskActions() {
  return <div className="flex flex-wrap items-center gap-2 px-5 pb-3">
    <Link to="/tasks?view=projects" className="inline-flex min-h-[var(--tap)] items-center gap-1.5 rounded-sm border border-border bg-surface px-3 text-base font-medium text-text hover:bg-surface-hover">
      <Briefcase size={15}/>Проекты
    </Link>
    <InviteControl/>
  </div>
}

export function IncomingInvitations({invites}: {invites: Grant[]}) {
  const {execute, busy} = useSharingAction()
  const navigate = useNavigate()
  async function respond(grant: Grant, accept: boolean) {
    const result = await execute({action: 'respond', grant: grant.id, revision: grant.revision, accept},
      accept ? 'Приглашение принято.' : 'Приглашение отклонено.')
    const to = accountDestination(new URLSearchParams(grantQuery(grant)))
    if (result && accept && to) navigate(to)
  }
  if (!invites.length) return null
  return <section className="grid gap-2 px-5 pb-3" aria-label="Входящие приглашения">
    <SectionTitle count={invites.length}>Входящие приглашения</SectionTitle>
    <ListGroup>{invites.map(grant => <article key={grant.id} className="grid gap-2 px-3 py-3">
      <div><h3 className="break-words font-medium text-text">{grant.name}</h3>
        <p className="text-sm text-text-secondary">{grant.workspace} · {grantLabel(grant)} · {roleName(grant.level, !!grant.task_id)}</p></div>
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" disabled={busy} onClick={() => void respond(grant, true)}>Принять приглашение</Button>
        <Button variant="ghost" disabled={busy} onClick={() => void respond(grant, false)}>Отклонить</Button>
      </div>
    </article>)}</ListGroup>
  </section>
}

export function TaskProjects() {
  const query = useAccountSharing()
  return <main className="safe-top mx-auto flex w-full max-w-3xl flex-col gap-4 px-5 pt-3.5 pb-8" aria-label="Проекты в задачах">
    <div className="flex items-center justify-between gap-2">
      <Link to="/tasks" className="inline-flex min-h-9 items-center gap-1 text-sm font-medium text-accent-text"><ArrowLeft size={15}/>Задачи</Link>
      <ProfileButton/>
    </div>
    <header className="flex flex-wrap items-center justify-between gap-2">
      <h1 className="text-2xl font-semibold tracking-[-0.02em] text-text">Проекты</h1><InviteControl/>
    </header>
    {query.data ? <TeamProjects data={query.data}/> : <div role="status">{query.isError ?
      <Button onClick={() => void query.refetch()}>Повторить загрузку проектов</Button> : 'Загружаем проекты…'}</div>}
  </main>
}
