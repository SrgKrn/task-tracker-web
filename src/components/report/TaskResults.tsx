import { Link } from 'react-router-dom'
import { quantity, resultStatus, type TaskResultRow } from '../../lib/taskFeatures'
import { plural } from '../../lib/time'
import { Tag } from '../ui'

export function TaskResults({rows,links=false}:{rows:TaskResultRow[];links?:boolean}) {
  if (!rows.length) return null
  const byProject=new Map<string,TaskResultRow[]>()
  for (const row of rows) {
    const group=byProject.get(row.project)??[]
    group.push(row)
    byProject.set(row.project,group)
  }
  const filled = (tasks: TaskResultRow[]) => tasks.some(task=>task.fields.length>0 || task.metrics.some(m=>m.recorded))
  const projects = [...byProject].sort((a,b)=>Number(filled(b[1]))-Number(filled(a[1])))
  return <section aria-label="Результаты по проектам" className="flex min-w-0 flex-col gap-2.5">
    <h2 className="text-md font-semibold text-text">Результаты по проектам</h2>
    <p className="text-sm text-text-secondary">Текущие значения по задачам за выбранный период.</p>
    {projects.map(([project,tasks],index)=><details key={project} open={index===0} className="rounded-md border border-border bg-surface">
      <summary className="cursor-pointer break-words px-3.5 py-3 text-base font-semibold text-text">{project} <span className="ml-1 text-sm font-normal text-text-secondary">{plural(tasks.length,['задача','задачи','задач'])}</span></summary>
      {tasks.map(task=><article key={task.taskId} className="flex min-w-0 flex-col gap-2.5 border-t border-divider px-3.5 py-3">
        {links ? <Link to={'/tasks/'+task.taskId} className="self-start break-words text-base font-medium text-accent-text hover:underline">{task.taskName}</Link>
          : <h3 className="break-words text-base font-medium text-text">{task.taskName}</h3>}
        {task.fields.length>0 && <dl className="flex flex-col gap-1">{task.fields.map(f=><div key={f.name} className="flex flex-wrap justify-between gap-x-3 gap-y-1 text-sm">
          <dt className="min-w-0 break-words text-text-secondary">{f.name}</dt><dd className="min-w-0 whitespace-pre-wrap break-words text-text">{f.value}</dd></div>)}</dl>}
        {task.metrics.length>0 && <div className="grid gap-1.5">
          {task.metrics.map(m=>{
            const status = resultStatus(m)
            return <div key={m.name} className="rounded-sm bg-surface-sunken px-2.5 py-2">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <span className="min-w-0 break-words text-sm font-medium text-text">{m.name}</span>
              <Tag tone={status.tone}>{status.label}</Tag>
            </div>
            <div className="tabular mt-1 flex flex-wrap gap-x-4 text-sm text-text-secondary">
              <span>План <b className="font-medium text-text">{quantity(m.plan)} {m.plan!==null && m.unit}</b></span>
              <span>Факт <b className="font-medium text-text">{quantity(m.actual)} {m.actual!==null && m.unit}</b></span>
            </div>
          </div>})}
        </div>}
      </article>)}
    </details>)}
  </section>
}
