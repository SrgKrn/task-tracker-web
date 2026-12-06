import {useState} from 'react'
import {Link} from 'react-router-dom'
import {ArrowLeft,Comment,Pencil,Send} from '../components/Icon'
import {SharingBlock} from '../components/AccountShareControls'
import {Button,fieldClass,ListGroup,SectionTitle,Sheet} from '../components/ui'
import {useSharingAction,useTeamDiscussion} from '../lib/accountSharing'
import {ancestry,personName,type TeamData,type TeamTask} from '../lib/team'
import {roleName} from '../lib/teamSharing'

export function SharedTaskDetail({data,task,scope}:{data:TeamData;task:TeamTask;scope:string}){
  const {execute,busy}=useSharingAction()
  const [draft,setDraft]=useState<{name:string;status:string;version:string}|null>(null)
  const [comment,setComment]=useState('')
  const comments=useTeamDiscussion(task.id)
  const path=ancestry(data.nodes,task.node_id)
  const status=data.statuses.find(s=>s.id===task.status_id)
  const editable=task.access>=4||task.access===3&&(task.assignee_id===data.me.id||task.direct_level===3)
  const fields=()=>({name:task.name,status:task.status_id??'',version:task.version})
  const stale=draft&&draft.version!==task.version
  return <article className="safe-top mx-auto flex max-w-lg flex-col gap-5 px-5 pb-8 lg:max-w-[var(--detail-max)] lg:pt-4">
    <header className="flex items-center justify-between gap-2">
      <Link to={'/tasks'+scope} className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-text-secondary"><ArrowLeft size={16}/>К задачам</Link>
      <span className="inline-flex items-center gap-2 rounded-full border border-border bg-surface px-3 py-1 text-sm font-medium text-text"><i className={'h-2 w-2 rounded-full '+(task.done?'bg-success':status?'bg-accent':'bg-border-strong')}/>{status?.label??'Без этапа'}</span>
    </header>
    <div className="grid gap-2">
      <div className="flex flex-wrap gap-1 text-sm text-text-secondary">{path.map((n,i)=><span key={n.id}>{i>0&&' › '}{n.access>0?<Link to={'/tasks?section='+n.id} className="hover:underline">{n.name}</Link>:n.name}</span>)}</div>
      <h1 className="break-words text-2xl font-semibold tracking-[-0.02em] text-text">{task.name}</h1>
      <p className="text-sm text-text-secondary">Автор · {personName(data,task.author_id)} <span aria-hidden>·</span> {roleName(task.access,task.direct_level===3)}</p>
      {editable&&<Button className="justify-self-start" onClick={()=>setDraft(fields())}><Pencil size={14}/>Изменить задачу</Button>}
    </div>
    {task.description&&<section className="grid gap-2"><SectionTitle>Описание</SectionTitle><p className="whitespace-pre-wrap break-words text-base text-text">{task.description}</p></section>}
    <SharingBlock data={data} task={task}/>
    <section className="grid gap-2"><SectionTitle count={comments.data?.length}><Comment size={16}/>Обсуждение</SectionTitle>
      {comments.isError?<p role="alert" className="text-sm text-danger-text">Не удалось загрузить обсуждение.</p>:
        comments.data?.length?<ListGroup>{comments.data.map(c=><div key={c.id} className="grid gap-1 px-3 py-2">
          <div className="flex flex-wrap items-baseline gap-2"><strong className="text-sm text-text">{c.author}</strong><time className="text-xs text-text-secondary" dateTime={c.created_at}>{new Date(c.created_at).toLocaleDateString('ru-RU',{day:'numeric',month:'short'})}</time></div>
          <p className="whitespace-pre-wrap break-words text-base text-text">{c.body}</p></div>)}</ListGroup>:
          <p className="text-sm text-text-secondary">{comments.isPending?'Загружаем обсуждение…':'Пока нет комментариев.'}</p>}
      {task.access>=2&&<form className="flex items-center gap-2" onSubmit={async e=>{
        e.preventDefault()
        if(await execute({action:'comment',task:task.id,body:comment},'Комментарий добавлен.'))setComment('')
      }}><input className={fieldClass} aria-label="Комментарий" placeholder="Написать комментарий" value={comment} maxLength={4000} onChange={e=>setComment(e.target.value)}/>
        <Button type="submit" variant="primary" aria-label="Отправить комментарий" disabled={busy||!comment.trim()}><Send size={16}/></Button></form>}
    </section>
    <Sheet open={editable&&!!draft} onClose={()=>setDraft(null)} title="Изменить задачу">
      {draft&&<form className="grid gap-3" onSubmit={async e=>{
        e.preventDefault()
        if(await execute({action:'save-task',task:task.id,name:draft.name,status:draft.status||null,version:draft.version},'Задача обновлена.'))setDraft(null)
      }}><label className="grid gap-1 text-sm text-text-secondary">Название задачи<input className={fieldClass} value={draft.name} required maxLength={220} onChange={e=>setDraft({...draft,name:e.target.value})}/></label>
        <label className="grid gap-1 text-sm text-text-secondary">Этап<select className={fieldClass} value={draft.status} onChange={e=>setDraft({...draft,status:e.target.value})}>
          <option value="">Без этапа</option>{data.statuses.filter(s=>s.workspace_id===task.workspace_id).map(s=><option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
        {stale&&<Button onClick={()=>setDraft(fields())}>Коллега изменил задачу. Загрузить изменения</Button>}
        <Button type="submit" variant="primary" disabled={busy||!!stale||!draft.name.trim()}>Сохранить задачу</Button>
      </form>}
    </Sheet>
  </article>
}
